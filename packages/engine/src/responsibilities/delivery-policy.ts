/**
 * Decides whether a pending notification goes out now, later, or never. Pure: the caller supplies
 * every fact, read inside the transaction that releases it, so a restart or a replay reaches the
 * same answer. The nudge gate from the domain supplies cooldown and back-off for routine nudges.
 */
import type { CardId, GateContext, Instant, IsoDate } from '@liberty/domain';
import { NUDGE_COOLDOWN_MS, nudgeGate } from '@liberty/domain';
import type { QuietHours } from './time-rule';
import { inQuietHours, localDayKey, quietEnd } from './time-rule';

export type NotifyClass = 'requested' | 'decision' | 'routine';

export interface DeliveryFacts {
  readonly class: NotifyClass;
  readonly nowMs: number;
  readonly ageMs: number;
  readonly tz: string;
  readonly quiet: QuietHours | null;
  readonly quietAppliesToReminders: boolean;
  /** The thing this notification was about no longer exists or is no longer active. */
  readonly inactive: boolean;
  /** Everything it names was resolved before it could be sent. */
  readonly resolved: boolean;
  /** The owner already saw it on some device. */
  readonly read: boolean;
  readonly gate: GateContext;
  readonly subject: string;
}

export type Verdict =
  | { readonly act: 'send' }
  | { readonly act: 'defer'; readonly untilMs: number; readonly reason: string }
  | { readonly act: 'suppress'; readonly reason: string };

/** A deferred notice that is still unsent after this long is dropped: the moment has passed. */
export const EXPIRES_AFTER_MS = 36 * 60 * 60_000;

const suppress = (reason: string): Verdict => ({ act: 'suppress', reason });


function gone(f: DeliveryFacts): Verdict | null {
  if (f.inactive) return suppress('inactive');
  if (f.resolved) return suppress('resolved');
  if (f.read) return suppress('read');
  if (f.ageMs > EXPIRES_AFTER_MS) return suppress('expired');
  return null;
}

function quietVerdict(f: DeliveryFacts): Verdict | null {
  if (f.class === 'requested' && !f.quietAppliesToReminders) return null;
  if (!inQuietHours(f.nowMs, f.quiet)) return null;
  return { act: 'defer', untilMs: quietEnd(f.nowMs, f.quiet), reason: 'quiet_hours' };
}

function gateVerdict(f: DeliveryFacts): Verdict | null {
  if (f.class === 'requested') return null;
  const now = new Date(f.nowMs).toISOString() as Instant;
  const signal = f.class === 'decision' ? ({ signal: 'urgent_card', card: f.subject as CardId } as const) : ({ signal: 'first_unlock', day: localDayKey(f.nowMs, f.tz) as IsoDate } as const);
  const verdict = nudgeGate(signal, f.gate, now);
  if (verdict.deliver) return null;
  return { act: 'defer', untilMs: f.nowMs + NUDGE_COOLDOWN_MS, reason: verdict.why };
}

/** Order matters: gone things never wait for quiet hours, and requested reminders skip the nudge gate. */
export function decideDelivery(f: DeliveryFacts): Verdict {
  const dropped = gone(f);
  if (dropped) return dropped;
  const held = quietVerdict(f) ?? gateVerdict(f);
  if (held) return held;
  return { act: 'send' };
}
