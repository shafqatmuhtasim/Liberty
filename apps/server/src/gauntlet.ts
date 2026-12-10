import { randomUUID } from 'node:crypto';
import type {
  AnyItem,
  GauntletAttemptId,
  GauntletInput,
  GauntletStage,
  GauntletView,
  Instant,
  Item,
  LockdownStatus,
  StateVersion,
} from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import type { ModelBackend } from '@liberty/liber';
import { buildSystemPrompt } from '@liberty/liber';

export interface LocalGauntletConfig {
  readonly cooldownSec?: number;
  readonly roastSec?: number;
  readonly holdSec?: number;
  readonly confession?: string;
}

const DEFAULT_COOLDOWN_SEC = 15;
const DEFAULT_ROAST_SEC = 10;
const DEFAULT_HOLD_SEC = 10;
const DEFAULT_CONFESSION = 'I am breaking my promise early and giving up my focus session.';

interface ActiveAttempt {
  readonly attempt: GauntletAttemptId;
  readonly lockWhy: string;
  readonly lockPreset: string;
  readonly lockStartedAtMs: number;
  readonly lockUntilMs: number;
  readonly phrase: string;
  readonly cooldownSec: number;
  readonly roastSec: number;
  readonly holdMs: number;
  stage: 'cooldown' | 'confession' | 'roast' | 'shame_hold';
  stageStartedAtMs: number;
  accepted: number;
  roastLines: readonly string[];
  holdStartedAtMs: number | null;
}

function secondsLeftOf(startedMs: number, durationSec: number, nowMs: number): number {
  const elapsed = Math.floor(Math.max(0, nowMs - startedMs) / 1000);
  return Math.max(0, durationSec - elapsed);
}

function extractLiveItems(upserts: readonly { readonly e: string; readonly v: unknown }[]): AnyItem[] {
  return upserts.flatMap((u) => (u.e === 'item' ? [u.v as AnyItem] : [])).filter((item) => item.lifecycle === 'live');
}

export async function generatePersonalRoast(deps: {
  readonly user: UserPort;
  readonly backends: () => readonly ModelBackend[];
  readonly why: string;
  readonly preset: string;
  readonly minutesLasted: number;
  readonly totalMinutes: number;
}): Promise<readonly string[]> {
  const delta = await deps.user.changes(0 as StateVersion).catch(() => null);
  const items = delta ? extractLiveItems(delta.upserts) : [];
  const roastKits = items.filter((i): i is Item<'roast_kit'> => i.kind === 'roast_kit');
  const kitLines = roastKits.flatMap((k) => k.fields.lines).filter((l) => l.trim() !== '');
  const openTasks = items
    .filter((i): i is Item<'task'> => i.kind === 'task' && (i.fields.state === 'doing' || i.fields.state === 'todo'))
    .slice(0, 4)
    .map((t) => t.fields.title);

  const whyClean = deps.why.trim() || `your ${deps.preset} session`;
  const pct = deps.totalMinutes > 0 ? Math.min(99, Math.round((deps.minutesLasted / deps.totalMinutes) * 100)) : 0;

  // Deterministic, personal fallback that always cites the exact promise and live open tasks.
  const fallback: string[] = [
    kitLines[0] ??
      `You promised yourself “${whyClean}” and tapped out after ${deps.minutesLasted} of ${deps.totalMinutes} minutes (${pct}%).`,
    openTasks.length > 0
      ? `Still waiting on you right now: ${openTasks.slice(0, 2).map((t) => `“${t}”`).join(' and ')}. None of it gets done on YouTube or Discord.`
      : `Future-you set this wall for a reason. Present-you just wants cheap dopamine.`,
    kitLines[1] ?? `Close this panel, take one breath, and go finish the next 10 minutes.`,
  ];

  // Try the live AI backend with a tight 6s budget so the gauntlet never stalls.
  const primary = deps.backends().find((b) => b.id !== ('local-companion' as never));
  if (!primary) return fallback;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6_000);
  try {
    const prompt = [
      `The user is trying to break out of a Lockdown focus session early.`,
      `Session promise: "${whyClean}" (preset: ${deps.preset}).`,
      `Elapsed: ${deps.minutesLasted} minutes out of ${deps.totalMinutes} planned (${pct}%).`,
      openTasks.length > 0 ? `Open tasks waiting on them: ${openTasks.join(' | ')}.` : `No open tasks logged yet.`,
      kitLines.length > 0 ? `Personal roast material from past sessions: ${kitLines.slice(0, 3).join(' | ')}.` : '',
      `Write exactly 3 short, direct, brutally personal sentences (one per line, no bullets, no markdown, max 22 words each) calling out why quitting now is weak and pulling them back to "${whyClean}". Do not call any tools.`,
    ]
      .filter(Boolean)
      .join('\n');

    const sessionId = randomUUID() as never;
    const noTools = {
      defs: [],
      call: () => Promise.resolve(JSON.stringify({ error: 'tools disabled during lockdown roast' }) as never),
    };

    let text = '';
    for await (const ev of primary.run(
      {
        session: sessionId,
        gear: 'fast',
        system: buildSystemPrompt(),
        prefix: {
          session: sessionId,
          at: 0 as StateVersion,
          brief: '# Lockdown Gauntlet\nNo tools needed. Reply with 3 direct lines only.' as never,
          history: [`user: ${prompt}` as never],
        },
        viewContext: 'room: lockdown | stage: unlock_gauntlet_roast',
      },
      noTools,
      ctrl.signal,
    )) {
      if (ev.ev === 'text') text += ev.delta;
    }
    const lines = text
      .split(/\r?\n+/)
      .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((line) => line.length >= 12)
      .slice(0, 3);
    return lines.length >= 2 ? lines : fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export interface LocalGauntletController {
  view(nowMs: number): GauntletView | null;
  start(status: LockdownStatus, nowMs: number): GauntletView;
  step(
    attemptId: GauntletAttemptId,
    input: GauntletInput,
    deps: { readonly user: UserPort; readonly backends: () => readonly ModelBackend[]; readonly nowMs: number },
  ): Promise<{ readonly released: boolean; readonly view: GauntletView | null; readonly reason?: string }>;
  clear(): void;
}

/**
 * Real PC-local 4-station Lockdown unlock gauntlet (`cooldown` -> `confession` -> `roast` -> `shame_hold`).
 * Used when the user is at their own PC running Liberty locally in simulate mode; strictly disabled in `relay` mode.
 */
export function createLocalGauntlet(config: LocalGauntletConfig = {}): LocalGauntletController {
  const cooldownSec = config.cooldownSec ?? DEFAULT_COOLDOWN_SEC;
  const roastSec = config.roastSec ?? DEFAULT_ROAST_SEC;
  const holdMs = (config.holdSec ?? DEFAULT_HOLD_SEC) * 1000;
  const phrase = config.confession ?? DEFAULT_CONFESSION;

  let active: ActiveAttempt | null = null;
  let escalation = 0;

  const toStage = (a: ActiveAttempt, nowMs: number): GauntletStage => {
    switch (a.stage) {
      case 'cooldown':
        return {
          stage: 'cooldown',
          secondsLeft: secondsLeftOf(a.stageStartedAtMs, a.cooldownSec, nowMs),
          why: a.lockWhy || 'Focus session',
          minutesLasted: Math.max(0, Math.floor((nowMs - a.lockStartedAtMs) / 60_000)),
        };
      case 'confession':
        return {
          stage: 'confession',
          phrase: a.phrase,
          accepted: a.accepted,
        };
      case 'roast':
        return {
          stage: 'roast',
          lines: a.roastLines,
          secondsLeft: secondsLeftOf(a.stageStartedAtMs, a.roastSec, nowMs),
        };
      case 'shame_hold':
        return {
          stage: 'shame_hold',
          heldMs: a.holdStartedAtMs === null ? 0 : Math.max(0, nowMs - a.holdStartedAtMs),
          neededMs: a.holdMs,
        };
    }
  };

  const viewOf = (nowMs: number): GauntletView | null => {
    if (!active) return null;
    return {
      attempt: active.attempt,
      track: 'standard',
      escalation,
      stage: toStage(active, nowMs),
    };
  };

  return {
    view: viewOf,

    start(status, nowMs) {
      if (status.lock.state !== 'locked') throw new Error('lockdown is not active');
      if (active) return viewOf(nowMs)!;
      escalation += 1;
      active = {
        attempt: randomUUID() as GauntletAttemptId,
        lockWhy: status.lock.why,
        lockPreset: status.lock.preset,
        lockStartedAtMs: Date.parse(status.lock.startedAt) || nowMs,
        lockUntilMs: Date.parse(status.lock.until) || nowMs,
        phrase,
        cooldownSec,
        roastSec,
        holdMs,
        stage: 'cooldown',
        stageStartedAtMs: nowMs,
        accepted: 0,
        roastLines: [],
        holdStartedAtMs: null,
      };
      return viewOf(nowMs)!;
    },

    async step(attemptId, input, { user, backends, nowMs }) {
      if (!active || active.attempt !== attemptId) {
        return { released: false, view: viewOf(nowMs) };
      }

      if (input.in === 'never_mind') {
        active = null;
        return { released: false, view: null };
      }

      switch (active.stage) {
        case 'cooldown': {
          if (input.in === 'next' && secondsLeftOf(active.stageStartedAtMs, active.cooldownSec, nowMs) <= 0) {
            active.stage = 'confession';
            active.stageStartedAtMs = nowMs;
            active.accepted = 0;
          }
          return { released: false, view: viewOf(nowMs) };
        }
        case 'confession': {
          if (input.in === 'type') {
            // Only accept character-by-character typing (reject multi-char paste bursts > 2 chars).
            if (input.append.length <= 2) {
              for (const ch of input.append) {
                if (active.accepted < active.phrase.length && active.phrase[active.accepted] === ch) {
                  active.accepted += 1;
                } else {
                  break;
                }
              }
            }
          } else if (input.in === 'next' && active.accepted >= active.phrase.length) {
            const minutesLasted = Math.max(0, Math.floor((nowMs - active.lockStartedAtMs) / 60_000));
            const totalMinutes = Math.max(1, Math.round((active.lockUntilMs - active.lockStartedAtMs) / 60_000));
            active.roastLines = await generatePersonalRoast({
              user,
              backends,
              why: active.lockWhy,
              preset: active.lockPreset,
              minutesLasted,
              totalMinutes,
            });
            active.stage = 'roast';
            active.stageStartedAtMs = nowMs;
          }
          return { released: false, view: viewOf(nowMs) };
        }
        case 'roast': {
          if (input.in === 'next' && secondsLeftOf(active.stageStartedAtMs, active.roastSec, nowMs) <= 0) {
            active.stage = 'shame_hold';
            active.stageStartedAtMs = nowMs;
            active.holdStartedAtMs = null;
          }
          return { released: false, view: viewOf(nowMs) };
        }
        case 'shame_hold': {
          if (input.in === 'hold') {
            active.holdStartedAtMs = input.down ? nowMs : null;
          }
          if (active.holdStartedAtMs !== null && nowMs - active.holdStartedAtMs >= active.holdMs) {
            const why = active.lockWhy;
            active = null;
            return { released: true, view: null, reason: `Gauntlet completed early (${why || 'focus'})` };
          }
          return { released: false, view: viewOf(nowMs) };
        }
      }
    },

    clear() {
      active = null;
    },
  };
}

export function attachGauntletView(status: LockdownStatus, gauntlet: LocalGauntletController, nowMs: number): LockdownStatus {
  if (status.lock.state !== 'locked') {
    gauntlet.clear();
    return status.gauntlet === null ? status : { ...status, gauntlet: null };
  }
  const view = gauntlet.view(nowMs);
  return view ? { ...status, gauntlet: view } : status;
}

export function isLocalGauntletEnabled(lockdownMode: 'simulate' | 'relay', guardConnected: boolean): boolean {
  return lockdownMode === 'simulate' && !guardConnected;
}

export type GauntletStepResult = Awaited<ReturnType<LocalGauntletController['step']>>;
export type { Instant };
