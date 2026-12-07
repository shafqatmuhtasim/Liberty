import type { Instant, LockdownStatus, NonEmpty, TighteningEdit } from '@liberty/domain';
import { instantMs } from '@liberty/domain';

export const OPEN_STATUS: LockdownStatus = { lock: { state: 'open' }, gauntlet: null, integrity: 'ok', enforcers: [] };

/** A lock whose time has passed reads as open. */
export function settle(status: LockdownStatus, now: Instant): LockdownStatus {
  if (status.lock.state === 'locked' && instantMs(status.lock.until) <= instantMs(now)) return { ...status, lock: { state: 'open' } };
  return status;
}

const later = (a: Instant, b: Instant): Instant => (instantMs(a) >= instantMs(b) ? a : b);

/**
 * What the PC guard would do with already-clamped tightening edits, for dev runs with no guard
 * attached. Monotone like the guard: a lock only starts or grows, never shrinks.
 */
export function applyTightening(status: LockdownStatus, edits: NonEmpty<TighteningEdit>, now: Instant): LockdownStatus {
  let lock = settle(status, now).lock;
  for (const e of edits) {
    if (e.edit === 'lock.start') {
      lock =
        lock.state === 'locked'
          ? { ...lock, until: later(lock.until, e.until) }
          : instantMs(e.until) > instantMs(now)
            ? { state: 'locked', preset: e.preset, startedAt: now, until: e.until, why: e.why }
            : lock;
    } else if (e.edit === 'lock.extend' && lock.state === 'locked') {
      lock = { ...lock, until: later(lock.until, e.until) };
    }
  }
  return { ...status, lock, enforcers: [{ name: 'dev-simulator', healthy: true }] };
}
