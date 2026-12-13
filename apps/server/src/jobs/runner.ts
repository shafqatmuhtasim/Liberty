import { randomUUID } from 'node:crypto';
import type { JobClaim, JobsWorkerPort, JobWrite } from '@liberty/engine';
import type { JobStepOutput, JobSteps } from './steps';
import { parseStepOutput } from './steps';

export interface JobRunnerOptions {
  readonly worker: JobsWorkerPort;
  readonly steps: JobSteps;
  readonly workerId?: string;
  /** How long a claimed step stays ours without a heartbeat. A crashed process loses its steps after this. */
  readonly leaseMs?: number;
  readonly heartbeatMs?: number;
  /** How often an idle runner looks for work that another process queued or whose time came. */
  readonly pollMs?: number;
  /** When a step reports no capacity, how long before it may run again. */
  readonly capacityRetryMs?: number;
  /** Consecutive failures before a job fails for good and waits for Retry. */
  readonly maxFailures?: number;
  /** A job that takes this many steps without finishing fails instead of running forever. */
  readonly maxSteps?: number;
  /** Something about a job changed: wake readers. */
  readonly onChange?: () => void;
  /** A job published its result. */
  readonly onCompleted?: () => void | Promise<void>;
  readonly log?: (line: string) => void;
}

export interface JobRunner {
  start(): void;
  /** Ends the loop and gives an unfinished step back, so the next start resumes it at once. */
  stop(): Promise<void>;
  /** New or requeued work: look now instead of at the next poll. */
  poke(): void;
  /** Explicit Stop: abort the step in flight for this job, if any. */
  interrupt(job: string): void;
  /** Claims and runs one step. True when there was one. */
  runOnce(): Promise<boolean>;
}

type AbortWhy = 'stopped' | 'lost' | 'forgotten' | 'shutdown';

interface Running {
  readonly job: string;
  readonly abort: AbortController;
  readonly done: Promise<void>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 500);

export function createJobRunner(options: JobRunnerOptions): JobRunner {
  const { worker, steps } = options;
  const workerId = options.workerId ?? `server-${String(process.pid)}-${randomUUID().slice(0, 8)}`;
  const leaseMs = options.leaseMs ?? 60_000;
  const heartbeatMs = options.heartbeatMs ?? Math.max(250, Math.floor(leaseMs / 4));
  const pollMs = options.pollMs ?? 5_000;
  const capacityRetryMs = options.capacityRetryMs ?? 60_000;
  const maxFailures = options.maxFailures ?? 3;
  const maxSteps = options.maxSteps ?? 200;
  const log = options.log ?? (() => undefined);
  const changed = () => options.onChange?.();

  let current: Running | null = null;
  let loop: Promise<void> | null = null;
  let stopping = false;
  let wake: (() => void) | null = null;

  const retryAt = (failures: number): Date | null => (failures + 1 >= maxFailures ? null : new Date(Date.now() + 2 ** failures * 5_000));

  async function failStep(claim: JobClaim, error: unknown): Promise<JobWrite> {
    log(`job ${claim.lease.job} step failed: ${messageOf(error)}`);
    return worker.fail(claim.lease, messageOf(error), /artifact conflict/i.test(messageOf(error)) || claim.kind === 'script' ? null : retryAt(claim.failures));
  }

  async function write(claim: JobClaim, out: JobStepOutput): Promise<JobWrite> {
    switch (out.state) {
      case 'progress':
        return worker.progress(claim.lease, { progress: out.progress, checkpoint: out.checkpoint });
      case 'waiting_capacity':
        return worker.waitCapacity(claim.lease, out.progress, new Date(Date.now() + capacityRetryMs));
      case 'done':
        return worker.complete(claim.lease, out);
    }
  }

  /** Renews the lease while the step runs; anything but `held` aborts it. */
  function keepLease(claim: JobClaim, abort: AbortController): () => void {
    const timer = setInterval(() => {
      void worker
        .heartbeat(claim.lease, leaseMs)
        .then((state) => {
          if (state !== 'held') abort.abort(state satisfies AbortWhy);
        })
        .catch((error: unknown) => log(`job ${claim.lease.job} heartbeat failed: ${messageOf(error)}`));
    }, heartbeatMs);
    return () => clearInterval(timer);
  }

  async function step(claim: JobClaim, abort: AbortController): Promise<JobStepOutput | 'aborted' | 'failed'> {
    const run = steps[claim.kind];
    const release = keepLease(claim, abort);
    try {
      if (!run) throw new Error(`no step is registered for ${claim.kind} jobs`);
      const out = await run({
        id: claim.lease.job,
        text: claim.text,
        stream: claim.stream,
        spaceId: claim.spaceId,
        revision: claim.lease.revision,
        artifactId: claim.artifactId, expectedRevision: claim.expectedRevision, inputFile: claim.inputFile,
        reserveRender: () => worker.reserveRender?.(claim.lease) ?? Promise.resolve(false),
        maxProspects: claim.maxProspects,
        checkpoint: claim.checkpoint,
        checkpointRevision: claim.checkpointRevision,
        signal: abort.signal,
      });
      return abort.signal.aborted ? 'aborted' : parseStepOutput(out);
    } catch (error) {
      if (abort.signal.aborted) return 'aborted';
      await failStep(claim, error);
      return 'failed';
    } finally {
      release();
    }
  }

  async function settle(claim: JobClaim, abort: AbortController): Promise<void> {
    if (claim.stepsDone >= maxSteps) {
      await worker.fail(claim.lease, `stopped after ${String(maxSteps)} steps without finishing`, null);
      return;
    }
    const out = await step(claim, abort);
    if (out === 'failed') return;
    if (out === 'aborted') {
      if (abort.signal.reason === 'shutdown') await worker.release(claim.lease);
      return;
    }
    const saved = await write(claim, out).catch((error: unknown) => failStep(claim, error));
    if (out.state === 'done' && saved === 'saved') await options.onCompleted?.();
  }

  async function runOnce(): Promise<boolean> {
    const claim = await worker.claim(workerId, leaseMs);
    if (!claim) return false;
    changed();
    const abort = new AbortController();
    const done = settle(claim, abort);
    current = { job: claim.lease.job, abort, done };
    try {
      await done;
    } finally {
      current = null;
      changed();
    }
    return true;
  }

  const idle = () =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        wake = null;
        resolve();
      }, pollMs);
      wake = () => {
        clearTimeout(timer);
        wake = null;
        resolve();
      };
    });

  async function run(): Promise<void> {
    while (!stopping) {
      const worked = await runOnce().catch((error: unknown) => {
        log(`job runner: ${messageOf(error)}`);
        return false;
      });
      if (!worked && !stopping) await idle();
    }
  }

  return {
    start() {
      if (loop) return;
      stopping = false;
      loop = run();
    },
    async stop() {
      stopping = true;
      current?.abort.abort('shutdown' satisfies AbortWhy);
      wake?.();
      await current?.done.catch(() => undefined);
      await loop;
      loop = null;
    },
    poke: () => wake?.(),
    interrupt(job) {
      if (current?.job === job) current.abort.abort('stopped' satisfies AbortWhy);
    },
    runOnce,
  };
}
