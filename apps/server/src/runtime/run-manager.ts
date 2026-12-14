import { randomUUID } from 'node:crypto';
import { isMemoryTitle, type ItemId, type LedgerMessage, type SpaceId, type StreamRef, type TurnEvent } from '@liberty/domain';
import type { Engine, JobId, JobsService, TurnTicket } from '@liberty/engine';
import type { Liber, TurnContext } from '@liberty/liber';
import type { SSEStreamingApi } from 'hono/streaming';
import type { MemoryConsolidator } from '../memory-consolidator';
import type { OperatorCapacity } from '../operator/capacity';
import type { PushStore } from '../push';

export interface LiveRunCompletion {
  readonly runId: string;
  readonly status: 'done' | 'failed' | 'stopped';
  readonly message: LedgerMessage | null;
  readonly liberTouchedMemory: boolean;
  readonly changedMemoryIds: ReadonlySet<ItemId>;
}

export interface LiveRunSummary {
  readonly runId: string;
  readonly stream: StreamRef;
  readonly status: 'running' | 'done' | 'failed' | 'stopped';
  readonly lastSeq: number;
  readonly subscribers: number;
  readonly startedAt: string;
}

export interface StartLiveRunInput {
  readonly ticket: TurnTicket;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly userText?: string;
  readonly turnContext?: TurnContext;
  readonly onComplete?: (completion: LiveRunCompletion) => Promise<void> | void;
}

export interface RunManagerDeps {
  readonly liber: Liber;
  readonly engine: Engine & { readonly jobs?: JobsService };
  readonly capacity: OperatorCapacity;
  readonly memoryConsolidator: MemoryConsolidator;
  readonly hub: { poke(): void };
  readonly push?: Pick<PushStore, 'count' | 'send'>;
  readonly pushEnabled?: () => boolean;
  readonly log?: (line: string) => void;
}

export interface RunManager {
  start(input: StartLiveRunInput): Promise<LiveRunSummary>;
  stream(runId: string, afterSeq: number, sse: SSEStreamingApi, autoStart?: boolean): Promise<'streamed' | 'not_found'>;
  steer(runId: string, text: string): boolean;
  stop(runId: string): boolean;
  activeRuns(stream?: StreamRef): readonly LiveRunSummary[];
  getSummary(runId: string): LiveRunSummary | null;
  shutdown(): Promise<void>;
}

interface BufferedEvent {
  readonly seq: number;
  readonly ev: TurnEvent;
}

interface Subscriber {
  closed: boolean;
  wake: () => void;
}

interface ManagedRun {
  readonly runId: string;
  readonly ticket: TurnTicket;
  readonly stream: StreamRef;
  readonly spaceId: SpaceId | null;
  readonly userText: string | undefined;
  readonly turnContext: TurnContext | undefined;
  readonly onComplete: ((completion: LiveRunCompletion) => Promise<void> | void) | undefined;
  readonly abort: AbortController;
  readonly startedAt: string;
  readonly events: BufferedEvent[];
  readonly subscribers: Set<Subscriber>;
  readonly steeringQueue: string[];
  readonly changedMemoryIds: Set<ItemId>;
  nextSeq: number;
  status: 'running' | 'done' | 'failed' | 'stopped';
  finished: boolean;
  finishedMs: number | null;
  stopRequested: boolean;
  deliveredTerminal: boolean;
  pumpStarted: boolean;
  liberTouchedMemory: boolean;
  doneMessage: LedgerMessage | null;
  interruptedWhy: Extract<TurnEvent, { ev: 'interrupted' }>['why'] | null;
  lastProgressAt: number;
  fallbackTimer: ReturnType<typeof setTimeout> | null;
}

const MAX_BUFFERED_EVENTS = 4_000;
const FINISHED_RETENTION_MS = 10 * 60_000;
const PROGRESS_THROTTLE_MS = 250;
const KEEPALIVE_MS = 15_000;
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

function runDeepLink(stream: StreamRef): string {
  const params = new URLSearchParams({ room: 'liber' });
  if (stream.stream === 'space' && SAFE_ID.test(stream.spaceId)) {
    params.set('spaceId', stream.spaceId);
  } else if (stream.stream === 'thread' && SAFE_ID.test(stream.threadId)) {
    params.set('thread', stream.threadId);
    if (stream.spaceId && SAFE_ID.test(stream.spaceId)) params.set('spaceId', stream.spaceId);
  }
  return `/?${params.toString()}`;
}

function sameStream(a: StreamRef, b: StreamRef): boolean {
  if (a.stream !== b.stream) return false;
  if (a.stream === 'companion') return true;
  if (a.stream === 'space' && b.stream === 'space') return a.spaceId === b.spaceId;
  if (a.stream === 'thread' && b.stream === 'thread') {
    return a.threadId === b.threadId && (a.spaceId ?? null) === (b.spaceId ?? null);
  }
  return false;
}

function summaryOf(run: ManagedRun): LiveRunSummary {
  return {
    runId: run.runId,
    stream: run.stream,
    status: run.status,
    lastSeq: run.nextSeq - 1,
    subscribers: run.subscribers.size,
    startedAt: run.startedAt,
  };
}

export function createRunManager(deps: RunManagerDeps): RunManager {
  const runs = new Map<string, ManagedRun>();

  const pruneFinished = () => {
    const cutoff = Date.now() - FINISHED_RETENTION_MS;
    for (const [id, run] of runs) {
      if (run.finished && run.finishedMs !== null && run.finishedMs < cutoff && run.subscribers.size === 0) {
        runs.delete(id);
      }
    }
  };

  const pushEvent = (run: ManagedRun, ev: TurnEvent) => {
    if (ev.ev === 'browser_frame') {
      const existingIdx = run.events.findIndex(
        (entry) => entry.ev.ev === 'browser_frame' && entry.ev.sessionId === ev.sessionId,
      );
      if (existingIdx >= 0) run.events.splice(existingIdx, 1);
    }
    const seq = run.nextSeq;
    run.nextSeq += 1;
    run.events.push({ seq, ev });
    if (run.events.length > MAX_BUFFERED_EVENTS) {
      run.events.splice(0, run.events.length - MAX_BUFFERED_EVENTS);
    }
    for (const sub of run.subscribers) {
      sub.wake();
    }
  };

  const persistProgress = (run: ManagedRun, label: string) => {
    const runtime = deps.engine.jobs?.runtime?.();
    if (!runtime) return;
    const now = Date.now();
    if (now - run.lastProgressAt < PROGRESS_THROTTLE_MS) return;
    run.lastProgressAt = now;
    void runtime.updateRunProgress(run.runId as JobId, label).catch(() => undefined);
  };

  const trackOutcomeChanges = (run: ManagedRun, ev: Extract<TurnEvent, { ev: 'outcome' }>) => {
    const changes =
      ev.outcome.kind === 'committed'
        ? ev.outcome.receipt.changes
        : ev.outcome.kind === 'proposed'
          ? ev.outcome.proposal.preview
          : [];
    for (const ch of changes) {
      if (ch.kind === 'memory') {
        run.changedMemoryIds.add(ch.itemId);
        run.liberTouchedMemory = true;
      } else if (ch.kind === 'note') {
        run.changedMemoryIds.add(ch.itemId);
        if (ch.changes.some((fc) => fc.field === 'title' && isMemoryTitle(fc.after))) {
          run.liberTouchedMemory = true;
        }
      }
    }
  };

  const executePump = async (run: ManagedRun): Promise<void> => {
    const runtime = deps.engine.jobs?.runtime?.();
    deps.capacity.foreground(true);
    deps.memoryConsolidator.markLiveTurnActive(true);
    try {
      const context: TurnContext = {
        ...run.turnContext,
        stream: run.stream,
        runId: run.runId,
        pullSteering: () => (run.steeringQueue.length > 0 ? run.steeringQueue.splice(0) : []),
      };
      for await (const ev of deps.liber.respond(run.ticket, run.abort.signal, context)) {
        if (ev.ev === 'outcome') {
          deps.hub.poke();
          trackOutcomeChanges(run, ev);
        } else if (ev.ev === 'artifact') {
          deps.hub.poke();
        } else if (ev.ev === 'step' && ev.status === 'done') {
          persistProgress(run, ev.label);
        } else if (ev.ev === 'worker') {
          persistProgress(run, `${ev.label}: ${ev.detail ?? ev.status}`);
        } else if (ev.ev === 'interrupted') {
          run.interruptedWhy = ev.why;
        } else if (ev.ev === 'done') {
          deps.hub.poke();
          run.doneMessage = ev.message;
        }
        pushEvent(run, ev);
      }
      deps.hub.poke();
    } catch (error) {
      if (!run.interruptedWhy) {
        run.interruptedWhy = run.stopRequested ? 'cancelled' : 'backend_lost';
        pushEvent(run, { ev: 'interrupted', why: run.interruptedWhy });
      }
      deps.log?.(`run ${run.runId} error: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      deps.capacity.foreground(false);
      deps.memoryConsolidator.markLiveTurnActive(false);

      const finalStatus: 'done' | 'failed' | 'stopped' =
        run.stopRequested || run.interruptedWhy === 'cancelled' || run.interruptedWhy === 'forgotten'
          ? 'stopped'
          : run.doneMessage && !run.interruptedWhy
            ? 'done'
            : run.interruptedWhy
              ? 'failed'
              : run.doneMessage
                ? 'done'
                : 'failed';
      run.status = finalStatus;

      if (runtime) {
        await runtime
          .finishRun(run.runId as JobId, {
            status: finalStatus,
            progress: finalStatus === 'done' ? 'Completed' : finalStatus === 'stopped' ? 'Stopped' : 'Interrupted',
            error: finalStatus === 'failed' ? (run.interruptedWhy ?? 'backend_lost') : null,
          })
          .catch(() => undefined);
      }

      if (run.onComplete) {
        try {
          await run.onComplete({
            runId: run.runId,
            status: finalStatus,
            message: run.doneMessage,
            liberTouchedMemory: run.liberTouchedMemory,
            changedMemoryIds: run.changedMemoryIds,
          });
        } catch (err) {
          deps.log?.(`run ${run.runId} onComplete error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const detached =
        !run.deliveredTerminal &&
        run.subscribers.size === 0 &&
        !run.stopRequested &&
        finalStatus === 'done' &&
        Boolean(deps.push && deps.push.count() > 0 && deps.pushEnabled?.() !== false);

      run.finished = true;
      run.finishedMs = Date.now();
      for (const sub of run.subscribers) {
        sub.wake();
      }

      if (detached && deps.push) {
        await deps.push
          .send({
            title: 'Liber',
            body: 'Your reply is ready.',
            url: runDeepLink(run.stream),
            tag: `run-${run.runId}`,
          })
          .catch(() => undefined);
      }
    }
  };

  const ensurePump = (run: ManagedRun) => {
    if (run.pumpStarted) return;
    run.pumpStarted = true;
    if (run.fallbackTimer) {
      clearTimeout(run.fallbackTimer);
      run.fallbackTimer = null;
    }
    void executePump(run);
  };

  return {
    async start(input) {
      pruneFinished();
      const runtime = deps.engine.jobs?.runtime?.();
      let runId: string = randomUUID();
      if (runtime) {
        const persisted = await runtime.startLiveRun({
          turnId: input.ticket.turn,
          stream: input.stream,
          spaceId: input.spaceId,
          kind: 'live_turn',
          text: input.userText ?? 'Live conversation turn',
        });
        runId = persisted.id;
      }

      const run: ManagedRun = {
        runId,
        ticket: input.ticket,
        stream: input.stream,
        spaceId: input.spaceId,
        userText: input.userText,
        turnContext: input.turnContext,
        onComplete: input.onComplete,
        abort: new AbortController(),
        startedAt: new Date().toISOString(),
        events: [{ seq: 1, ev: { ev: 'run', runId, mode: 'live_turn' } }],
        subscribers: new Set(),
        steeringQueue: [],
        changedMemoryIds: new Set(),
        nextSeq: 2,
        status: 'running',
        finished: false,
        finishedMs: null,
        stopRequested: false,
        deliveredTerminal: false,
        pumpStarted: false,
        liberTouchedMemory: false,
        doneMessage: null,
        interruptedWhy: null,
        lastProgressAt: 0,
        fallbackTimer: null,
      };
      runs.set(runId, run);
      run.fallbackTimer = setTimeout(() => {
        ensurePump(run);
      }, 50);
      run.fallbackTimer.unref?.();
      return summaryOf(run);
    },

    async stream(runId, afterSeq, sse, autoStart = false) {
      const run = runs.get(runId);
      if (!run) return 'not_found';

      let wakeResolve: (() => void) | null = null;
      const sub: Subscriber = {
        closed: false,
        wake() {
          const fn = wakeResolve;
          wakeResolve = null;
          fn?.();
        },
      };
      run.subscribers.add(sub);
      sse.onAbort(() => {
        sub.closed = true;
        run.subscribers.delete(sub);
        sub.wake();
      });

      if (autoStart) {
        ensurePump(run);
      }

      let cursor = afterSeq;
      try {
        while (!sub.closed) {
          let sentAny = false;
          for (const item of run.events) {
            if (item.seq <= cursor) continue;
            await sse
              .writeSSE({ event: 'turn', data: JSON.stringify(item.ev), id: String(item.seq) })
              .then(() => {
                cursor = item.seq;
                sentAny = true;
                if (item.ev.ev === 'done' || item.ev.ev === 'interrupted') {
                  run.deliveredTerminal = true;
                }
              })
              .catch(() => {
                sub.closed = true;
                run.subscribers.delete(sub);
              });
            if (sub.closed) break;
          }
          if (sub.closed) break;
          const hasMore = run.events.some((item) => item.seq > cursor);
          if (hasMore) continue;
          if (run.finished) break;
          if (!sentAny) {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(() => {
                wakeResolve = null;
                void sse.write(': keepalive\n\n').catch(() => {
                  sub.closed = true;
                  run.subscribers.delete(sub);
                });
                resolve();
              }, KEEPALIVE_MS);
              timer.unref?.();
              wakeResolve = () => {
                clearTimeout(timer);
                wakeResolve = null;
                resolve();
              };
            });
          } else {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(() => {
                wakeResolve = null;
                resolve();
              }, KEEPALIVE_MS);
              timer.unref?.();
              wakeResolve = () => {
                clearTimeout(timer);
                wakeResolve = null;
                resolve();
              };
            });
          }
        }
      } finally {
        sub.closed = true;
        run.subscribers.delete(sub);
      }
      return 'streamed';
    },

    steer(runId, text) {
      const run = runs.get(runId);
      if (!run || run.finished) return false;
      const trimmed = text.trim();
      if (!trimmed) return false;
      run.steeringQueue.push(trimmed);
      return true;
    },

    stop(runId) {
      const run = runs.get(runId);
      if (!run || run.finished) return false;
      run.stopRequested = true;
      run.abort.abort();
      return true;
    },

    activeRuns(stream) {
      const out: LiveRunSummary[] = [];
      for (const run of runs.values()) {
        if (run.finished) continue;
        if (stream && !sameStream(run.stream, stream)) continue;
        out.push(summaryOf(run));
      }
      return out;
    },

    getSummary(runId) {
      const run = runs.get(runId);
      return run ? summaryOf(run) : null;
    },

    async shutdown() {
      for (const run of runs.values()) {
        if (run.fallbackTimer) {
          clearTimeout(run.fallbackTimer);
          run.fallbackTimer = null;
        }
        if (!run.finished) {
          run.stopRequested = true;
          run.abort.abort();
        }
      }
    },
  };
}
