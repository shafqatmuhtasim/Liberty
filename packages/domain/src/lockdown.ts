import * as z from 'zod';
import type { CardId, ConnectorId, GauntletAttemptId, Instant, NonEmpty, PresetId, TriggerId } from './ids';
import { HOUR_MS, instantFromMs, instantMs, isNonEmpty, parseInstant } from './ids';

/** Privileged state is NOT an item kind, so no ChangeSet can reach it. */
export interface BlockRule {
  readonly kind: 'domain' | 'pack' | 'executable';
  readonly value: string;
}
export interface ScheduleSpec {
  readonly preset: PresetId;
  readonly days: readonly number[];
  readonly from: string;
  readonly to: string;
}
export interface GauntletRules {
  readonly cooldownSec: number;
  readonly roastSec: number;
  readonly holdSec: number;
  readonly confession: string;
  readonly intensity: 1 | 2 | 3;
}

/** Direction is in the verb. These are monotone and idempotent: replay is harmless. */
export type TighteningEdit =
  | { readonly edit: 'lock.start'; readonly preset: PresetId; readonly until: Instant; readonly why: string }
  | { readonly edit: 'lock.extend'; readonly until: Instant }
  | { readonly edit: 'block.add'; readonly preset: PresetId; readonly rule: BlockRule }
  | { readonly edit: 'allow.remove'; readonly preset: PresetId; readonly rule: BlockRule }
  | { readonly edit: 'schedule.add'; readonly schedule: ScheduleSpec }
  | { readonly edit: 'gauntlet.tighten'; readonly rules: Partial<GauntletRules> };
export type LooseningEdit =
  | { readonly edit: 'lock.shorten'; readonly until: Instant }
  | { readonly edit: 'lock.release' }
  | { readonly edit: 'block.remove'; readonly preset: PresetId; readonly rule: BlockRule }
  | { readonly edit: 'allow.add'; readonly preset: PresetId; readonly rule: BlockRule }
  | { readonly edit: 'schedule.remove'; readonly schedule: ScheduleSpec }
  | { readonly edit: 'gauntlet.loosen'; readonly rules: Partial<GauntletRules> };
export type LockEdit = TighteningEdit | LooseningEdit;

/** Phone and VPS locks are capped here; longer locks stay available at the PC keyboard. */
export const MAX_REMOTE_LOCK_MS = 24 * HOUR_MS;

/** Caps every remote `lock.start` / `lock.extend` at now + 24h. Every other edit passes through unchanged. */
export function clampRemoteTighten(edits: NonEmpty<TighteningEdit>, now: Instant): NonEmpty<TighteningEdit> {
  const capMs = instantMs(now) + MAX_REMOTE_LOCK_MS;
  const cap = (e: TighteningEdit): TighteningEdit =>
    (e.edit === 'lock.start' || e.edit === 'lock.extend') && instantMs(e.until) > capMs ? { ...e, until: instantFromMs(capMs) } : e;
  const [first, ...rest] = edits;
  return [cap(first), ...rest.map(cap)];
}

const presetId = z.string().min(1).transform((s) => s as PresetId);
const instant = z
  .string()
  .refine((s) => parseInstant(s) !== null, 'expected ISO-8601 instant')
  .transform((s) => s as Instant);
const blockRule = z.object({ kind: z.enum(['domain', 'pack', 'executable']), value: z.string().min(1) }).strict();
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const schedule = z
  .object({ preset: presetId, days: z.array(z.number().int().min(0).max(6)), from: clock, to: clock })
  .strict();
const gauntletRules = z
  .object({
    cooldownSec: z.number().int().nonnegative(),
    roastSec: z.number().int().nonnegative(),
    holdSec: z.number().int().nonnegative(),
    confession: z.string().min(1),
    intensity: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  })
  .partial()
  .strict();
const tighteningEdit = z.discriminatedUnion('edit', [
  z.object({ edit: z.literal('lock.start'), preset: presetId, until: instant, why: z.string() }).strict(),
  z.object({ edit: z.literal('lock.extend'), until: instant }).strict(),
  z.object({ edit: z.literal('block.add'), preset: presetId, rule: blockRule }).strict(),
  z.object({ edit: z.literal('allow.remove'), preset: presetId, rule: blockRule }).strict(),
  z.object({ edit: z.literal('schedule.add'), schedule }).strict(),
  z.object({ edit: z.literal('gauntlet.tighten'), rules: gauntletRules }).strict(),
]);

/**
 * The remote relay's decoder. It has no branch for a loosening verb, so a phone
 * or VPS payload can never decode into one.
 */
export function parseTighteningEdits(raw: unknown): NonEmpty<TighteningEdit> | { readonly issues: NonEmpty<string> } {
  const r = z.array(tighteningEdit).min(1).safeParse(raw);
  if (r.success && isNonEmpty(r.data)) return r.data as NonEmpty<TighteningEdit>;
  const issues = r.success ? [] : r.error.issues.map((i) => `${i.path.join('.') || 'edits'}: ${i.message}`);
  return { issues: isNonEmpty(issues) ? issues : ['edits: expected at least one tightening edit'] };
}

export type GauntletStage =
  | { readonly stage: 'cooldown'; readonly secondsLeft: number; readonly why: string; readonly minutesLasted: number }
  | { readonly stage: 'confession'; readonly phrase: string; readonly accepted: number }
  | { readonly stage: 'roast'; readonly lines: readonly string[]; readonly secondsLeft: number }
  | { readonly stage: 'shame_hold'; readonly heldMs: number; readonly neededMs: number };
export type GauntletInput =
  | { readonly in: 'poll' }
  | { readonly in: 'type'; readonly append: string }
  | { readonly in: 'next' }
  | { readonly in: 'hold'; readonly down: boolean }
  | { readonly in: 'never_mind' };
export interface GauntletView {
  readonly attempt: GauntletAttemptId;
  readonly track: 'standard' | 'break_glass';
  readonly escalation: number;
  readonly stage: GauntletStage;
}

export interface LockdownStatus {
  readonly lock:
    | { readonly state: 'open' }
    | { readonly state: 'locked'; readonly preset: PresetId; readonly startedAt: Instant; readonly until: Instant; readonly why: string };
  readonly gauntlet: GauntletView | null;
  readonly integrity: 'ok' | 'recovered';
  readonly enforcers: readonly { readonly name: string; readonly healthy: boolean }[];
}
/** The UI's only door to lockdown. A phone/web client has no method that can loosen. */
export type LockdownBridge =
  | {
      /** Desktop shell → named pipe → guard. */
      readonly role: 'enforcer';
      status(): Promise<LockdownStatus>;
      /** Loosening comes back as `gauntlet`. */
      apply(edits: NonEmpty<LockEdit>): Promise<LockdownStatus>;
      advance(attempt: GauntletAttemptId, input: GauntletInput): Promise<LockdownStatus>;
    }
  | {
      /** Read-only replica + relay of tightening edits. */
      readonly role: 'remote';
      status(): Promise<LockdownStatus | 'pc_offline'>;
      tighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>;
    };

export interface TriggerSpec {
  readonly id: TriggerId;
  readonly when: string;
  readonly say: string;
}
export interface OutboundMessage {
  readonly connector: ConnectorId;
  readonly replyTo: CardId | null;
  readonly text: string;
}
export type PrivilegedIntent =
  | { readonly do: 'trigger.put'; readonly trigger: TriggerSpec }
  | { readonly do: 'trigger.remove'; readonly id: TriggerId }
  | { readonly do: 'outbox.send'; readonly message: OutboundMessage }
  | { readonly do: 'policy.put'; readonly key: 'nudge' | 'vip_senders' | 'quiet_hours'; readonly value: unknown }
  | { readonly do: 'connector.put'; readonly connector: ConnectorId; readonly config: unknown };
/** What a model may DRAFT for a UI confirm card. It cannot even spell a loosening edit. */
export type LiberDraftable =
  | Exclude<PrivilegedIntent, { do: 'connector.put' }>
  /** Accept → LockdownBridge. */
  | { readonly do: 'lock.tighten'; readonly edits: NonEmpty<TighteningEdit> };
export type Confirmable = PrivilegedIntent | LiberDraftable;
