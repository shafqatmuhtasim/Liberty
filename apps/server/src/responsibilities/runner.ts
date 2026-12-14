import type { CheckOutcome, ClaimedCheck, Notice, PipelineRead, ResponsibilitiesWorkerPort, RoutineCheckResult } from '@liberty/engine';
import type { PushStore } from '../push';

export interface RunnerStep {
  readonly fired: number;
  readonly checks: number;
  readonly sent: number;
}

export interface ResponsibilitiesRunnerOptions {
  readonly worker: ResponsibilitiesWorkerPort;
  /** One dashboard read for a check. Throws on any failure; the runner reports it as a failed read. */
  readonly read: (signal: AbortSignal, countLeads?: boolean) => Promise<PipelineRead>;
  /** Executor for generalized proactive routines (morning brief, pre-meeting brief, weekly review, compiled watchers). */
  readonly runRoutine?: (check: ClaimedCheck, signal: AbortSignal) => Promise<RoutineCheckResult>;
  readonly push?: Pick<PushStore, 'count' | 'send'>;
  readonly previews?: () => boolean;
  readonly intervalMs?: number;
  readonly checkTimeoutMs?: number;
  readonly enabled?: () => boolean;
  readonly onChange?: () => void;
  readonly log?: (line: string) => void;
}

export interface ResponsibilitiesRunner {
  start(): void;
  stop(): void;
  /** One pass: fire due rules, run queued reads, release due notices. Overlapping calls share the running pass. */
  step(): Promise<RunnerStep>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

export function createResponsibilitiesRunner(options: ResponsibilitiesRunnerOptions): ResponsibilitiesRunner {
  const { worker, push } = options;
  const log = options.log ?? (() => undefined);
  const stopping = new AbortController();
  let timer: ReturnType<typeof setInterval> | null = null;
  let running: Promise<RunnerStep> | null = null;

  async function runCheck(check: ClaimedCheck): Promise<void> {
    const signal = AbortSignal.any([stopping.signal, AbortSignal.timeout(options.checkTimeoutMs ?? 30_000)]);
    let outcome: CheckOutcome;
    try {
      if (check.kind === 'routine') {
        if (!options.runRoutine) throw new Error('Routine executor is not configured');
        outcome = { ok: true, routine: await options.runRoutine(check, signal) };
      } else {
        outcome = { ok: true, read: await options.read(signal, check.countLeads) };
      }
    } catch (error) {
      outcome = { ok: false, error: messageOf(error) };
    }
    await worker.completeCheck(check.id, outcome);
  }

  async function release(notice: Notice): Promise<boolean> {
    if (!push || push.count() === 0) {
      await worker.finishNotice(notice.id, { sent: 0 });
      return false;
    }
    try {
      if (worker.beginNotice && !await worker.beginNotice(notice.id)) return false;
      const hide = notice.tag.startsWith('reminder-') && !options.previews?.();
      const result = await push.send({ title: hide ? 'Liber' : notice.title, body: hide ? 'A reminder you set is due.' : notice.body, url: notice.url, tag: notice.tag });
      await worker.finishNotice(notice.id, { sent: result.sent });
      return result.sent > 0;
    } catch (error) {
      await worker.finishNotice(notice.id, { error: messageOf(error) });
      return false;
    }
  }

  async function pass(): Promise<RunnerStep> {
    const tick = await worker.tick();
    const checks = await worker.claimChecks(10);
    for (const check of checks) await runCheck(check);
    const notices = await worker.claimNotices(10);
    let sent = 0;
    for (const notice of notices) if (await release(notice)) sent += 1;
    if (tick.fired + checks.length + notices.length > 0) options.onChange?.();
    return { fired: tick.fired, checks: checks.length, sent };
  }

  function step(): Promise<RunnerStep> {
    running ??= pass().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    step,
    start() {
      if (timer !== null) return;
      timer = setInterval(() => {
        if (options.enabled?.() === false) return;
        step().catch((error: unknown) => log(`responsibilities: ${messageOf(error)}`));
      }, options.intervalMs ?? 15_000);
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      stopping.abort();
    },
  };
}
