import type { CardId, CommandId, ItemId, ItemVersion, LedgerId, NonEmpty, ProposalId, SessionId, SpaceId, StateVersion } from './ids';
import { newItemId } from './ids';
import type { FieldSpec } from './fields';
import type { Label, Principal, Taint } from './trust';
import type { FieldsOf, Item, KindName, MutableKind } from './kinds';
import type { StreamRef } from './blocks';

/** Compare-and-swap evidence: what the writer saw in the fields it is about to change. */
export interface Base {
  readonly version: ItemVersion;
  /** Field name to value seen; the reserved key `body` holds the body seen. */
  readonly preimage: Readonly<Record<string, unknown>>;
}
type OpOf<K> = K extends KindName
  ?
      | { readonly op: 'create'; readonly kind: K; readonly id: ItemId<K>; readonly spaceId: SpaceId | null; readonly fields: FieldsOf<K>; readonly body: string }
      | (K extends MutableKind
          ?
              | { readonly op: 'patch'; readonly kind: K; readonly id: ItemId<K>; readonly set: Partial<FieldsOf<K>>; readonly body?: string; readonly base: Base }
              | { readonly op: 'archive'; readonly kind: K; readonly id: ItemId<K>; readonly base: Base }
          : never)
  : never;
export type AnyOp = OpOf<KindName>;

/** Callers never assemble CAS evidence by hand; these capture it from the item they hold. */
export function create<K extends KindName>(
  kind: K,
  spaceId: SpaceId | null,
  fields: FieldsOf<NoInfer<K>>,
  body = '',
): AnyOp & { readonly id: ItemId<K> } {
  return { op: 'create', kind, id: newItemId<K>(), spaceId, fields, body } as unknown as AnyOp & { readonly id: ItemId<K> };
}

export function edit<K extends MutableKind>(item: Item<K>, set: Partial<FieldsOf<NoInfer<K>>>, body?: string): AnyOp {
  const seen = item.fields as Readonly<Record<string, unknown>>;
  const preimage: Record<string, unknown> = {};
  for (const key of Object.keys(set)) preimage[key] = Object.hasOwn(seen, key) ? seen[key] : undefined;
  if (body !== undefined) preimage['body'] = item.body;
  const base: Base = { version: item.version, preimage };
  return (body === undefined
    ? { op: 'patch', kind: item.kind, id: item.id, set, base }
    : { op: 'patch', kind: item.kind, id: item.id, set, body, base }) as unknown as AnyOp;
}

export function archive<K extends MutableKind>(item: Item<K>): AnyOp {
  return { op: 'archive', kind: item.kind, id: item.id, base: { version: item.version, preimage: { lifecycle: item.lifecycle } } } as unknown as AnyOp;
}

export interface ChangeSet {
  /** Idempotency key; replays return the stored Outcome. */
  readonly commandId: CommandId;
  /** Atomic: all or none. */
  readonly ops: NonEmpty<AnyOp>;
}

/** How sure the user sounded. The model reports it; the SERVER decides what it permits. */
export type Stance = 'clear' | 'reversal' | 'self_report' | 'hedged' | 'implied' | 'vent';
export type Disposition =
  | { readonly do: 'commit' }
  | { readonly do: 'propose'; readonly reason: 'tainted' | 'hedged' | 'remember' }
  | { readonly do: 'diary' };

const COMMIT = { do: 'commit' } as const;
const DIARY = { do: 'diary' } as const;
const TAINTED = { do: 'propose', reason: 'tainted' } as const;
/** memory.md §3 as data. A new stance does not compile until both columns exist. */
export const WRITE_POLICY = {
  clear: { clean: COMMIT, tainted: TAINTED },
  reversal: { clean: COMMIT, tainted: TAINTED },
  self_report: { clean: COMMIT, tainted: TAINTED },
  hedged: { clean: { do: 'propose', reason: 'hedged' }, tainted: TAINTED },
  /** DB unique(turn_id) caps this at one per turn. */
  implied: { clean: { do: 'propose', reason: 'remember' }, tainted: TAINTED },
  vent: { clean: DIARY, tainted: DIARY },
} as const satisfies Record<Stance, Record<Taint, Disposition>>;

const VENT_LEXICON: readonly RegExp[] = [
  /\bmaybe i(?:'ll| will| should)? (?:just )?(?:quit|kill|drop|scrap|burn|give up on|abandon|delete|nuke)\b/,
  /\bi (?:just )?(?:want|wanna) to (?:quit|give up|disappear|scream)\b/,
  /\bi give up\b/,
  /\bwhat'?s the point\b/,
  /\bscrew (?:it|this|everything)\b/,
  /\bfml\b/,
  /\bburn it (?:all )?down\b/,
  /\bi hate (?:my|this|everything|it all)\b/,
  /\bi can'?t (?:do|take) (?:this|it) anymore\b/,
];
const HEDGE_LEXICON =
  /\b(?:maybe|perhaps|probably|possibly|might|i think|i guess|i suppose|not sure|unsure|idk|dunno|kinda|kind of|sorta|sort of|could be|or something|not certain|if i had to guess|tentatively|ish)\b/;

/**
 * Deterministic safety ratchet: inspects the turn's user message and may ONLY
 * downgrade an overconfident `clear`/`reversal` toward `hedged` or `vent`.
 * Every other stance passes through untouched, so it can never upgrade.
 */
export function downgradeByHedgeLexicon(reported: Stance, userText: string): Stance {
  if (reported !== 'clear' && reported !== 'reversal') return reported;
  const text = userText.toLowerCase().replace(/[‘’ʼ]/g, "'");
  if (VENT_LEXICON.some((r) => r.test(text))) return 'vent';
  return HEDGE_LEXICON.test(text) ? 'hedged' : reported;
}

export type SourceRef =
  | { readonly kind: 'ledger'; readonly id: LedgerId }
  | { readonly kind: 'card'; readonly id: CardId }
  | { readonly kind: 'item'; readonly id: ItemId };

export interface FieldChange {
  readonly field: string;
  /** Drives the diff row renderer. */
  readonly spec: FieldSpec;
  readonly before: unknown;
  readonly after: unknown;
  readonly label: Label;
}
export interface ItemChange {
  readonly itemId: ItemId;
  readonly kind: KindName;
  readonly op: AnyOp['op'];
  readonly changes: readonly FieldChange[];
}
export interface Receipt {
  readonly commandId: CommandId;
  readonly actor: Principal;
  readonly changes: NonEmpty<ItemChange>;
  readonly at: StateVersion;
  readonly undo: 'available' | 'undone' | 'scrubbed';
}
export type ProposalReason = 'tainted' | 'hedged' | 'remember' | 'conflict';
export interface Proposal {
  readonly id: ProposalId;
  readonly reason: ProposalReason;
  readonly ops: NonEmpty<AnyOp>;
  readonly preview: NonEmpty<ItemChange>;
  readonly sources: readonly SourceRef[];
  readonly stream: StreamRef | null;
  readonly status: 'pending' | 'accepted' | 'rejected';
  /** Hedged chips come back once, never as a queue. */
  readonly resurfaced: boolean;
}
export type Rejection =
  | { readonly why: 'invalid'; readonly issues: NonEmpty<string> }
  | { readonly why: 'source_forgotten' }
  | { readonly why: 'session_cut' }
  | { readonly why: 'undo_unavailable' }
  | { readonly why: 'needs_ui_confirmation' };
export type Outcome =
  | { readonly kind: 'committed'; readonly receipt: Receipt }
  | { readonly kind: 'proposed'; readonly proposal: Proposal }
  | { readonly kind: 'diary_only' }
  | { readonly kind: 'rejected'; readonly rejection: Rejection };
export type Decision =
  /** Retyped fields become `user`. */
  | { readonly accept: true; readonly retyped?: Readonly<Record<string, unknown>> }
  | { readonly accept: false };

export type ForgetTarget =
  | { readonly kind: 'ledger'; readonly id: LedgerId }
  | { readonly kind: 'card'; readonly id: CardId };
export interface ForgetReport {
  readonly alreadyGone: boolean;
  readonly erased: readonly LedgerId[];
  readonly needsReview: readonly ItemId[];
  readonly cutSessions: readonly SessionId[];
  readonly at: StateVersion;
}
