import type { Instant, LockdownStatus, NonEmpty, PresetId, TighteningEdit } from '@liberty/domain';
import { instantFromMs, instantMs } from '@liberty/domain';
import type { LockdownConfig, LockdownPresetConfig, LockdownSchedule } from './settings';

const JS_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const DAY_MIN = 24 * 60;
const MINUTE_MS = 60_000;

export interface ScheduleWindow {
  readonly open: boolean;
  /** Unique per schedule + local window opening timestamp so a broken-out window never re-arms in a loop. */
  readonly occurrenceKey: string | null;
  readonly startedAt: Instant | null;
  readonly until: Instant | null;
  readonly nextStart: Instant | null;
}

/** Parses "09:00" or "9:30" into minutes since local midnight. */
export function parseClockMinutes(raw: string): number | null {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h > 23 || min > 59 ? null : h * 60 + min;
}

function localMidnightMs(nowDate: Date): number {
  const d = new Date(nowDate.getTime());
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Evaluates a weekly recurring Lockdown schedule at `nowDate` in local wall time.
 * Overnight windows (e.g. 23:30 → 07:00) belong to the weekday on which they begin.
 */
export function activeScheduleWindow(schedule: LockdownSchedule, nowDate: Date): ScheduleWindow {
  const start = parseClockMinutes(schedule.startTime);
  const end = parseClockMinutes(schedule.endTime);
  if (start === null || end === null || start === end || schedule.days.length === 0) {
    return { open: false, occurrenceKey: null, startedAt: null, until: null, nextStart: null };
  }

  const nowMs = nowDate.getTime();
  const midnight = localMidnightMs(nowDate);
  const minute = (nowMs - midnight) / MINUTE_MS;
  const day = nowDate.getDay();
  const hasDay = (offset: number) => schedule.days.includes(JS_DAYS[(day + offset + 7) % 7] ?? '');
  const overnight = end <= start;

  let startMs: number | null = null;
  let untilMs: number | null = null;

  if (!overnight && hasDay(0) && minute >= start && minute < end) {
    startMs = midnight + start * MINUTE_MS;
    untilMs = midnight + end * MINUTE_MS;
  } else if (overnight && hasDay(0) && minute >= start) {
    startMs = midnight + start * MINUTE_MS;
    untilMs = midnight + (DAY_MIN + end) * MINUTE_MS;
  } else if (overnight && hasDay(-1) && minute < end) {
    startMs = midnight + (start - DAY_MIN) * MINUTE_MS;
    untilMs = midnight + end * MINUTE_MS;
  }

  let nextStartMs: number | null = null;
  for (let offset = 0; offset <= 7 && nextStartMs === null; offset++) {
    const candidate = midnight + (offset * DAY_MIN + start) * MINUTE_MS;
    if (hasDay(offset) && candidate > nowMs) nextStartMs = candidate;
  }

  if (startMs !== null && untilMs !== null) {
    const startedAt = instantFromMs(startMs);
    return {
      open: true,
      occurrenceKey: `${schedule.id}:${startedAt}`,
      startedAt,
      until: instantFromMs(untilMs),
      nextStart: nextStartMs === null ? null : instantFromMs(nextStartMs),
    };
  }

  return {
    open: false,
    occurrenceKey: null,
    startedAt: null,
    until: null,
    nextStart: nextStartMs === null ? null : instantFromMs(nextStartMs),
  };
}

/** Builds monotone tightening edits (`lock.start` + `block.add` for domains and processes) for a preset. */
export function buildScheduledEdits(
  preset: LockdownPresetConfig,
  until: Instant,
  why: string,
): NonEmpty<TighteningEdit> {
  const pid = preset.id as PresetId;
  const edits: [TighteningEdit, ...TighteningEdit[]] = [{ edit: 'lock.start', preset: pid, until, why }];
  for (const domain of preset.domains) {
    if (domain.trim()) edits.push({ edit: 'block.add', preset: pid, rule: { kind: 'domain', value: domain.trim() } });
  }
  for (const proc of preset.processes) {
    if (proc.trim()) edits.push({ edit: 'block.add', preset: pid, rule: { kind: 'executable', value: proc.trim() } });
  }
  return edits;
}

export interface NextScheduledWindow {
  readonly scheduleId: string;
  readonly name: string;
  readonly presetId: string;
  readonly startsAt: string;
  readonly openNow: boolean;
}

export interface LockdownSchedulerStatus {
  readonly enabledCount: number;
  readonly autoArmedCount: number;
  readonly lastCheckAt: string | null;
  readonly lastArmedAt: string | null;
  readonly lastArmedSchedule: string | null;
  readonly nextWindow: NextScheduledWindow | null;
}

export interface LockdownScheduler {
  tick(nowDate?: Date): Promise<{ readonly armed: boolean; readonly scheduleName: string | null; readonly until: string | null }>;
  status(nowDate?: Date): LockdownSchedulerStatus;
}

export interface LockdownSchedulerDeps {
  readonly getConfig: () => LockdownConfig;
  readonly getLockdown: () => LockdownStatus;
  readonly arm: (edits: NonEmpty<TighteningEdit>, meta: { readonly schedule: LockdownSchedule; readonly preset: LockdownPresetConfig; readonly until: Instant }) => Promise<void>;
  readonly onTick?: (nowIso: Instant) => void;
}

/**
 * Autonomous weekly Lockdown scheduler. Monitors enabled schedules, arms monotone tightening edits
 * when a window opens, never loosens an active lock, and never re-arms the same window occurrence
 * after a user completes the Unlock Gauntlet.
 */
export function createLockdownScheduler(deps: LockdownSchedulerDeps): LockdownScheduler {
  const handled = new Set<string>();
  let autoArmedCount = 0;
  let lastCheckAt: string | null = null;
  let lastArmedAt: string | null = null;
  let lastArmedSchedule: string | null = null;
  let inFlight: Promise<{ readonly armed: boolean; readonly scheduleName: string | null; readonly until: string | null }> | null = null;

  const remember = (key: string) => {
    handled.add(key);
    if (handled.size > 128) {
      const oldest = handled.values().next().value;
      if (oldest) handled.delete(oldest);
    }
  };

  const runTick = async (nowDate: Date) => {
    const nowIso = nowDate.toISOString() as Instant;
    lastCheckAt = nowIso;
    deps.onTick?.(nowIso);

    const cfg = deps.getConfig();
    const current = deps.getLockdown();

    for (const schedule of cfg.schedules) {
      if (!schedule.enabled) continue;
      const win = activeScheduleWindow(schedule, nowDate);
      if (!win.open || !win.until || !win.occurrenceKey) continue;
      if (handled.has(win.occurrenceKey)) continue;

      const preset = cfg.presets.find((p) => p.id === schedule.presetId) ?? cfg.presets[0];
      if (!preset) continue;

      // Mark this occurrence handled before async arming so concurrent ticks never double-arm.
      remember(win.occurrenceKey);

      // Respect an existing longer lock without shortening or logging a duplicate session.
      if (current.lock.state === 'locked' && instantMs(current.lock.until) >= instantMs(win.until)) {
        continue;
      }

      const why = `Scheduled: ${schedule.name}`;
      const edits = buildScheduledEdits(preset, win.until, why);
      await deps.arm(edits, { schedule, preset, until: win.until });
      autoArmedCount++;
      lastArmedAt = nowIso;
      lastArmedSchedule = schedule.name;
      return { armed: true, scheduleName: schedule.name, until: win.until };
    }

    return { armed: false, scheduleName: null, until: null };
  };

  return {
    tick(nowDate = new Date()) {
      if (inFlight) return inFlight;
      inFlight = runTick(nowDate).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },

    status(nowDate = new Date()): LockdownSchedulerStatus {
      const cfg = deps.getConfig();
      const enabled = cfg.schedules.filter((s) => s.enabled);
      let nextWindow: NextScheduledWindow | null = null;
      let bestMs = Number.POSITIVE_INFINITY;

      for (const s of enabled) {
        const win = activeScheduleWindow(s, nowDate);
        if (win.open && win.startedAt) {
          nextWindow = { scheduleId: s.id, name: s.name, presetId: s.presetId, startsAt: win.startedAt, openNow: true };
          bestMs = 0;
          break;
        }
        if (win.nextStart) {
          const ms = Date.parse(win.nextStart);
          if (ms < bestMs) {
            bestMs = ms;
            nextWindow = { scheduleId: s.id, name: s.name, presetId: s.presetId, startsAt: win.nextStart, openNow: false };
          }
        }
      }

      return {
        enabledCount: enabled.length,
        autoArmedCount,
        lastCheckAt,
        lastArmedAt,
        lastArmedSchedule,
        nextWindow,
      };
    },
  };
}
