/**
 * Liberty v1 — Synthesized Type & Signature Sketch (Arena Base: Candidate B + Grafts A & C).
 *
 * One file for review. Each §banner is a package (see module-map.md); in the repo
 * each is its own workspace package and only its public entrypoint is importable.
 * Anything declared without `export` here is package-internal there.
 *
 * Four load-bearing ideas:
 *   1. The principal is the PORT you hold, never a field in a request.
 *   2. Every user-visible mutable thing is an `Item` of a registered kind, so
 *      Undo, taint, lineage, forget, sync and diff UI are written exactly once.
 *   3. Chat Generative UI cards and Space canvas widgets share ONE Block registry.
 *   4. Everything computable (mastery, FIRe, brief, life pulse, drill state, presence)
 *      is a pure function of items + ledger. Nothing derived is stored as truth.
 */

const todo = (): never => {
  throw new Error('not implemented');
};

export type NonEmpty<T> = readonly [T, ...T[]];
export type Component<P> = (props: P) => unknown; // stands in for React.FC<P>
export interface Schema<T> {
  parse(raw: unknown): T; // stands in for a Zod schema
}
function schema<T>(_name: string): Schema<T> {
  return { parse: (): T => todo() };
}

// ═══════════════════════════════════════════════════════════════════════════
// §1 packages/domain — identities and the trust lattice   (pure, zero deps)
// ═══════════════════════════════════════════════════════════════════════════

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type LedgerId = Brand<string, 'LedgerId'>;
export type CardId = Brand<string, 'CardId'>;
export type SessionId = Brand<string, 'SessionId'>;
export type ThreadId = Brand<string, 'ThreadId'>;
export type TurnId = Brand<string, 'TurnId'>;
export type CommandId = Brand<string, 'CommandId'>; // UI: uuidv7. Liber: uuidv5(turnId, toolCallId)
export type ProposalId = Brand<string, 'ProposalId'>;
export type TriggerId = Brand<string, 'TriggerId'>;
export type DeviceId = Brand<string, 'DeviceId'>;
export type ConnectorId = Brand<string, 'ConnectorId'>;
export type SubskillId = Brand<string, 'SubskillId'>;
export type DrillId = Brand<string, 'DrillId'>;
export type PresetId = Brand<string, 'PresetId'>;
export type GauntletAttemptId = Brand<string, 'GauntletAttemptId'>;
export type OccurrenceKey = Brand<string, 'OccurrenceKey'>;
export type StateVersion = Brand<number, 'StateVersion'>; // commit-ordered, global
export type ItemVersion = Brand<number, 'ItemVersion'>;
export type IsoDate = Brand<string, 'IsoDate'>;
export type Instant = Brand<string, 'Instant'>;

declare const kindTag: unique symbol;
export type ItemId<K extends string = string> = Brand<string, 'ItemId'> & { readonly [kindTag]?: K };
export type SpaceId = ItemId<'space'>;

export type Principal = 'user' | 'assistant' | 'external' | 'os';
/** Provenance of a piece of text. `external` is absorbing under every join. */
export type Label = Principal;
export type Taint = 'clean' | 'tainted';
export const joinTaint = (a: Taint, b: Taint): Taint => (a === 'tainted' || b === 'tainted' ? 'tainted' : 'clean');

declare const externalText: unique symbol;
/**
 * Attacker-authored text. Deliberately NOT a string subtype: it cannot be
 * concatenated into a prompt, used as an href, or parsed as a block.
 * Only ds/InertText can open it.
 */
export interface ExternalText {
  readonly [externalText]: string;
}

// ═══════════════════════════════════════════════════════════════════════════
// §2 packages/domain — kind registry (the ONE list of record shapes)
//    Derives: TS types, validation, endorsement, VFS markdown, diff rows,
//    generic record editor, sync entity typing.
// ═══════════════════════════════════════════════════════════════════════════

export type FieldSpec =
  | { readonly t: 'text'; readonly nullable?: true }
  | { readonly t: 'enum'; readonly of: readonly string[]; readonly nullable?: true }
  | { readonly t: 'date'; readonly nullable?: true }
  | { readonly t: 'instant'; readonly nullable?: true }
  | { readonly t: 'number'; readonly nullable?: true }
  | { readonly t: 'bool'; readonly nullable?: true }
  | { readonly t: 'ref'; readonly to: string; readonly nullable?: true }
  | { readonly t: 'doc'; readonly schema: Schema<unknown>; readonly nullable?: true };
export type Fields = Readonly<Record<string, FieldSpec>>;

type RawValue<S> = S extends { readonly t: 'text' } ? string
  : S extends { readonly t: 'enum'; readonly of: readonly (infer E)[] } ? E
  : S extends { readonly t: 'date' } ? IsoDate
  : S extends { readonly t: 'instant' } ? Instant
  : S extends { readonly t: 'number' } ? number
  : S extends { readonly t: 'bool' } ? boolean
  : S extends { readonly t: 'ref'; readonly to: infer K extends string } ? ItemId<K>
  : S extends { readonly t: 'doc'; readonly schema: Schema<infer V> } ? V
  : never;
export type ValueOf<S> = S extends { readonly nullable: true } ? RawValue<S> | null : RawValue<S>;
export type Infer<F> = { readonly [P in keyof F]: ValueOf<F[P]> };

export const f = {
  text: { t: 'text' } as const,
  date: { t: 'date' } as const,
  instant: { t: 'instant' } as const,
  number: { t: 'number' } as const,
  bool: { t: 'bool' } as const,
  oneOf: <const V extends readonly string[]>(...of: V) => ({ t: 'enum', of }) as const,
  ref: <const K extends string>(to: K) => ({ t: 'ref', to }) as const,
  doc: <V>(s: Schema<V>) => ({ t: 'doc', schema: s }) as const,
  opt: <const S extends FieldSpec>(s: S) => ({ ...s, nullable: true as const }),
};

/**
 * Accepting a tainted proposal endorses closed-vocabulary values only.
 * Free text keeps `external`. Derived from the field type, so a new field
 * cannot be forgotten from an allowlist.
 */
export const endorsable = (s: FieldSpec): boolean => s.t !== 'text' && s.t !== 'doc';

export interface KindDef {
  readonly fields: Fields;
  readonly appendOnly: boolean;
  /** Checked on the MERGED post-state inside the commit transaction. */
  readonly invariant?: (fields: never) => string | null;
}
const mutable = <const F extends Fields>(fields: F, invariant?: (v: Infer<F>) => string | null) =>
  ({ fields, appendOnly: false as const, invariant });
const appendOnly = <const F extends Fields>(fields: F) => ({ fields, appendOnly: true as const });

/** Unified visual placement: Space canvases place the exact same Block registry used in chat. */
export interface BlockPlacement {
  readonly block: CoreBlockName | ModuleKindName; // e.g. "task_board", "github/pulls"
  readonly slot: 'main' | 'side';
  readonly order: number;
  readonly params: Readonly<Record<string, unknown>>;
}
export type Priorities =
  | readonly [ItemId<'task'>]
  | readonly [ItemId<'task'>, ItemId<'task'>]
  | readonly [ItemId<'task'>, ItemId<'task'>, ItemId<'task'>];

export const CORE_KINDS = {
  space: mutable({
    name: f.text,
    accentHue: f.number,
    texture: f.oneOf('plain', 'grain', 'dither', 'glass', 'gradient'),
    effect: f.opt(f.text),
    layout: f.doc(schema<readonly BlockPlacement[]>('layout')),
  }),
  task: mutable({
    title: f.text,
    state: f.oneOf('todo', 'doing', 'done', 'dropped'),
    size: f.oneOf('micro', 'normal'), // `micro` feeds the While-You-Wait queue
    due: f.opt(f.date), // past due renders as "carried"; there is no "overdue" state
    parent: f.opt(f.ref('task')), // project / roadmap nesting
  }),
  decision: mutable({
    title: f.text,
    state: f.oneOf('open', 'decided', 'reversed'),
    choice: f.opt(f.text),
    rejected: f.doc(schema<readonly string[]>('rejected')),
  }),
  event: mutable({ title: f.text, start: f.instant, minutes: f.number, flex: f.oneOf('fixed', 'movable') }),
  note: mutable({ title: f.text }),
  person: mutable({ name: f.text, role: f.opt(f.text) }),
  habit: mutable({ title: f.text, direction: f.oneOf('build', 'break'), perWeek: f.number }),
  habit_log: appendOnly({ habit: f.ref('habit'), on: f.date, result: f.oneOf('done', 'slipped', 'skipped') }),
  check_in: mutable({ on: f.date, energy: f.oneOf('full_send', 'normal', 'low_battery'), mood: f.opt(f.number) }),
  day_plan: mutable({ on: f.date, priorities: f.doc(schema<Priorities>('priorities')) }),
  /** Self-reported behaviour. Reconciled with OS intervals at READ time; never merged into them. */
  observation: appendOnly({
    category: f.oneOf('gaming', 'social', 'sleep', 'work', 'other'),
    from: f.opt(f.instant),
    to: f.opt(f.instant),
    precision: f.oneOf('exact', 'approximate'),
  }),
  skill_track: mutable({
    goal: f.text,
    graph: f.doc(schema<SkillGraph>('skill_graph')),
    phase: f.oneOf('diagnosing', 'learning', 'assessing', 'complete', 'parked'),
  }),
  /** Singleton. The 1–2 active-track cap is the SHAPE: there is no third slot to fill. */
  learn_slots: mutable(
    { first: f.opt(f.ref('skill_track')), second: f.opt(f.ref('skill_track')) },
    (v) => (v.first !== null && v.first === v.second ? 'same track in both slots' : null),
  ),
  /** The only Learn evidence. There is no `read` mode: reading counts for zero. */
  attempt: appendOnly({
    track: f.ref('skill_track'),
    subskill: f.doc(schema<SubskillId>('subskill')),
    drill: f.doc(schema<DrillId>('drill')),
    mode: f.oneOf('diagnostic', 'teach_back_text', 'teach_back_voice', 'applied', 'integrative_final', 'real_world_rep'),
    grade: f.oneOf('again', 'hard', 'good', 'easy'),
    help: f.oneOf('unaided', 'hinted', 'after_reveal'),
    edgeCase: f.bool,
    at: f.instant,
  }),
  curiosity: mutable({ title: f.text, url: f.opt(f.text) }), // parking lot
  /** Pre-written gauntlet material. An item, so `forget()` reaches it through lineage. */
  roast_kit: mutable({ lines: f.doc(schema<readonly string[]>('roasts')) }),
} satisfies Record<string, KindDef>;

export type CoreKinds = typeof CORE_KINDS;
export type CoreKindName = keyof CoreKinds;
export type ModuleKindName = `${string}/${string}`;
export type KindName = CoreKindName | ModuleKindName;
export type MutableKind =
  | { [K in CoreKindName]: CoreKinds[K]['appendOnly'] extends true ? never : K }[CoreKindName]
  | ModuleKindName;
export type FieldsOf<K> = K extends CoreKindName ? Infer<CoreKinds[K]['fields']> : Readonly<Record<string, unknown>>;

export interface Item<K extends KindName = KindName> {
  readonly id: ItemId<K>;
  readonly kind: K;
  readonly spaceId: SpaceId | null;
  readonly version: ItemVersion;
  readonly lifecycle: 'live' | 'archived';
  readonly fields: FieldsOf<K>;
  readonly body: string;
  readonly labels: Readonly<Record<string, Label>>; // per field + "body"
  readonly needsReview: boolean; // a source was forgotten; default Keep
}
type ItemOf<K> = K extends KindName ? Item<K> : never;
export type AnyItem = ItemOf<KindName>;

export interface ItemReader {
  get<K extends KindName>(id: ItemId<K>): Item<K> | undefined;
  list<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[];
}

// ═══════════════════════════════════════════════════════════════════════════
// §3 packages/domain — commands, write policy, outcomes (the ordinary boundary)
// ═══════════════════════════════════════════════════════════════════════════

/** Compare-and-swap evidence: what the writer saw in the fields it is about to change. */
export interface Base {
  readonly version: ItemVersion;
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
  _kind: K, _spaceId: SpaceId | null, _fields: FieldsOf<NoInfer<K>>, _body?: string,
): AnyOp & { readonly id: ItemId<K> } { return todo(); }
export function edit<K extends MutableKind>(
  _item: Item<K>, _set: Partial<FieldsOf<NoInfer<K>>>, _body?: string,
): AnyOp { return todo(); }
export function archive<K extends MutableKind>(_item: Item<K>): AnyOp { return todo(); }

export interface ChangeSet {
  readonly commandId: CommandId; // idempotency key; replays return the stored Outcome
  readonly ops: NonEmpty<AnyOp>; // atomic: all or none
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
  implied: { clean: { do: 'propose', reason: 'remember' }, tainted: TAINTED }, // DB unique(turn_id) → max 1
  vent: { clean: DIARY, tainted: DIARY },
} as const satisfies Record<Stance, Record<Taint, Disposition>>;

/**
 * Deterministic safety ratchet grafted from Candidate A: inspects the turn's user message
 * and may ONLY downgrade an overconfident model stance (e.g. clear → hedged), never upgrade it.
 */
export function downgradeByHedgeLexicon(_reported: Stance, _userText: string): Stance {
  // TODO: if reported ∈ {'clear', 'reversal'} and userText matches hedge/vent lexicon -> return 'hedged'
  return todo();
}

export type SourceRef =
  | { readonly kind: 'ledger'; readonly id: LedgerId }
  | { readonly kind: 'card'; readonly id: CardId }
  | { readonly kind: 'item'; readonly id: ItemId };

export interface FieldChange {
  readonly field: string;
  readonly spec: FieldSpec; // drives the diff row renderer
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
  readonly resurfaced: boolean; // hedged chips come back once, never as a queue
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
  | { readonly accept: true; readonly retyped?: Readonly<Record<string, unknown>> } // retyped fields become `user`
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

// ═══════════════════════════════════════════════════════════════════════════
// §4 packages/domain — privileged boundary and lockdown vocabulary
//    Privileged state is NOT an item kind, so no ChangeSet can reach it.
// ═══════════════════════════════════════════════════════════════════════════

export interface BlockRule { readonly kind: 'domain' | 'pack' | 'executable'; readonly value: string }
export interface ScheduleSpec { readonly preset: PresetId; readonly days: readonly number[]; readonly from: string; readonly to: string }
export interface GauntletRules { readonly cooldownSec: number; readonly roastSec: number; readonly holdSec: number; readonly confession: string; readonly intensity: 1 | 2 | 3 }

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
export interface GauntletView { readonly attempt: GauntletAttemptId; readonly track: 'standard' | 'break_glass'; readonly escalation: number; readonly stage: GauntletStage }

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
      readonly role: 'enforcer'; // desktop shell → named pipe → guard
      status(): Promise<LockdownStatus>;
      apply(edits: NonEmpty<LockEdit>): Promise<LockdownStatus>; // loosening comes back as `gauntlet`
      advance(attempt: GauntletAttemptId, input: GauntletInput): Promise<LockdownStatus>;
    }
  | {
      readonly role: 'remote'; // read-only replica + relay of tightening edits
      status(): Promise<LockdownStatus | 'pc_offline'>;
      tighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>;
    };

export interface TriggerSpec { readonly id: TriggerId; readonly when: string; readonly say: string }
export interface OutboundMessage { readonly connector: ConnectorId; readonly replyTo: CardId | null; readonly text: string }
export type PrivilegedIntent =
  | { readonly do: 'trigger.put'; readonly trigger: TriggerSpec }
  | { readonly do: 'trigger.remove'; readonly id: TriggerId }
  | { readonly do: 'outbox.send'; readonly message: OutboundMessage }
  | { readonly do: 'policy.put'; readonly key: 'nudge' | 'vip_senders' | 'quiet_hours'; readonly value: unknown }
  | { readonly do: 'connector.put'; readonly connector: ConnectorId; readonly config: unknown };
/** What a model may DRAFT for a UI confirm card. It cannot even spell a loosening edit. */
export type LiberDraftable =
  | Exclude<PrivilegedIntent, { do: 'connector.put' }>
  | { readonly do: 'lock.tighten'; readonly edits: NonEmpty<TighteningEdit> }; // accept → LockdownBridge
export type Confirmable = PrivilegedIntent | LiberDraftable;

// ═══════════════════════════════════════════════════════════════════════════
// §5 packages/domain — conversation, generative UI registry
// ═══════════════════════════════════════════════════════════════════════════

export type StreamRef =
  | { readonly stream: 'companion' }
  | { readonly stream: 'space'; readonly spaceId: SpaceId }
  | { readonly stream: 'thread'; readonly threadId: ThreadId; readonly spaceId: SpaceId | null };

export const METRICS = ['sleep_hours', 'mood', 'coding_minutes', 'distraction_minutes', 'habit_hit_rate', 'tasks_done'] as const;
export type MetricName = (typeof METRICS)[number];
export interface MetricSeries { readonly metric: MetricName; readonly points: readonly { day: IsoDate; value: number | null }[]; readonly missingDays: number }

export interface BlockSpec {
  /** bound: facts come from items. measured: numbers come from server SQL. authored: inline model text, stored in (and forgotten with) the ledger row. */
  readonly data: 'bound' | 'measured' | 'authored';
  readonly params: Fields;
  readonly select?: (params: never, read: ItemReader) => readonly AnyItem[];
}
const bound = <const F extends Fields>(params: F, select: (p: Infer<F>, r: ItemReader) => readonly AnyItem[]) => ({ data: 'bound' as const, params, select });
const measured = <const F extends Fields>(params: F) => ({ data: 'measured' as const, params });
const authored = <const F extends Fields>(params: F) => ({ data: 'authored' as const, params });

export const CORE_BLOCKS = {
  day_timeline: bound({ on: f.date }, () => todo()),
  priority_stack: bound({ on: f.date }, () => todo()),
  task_board: bound({ spaceId: f.ref('space') }, () => todo()),
  task_list: bound({ ids: f.doc(schema<readonly ItemId<'task'>[]>('task_ids')) }, () => todo()),
  roadmap: bound({ root: f.ref('task') }, () => todo()),
  decision: bound({ id: f.ref('decision') }, () => todo()),
  people_notes: bound({ spaceId: f.ref('space') }, () => todo()),
  habit_rhythm: bound({ habit: f.ref('habit'), days: f.number }, () => todo()),
  skill_graph: bound({ track: f.ref('skill_track') }, () => todo()),
  socratic_drill: bound({ track: f.ref('skill_track'), subskill: f.doc(schema<SubskillId>('subskill')), drill: f.doc(schema<DrillId>('drill')), question: f.text }, () => todo()),
  micro_task: bound({ id: f.ref('task') }, () => todo()),
  mirror_feed: bound({ spaceId: f.opt(f.ref('space')) }, () => todo()),
  metric_chart: measured({ metric: f.oneOf(...METRICS), days: f.number }),
  weekly_review: measured({ weekOf: f.date }),
  diagnostic: authored({ track: f.ref('skill_track'), questions: f.doc(schema<NonEmpty<string>>('questions')) }),
  comparison: authored({ title: f.text, options: f.doc(schema<readonly { name: string; points: readonly string[] }[]>('options')) }),
  concept_diagram: authored({ nodes: f.doc(schema<readonly { id: string; label: string }[]>('nodes')), links: f.doc(schema<readonly [string, string][]>('links')) }),
  first_step: authored({ goal: f.text, step: f.text, minutes: f.number }),
  mirror_ref: authored({ card: f.doc(schema<CardId>('card')) }), // id only; prose hydrates in the UI, never via the model
  draft_reply: authored({ card: f.doc(schema<CardId>('card')), text: f.text }), // user moves it to the composer; nothing sends it
} satisfies Record<string, BlockSpec>;

export type CoreBlockName = keyof typeof CORE_BLOCKS;
export type ParamsOf<N extends CoreBlockName> = Infer<(typeof CORE_BLOCKS)[N]['params']>;
export type CoreBlock = { [N in CoreBlockName]: { readonly type: N; readonly params: ParamsOf<N> } }[CoreBlockName];
export type AnyBlock =
  | CoreBlock
  | { readonly type: ModuleKindName; readonly params: Readonly<Record<string, unknown>> }
  | { readonly type: 'unverified'; readonly reason: string; readonly raw: string }; // renders inert
export type Hydrated<N extends CoreBlockName> = { readonly params: ParamsOf<N> } & ((typeof CORE_BLOCKS)[N]['data'] extends 'bound'
  ? { readonly items: readonly AnyItem[]; readonly missing: number } // forgotten/deleted refs show as gaps
  : (typeof CORE_BLOCKS)[N]['data'] extends 'measured'
    ? { readonly series: readonly MetricSeries[] | null }
    : unknown);
export function parseBlock(_raw: unknown, _moduleBlocks: Readonly<Record<string, BlockSpec>>): AnyBlock { return todo(); }

export type EvidenceRef = SourceRef | { readonly kind: 'metric'; readonly metric: MetricName };
export type ReplyPart =
  | { readonly part: 'text'; readonly text: string }
  | { readonly part: 'block'; readonly block: AnyBlock }
  | { readonly part: 'confirm'; readonly intent: LiberDraftable } // only LiberPort.draft mints these
  | { readonly part: 'quoted'; readonly card: CardId; readonly text: ExternalText };
export interface LedgerMessage {
  readonly id: LedgerId;
  readonly principal: Principal;
  readonly label: Label; // an assistant reply from a tainted session is labelled `external`
  readonly at: Instant;
  readonly parts: readonly ReplyPart[];
  readonly evidence: readonly { readonly ref: EvidenceRef; readonly verified: boolean }[];
  readonly interrupted: boolean;
}

// ═══════════════════════════════════════════════════════════════════════════
// §6 packages/domain — pure policy: learn, epochs, urgency, nudges, presence
// ═══════════════════════════════════════════════════════════════════════════

export interface Subskill { readonly id: SubskillId; readonly name: string }
/** `encompass` = fraction of `from` that is genuinely exercised when solving `to`. */
export interface PrereqEdge { readonly from: SubskillId; readonly to: SubskillId; readonly encompass: number }
export type SkillGraph = Brand<{ readonly subskills: readonly Subskill[]; readonly edges: readonly PrereqEdge[] }, 'AcyclicSkillGraph'>;
export function parseSkillGraph(_raw: unknown): SkillGraph | NonEmpty<string> { return todo(); } // ≥4 nodes, acyclic, 0≤encompass≤1

export type Level = 0 | 1 | 2 | 3 | 4 | 5;
export interface Memory { readonly stability: number; readonly difficulty: number; readonly lastReview: Instant }
export interface SubskillMastery { readonly level: Level; readonly memory: Memory | null; readonly retrievability: number | null }
export type Mastery = ReadonlyMap<SubskillId, SubskillMastery>;

/** Mastery is NEVER stored. Undo or forget an attempt and the next call is already correct. */
export function deriveMastery(_graph: SkillGraph, _attempts: readonly Item<'attempt'>[], _now: Instant): Mastery {
  // TODO: fold attempts ordered by (at, id) — total order makes every device agree:
  //   s = a.subskill
  //   explicit: memory[s] = fsrsReview(memory[s], a.grade, a.at); level[s] = promote(level[s], a)
  //     promote: diagnostic pass unaided ≤3 (placement) | hinted pass ≥2 | unaided pass ≥3
  //              applied unaided ≥4 | edgeCase unaided after ≥7d gap = 5
  //              after_reveal pass ≤1 | 'again' from ≥3 steps down one
  //   FIRe, only if a passed unaided:
  //     for [p, credit] of encompassCredit(graph, s):
  //       if credit < 0.05 or memory[p] is null: continue      // no knowledge by implication
  //       full = fsrsReview(memory[p], 'good', a.at)
  //       memory[p] = lerp(memory[p], full, credit)            // stability AND lastReview move by `credit`
  //       level[p] unchanged                                   // implicit credit retains, never promotes
  //   failures do not propagate in v1
  return todo();
}
/** Best-path product of `encompass` to every ancestor. Max, not sum: a diamond cannot pay twice. */
export function encompassCredit(_graph: SkillGraph, _from: SubskillId): ReadonlyMap<SubskillId, number> { return todo(); }
export function frontier(_graph: SkillGraph, _mastery: Mastery): readonly SubskillId[] { return todo(); } // prereqs ≥3, self <3

export interface DrillPlan { readonly track: ItemId<'skill_track'>; readonly target: SubskillId; readonly refreshes: readonly SubskillId[]; readonly why: 'frontier' | 'fading' }
/** One question: maximise frontier progress + Σ encompassCredit × forgetting-risk over ancestors. Only slotted tracks. */
export function nextDrill(_read: ItemReader, _now: Instant): DrillPlan | null { return todo(); }

export type DrillState =
  | { readonly phase: 'asking'; readonly attempts: 0 | 1 }
  | { readonly phase: 'struggling'; readonly attempts: number } // ≥2 genuine attempts
  | { readonly phase: 'passed' }
  | { readonly phase: 'revealed' };
export type SocraticMove = 'ask' | 'narrow' | 'reveal' | 'close';
/** A reveal is itself recorded as an attempt (help: 'after_reveal'), so there is no separate drill row. */
export function drillState(_attemptsForDrill: readonly Item<'attempt'>[]): DrillState { return todo(); }
export function allowedMoves(s: DrillState): readonly SocraticMove[] {
  switch (s.phase) {
    case 'asking': return ['ask', 'narrow']; // 'reveal' is not on the menu yet
    case 'struggling': return ['narrow', 'reveal'];
    case 'passed':
    case 'revealed': return ['close'];
  }
}
export type RevealPermit = Brand<{ readonly drill: DrillId }, 'RevealPermit'>;
export function permitReveal(_drill: DrillId, _state: Extract<DrillState, { phase: 'struggling' }>): RevealPermit { return todo(); }
export function assessmentGate(_g: SkillGraph, _m: Mastery, _a: readonly Item<'attempt'>[]): { ready: true } | { ready: false; missing: NonEmpty<string> } {
  return todo(); // every subskill ≥3, one integrative_final pass, ≥1 real_world_rep
}
/** Returns the CAS op on the singleton, or 'full'. Two racing devices conflict instead of exceeding the cap. */
export function claimSlot(_slots: Item<'learn_slots'>, _track: ItemId<'skill_track'>): AnyOp | 'full' { return todo(); }

export interface EpochStats { readonly tokens: number; readonly deltaTokens: number; readonly idleMs: number; readonly cacheTtlMs: number }
export function shouldCut(s: EpochStats): 'warm' | 'cold' | null {
  if (s.tokens > 120_000 || s.deltaTokens > 2_000) return 'warm';
  return s.idleMs > s.cacheTtlMs && s.tokens > 30_000 ? 'cold' : null;
}

export type Predicate =
  | { readonly is: 'mentions_me' }
  | { readonly is: 'sender_in'; readonly list: 'vip' | 'client' }
  | { readonly is: 'tag_any'; readonly tags: readonly string[] }
  | { readonly is: 'keyword_any'; readonly words: readonly string[] }
  | { readonly is: 'deadline_within'; readonly hours: number }
  | { readonly is: 'awaiting_me' }
  | { readonly all: NonEmpty<Predicate> }
  | { readonly any: NonEmpty<Predicate> };
/** Urgency rules are data. A connector has no place to put an LLM call. */
export interface UrgencyRule { readonly name: string; readonly when: Predicate; readonly urgency: 'now' | 'soon' | 'fyi' }
export interface ExternalFacts { readonly mentionsMe: boolean; readonly senderLists: readonly ('vip' | 'client')[]; readonly tags: readonly string[]; readonly text: ExternalText; readonly deadline: Instant | null; readonly awaitingMe: boolean }
export function scoreUrgency(_rules: readonly UrgencyRule[], _facts: ExternalFacts, _now: Instant): { urgency: UrgencyRule['urgency']; rule: string | null } { return todo(); }

export type AgentName = 'claude_code' | 'antigravity' | 'codex' | 'chatgpt_window';
export type AgentPhase = 'working' | 'needs_input' | 'completed';
/** No titles, URLs, or prompts: nothing here can leak what was on screen. */
export type ProactiveSignal =
  | { readonly signal: 'agent'; readonly agent: AgentName; readonly phase: AgentPhase; readonly run: string }
  | { readonly signal: 'drift'; readonly category: 'social' | 'gaming' | 'adult'; readonly minutes: number }
  | { readonly signal: 'first_unlock'; readonly day: IsoDate }
  | { readonly signal: 'late_night'; readonly day: IsoDate }
  | { readonly signal: 'urgent_card'; readonly card: CardId };
export interface GateContext { readonly activity: 'deep_work' | 'light' | 'idle' | 'asleep'; readonly lastNudge: Instant | null; readonly ignoredStreak: number }
export function nudgeGate(_s: ProactiveSignal, _c: GateContext, _now: Instant):
  { deliver: true; occurrence: OccurrenceKey } | { deliver: false; why: 'deep_work' | 'cooldown' | 'backoff' | 'below_threshold' } { return todo(); }

export type ActivityCategory = 'coding' | 'work' | 'social' | 'gaming' | 'adult' | 'idle' | 'other';
export interface DayAggregate { readonly device: DeviceId; readonly day: IsoDate; readonly seconds: Readonly<Record<ActivityCategory, number>> } // upsert REPLACES

export type Presence = 'resting' | 'listening' | 'thinking' | 'watching' | 'needs_you' | 'careful' | 'locked' | 'offline';
export function derivePresence(_i: { link: SyncStatus['link']; turn: 'idle' | 'listening' | 'running'; agent: AgentPhase | null; taint: Taint; lock: LockdownStatus['lock']['state'] }): Presence { return todo(); }

export type SpotlightAction =
  | { readonly do: 'ramble' }
  | { readonly do: 'lock'; readonly preset: PresetId; readonly minutes: 45 | 120 | 'bedtime' }
  | { readonly do: 'micro_task'; readonly id: ItemId<'task'> }
  | { readonly do: 'drill'; readonly plan: DrillPlan }
  | { readonly do: 'slash'; readonly command: ModuleKindName };

export const ROOMS = {
  today: { path: '/today', rail: true },
  space: { path: '/spaces/$spaceId', rail: true },
  thread: { path: '/spaces/$spaceId/threads/$threadId', rail: false },
  life: { path: '/life', rail: false }, // the Life space's canvas
  review: { path: '/life/review', rail: false },
  learn: { path: '/learn', rail: true },
  track: { path: '/learn/$trackId', rail: false },
  inbox: { path: '/inbox', rail: true },
  lockdown: { path: '/lockdown', rail: true },
  gauntlet: { path: '/lockdown/gauntlet', rail: false },
  settings: { path: '/settings/$section', rail: false },
  module_page: { path: '/m/$moduleId/$page', rail: false },
  spotlight: { path: '/spotlight', rail: false },
  denied: { path: '/denied', rail: false },
} as const;
export type RoomId = keyof typeof ROOMS;

// ═══════════════════════════════════════════════════════════════════════════
// §6b packages/domain — what crosses between server and client (in domain terms;
//     WebSocket frames stay private to client/transport and server/ws)
// ═══════════════════════════════════════════════════════════════════════════

export interface UserInput { readonly text: string; readonly via: 'typed' | 'voice' | 'spotlight'; readonly clientMessageId: CommandId }

export type BackendId = 'pc_agy_acp' | 'vps_cloud';
export type TurnEvent =
  | { readonly ev: 'backend'; readonly id: BackendId }
  | { readonly ev: 'text'; readonly delta: string }
  | { readonly ev: 'part'; readonly part: ReplyPart }
  | { readonly ev: 'outcome'; readonly outcome: Outcome }
  | { readonly ev: 'done'; readonly message: LedgerMessage }
  | { readonly ev: 'interrupted'; readonly why: 'cancelled' | 'backend_lost' | 'containment' | 'forgotten' };
export interface CalendarSpan { readonly start: Instant; readonly end: Instant }
export interface CardMeta { readonly id: CardId; readonly source: ConnectorId; readonly spaceId: SpaceId | null; readonly urgency: UrgencyRule['urgency']; readonly rule: string | null; readonly event: CalendarSpan | null }
export interface CardView extends CardMeta { readonly sender: ExternalText; readonly subject: ExternalText; readonly summary: ExternalText; readonly ref: string }

export type SyncEntity =
  | { readonly e: 'item'; readonly v: AnyItem }
  | { readonly e: 'card'; readonly v: CardMeta }
  | { readonly e: 'proposal'; readonly v: Proposal }
  | { readonly e: 'receipt'; readonly v: Receipt };
export type Persistable = Extract<SyncEntity, { e: 'item' | 'card' }>;
export interface Delta {
  readonly to: StateVersion;
  readonly upserts: readonly SyncEntity[]; // joined from CURRENT rows: the feed holds no content to replay
  readonly purged: readonly { readonly e: SyncEntity['e'] | 'ledger'; readonly id: string }[];
  readonly reset: boolean;
}
export interface SyncStatus { readonly link: 'live' | 'catching_up' | 'offline'; readonly unsent: number; readonly at: StateVersion }

// ═══════════════════════════════════════════════════════════════════════════
// §7 packages/module-sdk — the hackable boundary (compiled in, never fetched)
// ═══════════════════════════════════════════════════════════════════════════

export interface ModuleContract {
  readonly id: string;
  readonly version: string;
  readonly kinds?: Readonly<Record<string, KindDef>>; // stored as "<id>/<name>"
  /** Unified visual surface: bound/measured blocks render BOTH in chat AND pinned live on Spaces via BlockFrame. */
  readonly blocks?: Readonly<Record<string, BlockSpec>>;
  readonly pages?: Readonly<Record<string, { readonly title: string; readonly rail: boolean }>>;
  readonly commands?: Readonly<Record<string, { readonly title: string }>>;
  readonly effects?: Readonly<Record<string, { readonly title: string }>>;
  readonly triggers?: Readonly<Record<string, TriggerSpec>>; // templates; inert until confirmed in UI
  readonly connectors?: readonly string[];
}
export function defineModule<const M extends ModuleContract>(contract: M): M { return contract; }

export interface ModuleBlockProps { readonly space: SpaceId | null; readonly params: Readonly<Record<string, unknown>>; readonly live: boolean; readonly read: ItemReader; submit(...ops: NonEmpty<AnyOp>): void }
interface WebSurfaces {
  blocks: Component<ModuleBlockProps>;
  pages: Component<{ readonly read: ItemReader }>;
  commands: (input: string, read: ItemReader) => NonEmpty<AnyOp> | null; // submitted as the user's gesture
  effects: { readonly fragmentShader: string; readonly uniforms: readonly string[] };
}
/** Declared but unimplemented = build error. There is no second list to update. */
export type WebImpl<M extends ModuleContract> = {
  readonly [S in keyof M & keyof WebSurfaces]: { readonly [N in keyof M[S]]: WebSurfaces[S] };
};
export type ServerImpl<M extends ModuleContract> = M extends { readonly connectors: readonly (infer N extends string)[] }
  ? { readonly connectors: { readonly [K in N]: ConnectorDef } }
  : Record<string, never>;

export interface ExternalDelta {
  readonly externalId: string;
  readonly revision: string;
  readonly routeKey: string; // repo, channel, label → mapped to a Space by user config
  readonly sender: ExternalText;
  readonly subject: ExternalText;
  readonly raw: ExternalText; // → mirror_raw (TTL); the Main model can never read it
  readonly facts: ExternalFacts;
  readonly event: CalendarSpan | null; // calendar rows
  readonly deleted: boolean;
}
export interface ConnectorContext { readonly config: unknown; secret(name: string): Promise<string>; readonly signal: AbortSignal }
declare const confirmedTag: unique symbol;
/** Minted only by the engine after a UI confirmation. A connector cannot send anything else. */
export type ConfirmedOutbound = OutboundMessage & { readonly [confirmedTag]: true };
export interface ConnectorDef {
  readonly id: ConnectorId;
  sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }>;
  webhook?(ctx: ConnectorContext, request: { headers: Readonly<Record<string, string>>; body: Uint8Array }): Promise<readonly ExternalDelta[]>;
  readonly urgencyRules: readonly UrgencyRule[];
  spaceMapping(config: unknown): ReadonlyMap<string, SpaceId>;
  send?(ctx: ConnectorContext, message: ConfirmedOutbound): Promise<void>;
}

// ═══════════════════════════════════════════════════════════════════════════
// §8 packages/engine — the ONLY writer of Postgres. Four ports = four principals.
// ═══════════════════════════════════════════════════════════════════════════

declare const authTag: unique symbol;
export type DeviceAuth = { readonly device: DeviceId; readonly [authTag]: true }; // minted by auth middleware
declare const ticketTag: unique symbol;
/** Liber cannot act without one. Only `say` (a user message) or a gated signal mints it. */
export type TurnTicket = { readonly turn: TurnId; readonly session: SessionId; readonly cause: 'user' | ProactiveSignal; readonly [ticketTag]: true };

declare const modelTextTag: unique symbol;
/** Text cleared for a model. Only engine renderers mint it, after recording the read. */
export type ModelText = string & { readonly [modelTextTag]: true };

export interface UserPort {
  say(stream: StreamRef, input: UserInput): Promise<TurnTicket>; // commits message + FTS BEFORE inference
  submit(set: ChangeSet): Promise<Outcome>;
  /** Per-item or whole-command CAS undo. `undoCommandId` makes retries idempotent. */
  undo(targetCommandId: CommandId, undoCommandId: CommandId, onlyItemId?: ItemId): Promise<Outcome>;
  decide(proposal: ProposalId, decision: Decision): Promise<Outcome>;
  forget(target: ForgetTarget): Promise<ForgetReport>;
  resolveReview(item: ItemId, choice: 'keep' | 'delete'): Promise<void>; // 'delete' is a purge, not an archive
  pullCard(stream: StreamRef, card: CardId): Promise<void>; // appends an `external` ledger row → session tainted
  capture(stream: StreamRef, material: { readonly text: string; readonly url: string | null }): Promise<TurnTicket>; // dropped article: `external` row, so extracted subskills arrive as proposals
  cleanReset(stream: StreamRef): Promise<SessionId>; // new session from items only; no tail, no handoff
  confirm(intent: PrivilegedIntent): Promise<{ readonly applied: true } | Rejection>;
  relayTighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>; // server side of the remote bridge
  history(stream: StreamRef, before: LedgerId | null): Promise<readonly LedgerMessage[]>;
  changes(since: StateVersion): Promise<Delta>;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
}

export type VfsPath = `/spaces${string}` | `/diary${string}` | `/mirrors${string}` | `/learn${string}`;
/** Read-only. Every method records its ledger reads and raises taint in the same transaction that returns the text. */
export interface Vfs {
  ls(path: VfsPath): Promise<ModelText>;
  cat(path: VfsPath, range?: { from: number; to: number }): Promise<ModelText>;
  rg(pattern: string, path: VfsPath): Promise<ModelText>;
  sql(query: string): Promise<ModelText>; // role `liber_ro`: grants on allowlisted views only; views NULL external fields; statement_timeout
}
export interface EpochPrefix {
  readonly session: SessionId;
  readonly at: StateVersion;
  readonly brief: ModelText; // compiled on demand; includes the 5-line Life Pulse
  readonly history: readonly ModelText[]; // append-only: handoff, tail, turns, V→V' deltas
}
export interface LiberWrite {
  readonly toolCallId: string;
  readonly stance: Stance;
  readonly cites: readonly SourceRef[];
  readonly ops: NonEmpty<AnyOp>;
}
export interface LiberPort {
  readonly turn: TurnId;
  prefix(): Promise<EpochPrefix>;
  readonly vfs: Vfs;
  item<K extends KindName>(id: ItemId<K>): Promise<Item<K>>;
  submit(write: LiberWrite): Promise<Outcome>; // commit or proposal is decided inside the transaction
  draft(intent: LiberDraftable, cites: readonly SourceRef[]): Promise<ReplyPart | Rejection>; // tainted → rejected
  finish(reply: { readonly parts: readonly ReplyPart[]; readonly cites: readonly EvidenceRef[]; readonly interrupted: boolean }): Promise<LedgerMessage | Rejection>;
}
export interface ConnectorPort {
  cursor(): Promise<string | null>;
  /** Upserts raw + card, scores urgency by rule, skips suppressed ids. Returns cards still lacking a summary. */
  ingest(deltas: readonly ExternalDelta[], nextCursor: string): Promise<ReadonlyMap<string, CardId>>;
  /** Written by the quarantined, tool-less summarizer after ingest commits. No txn spans the model call. */
  attachSummary(card: CardId, summary: ExternalText): Promise<void>;
}
export interface DevicePort {
  report(signal: ProactiveSignal, context: GateContext): Promise<TurnTicket | null>; // gate + trigger_fire dedupe
  aggregate(day: DayAggregate): Promise<void>;
  replicateLockdown(status: LockdownStatus): Promise<void>; // replica only; the guard stays the owner
}
export interface Engine {
  user(auth: DeviceAuth): UserPort;
  liber(ticket: TurnTicket): LiberPort;
  connector(def: ConnectorDef): ConnectorPort;
  device(auth: DeviceAuth): DevicePort;
}
export function createEngine(_db: { readonly url: string }, _modules: readonly ModuleContract[]): Engine { return todo(); }

// ── engine internals: not exported from the package ────────────────────────

declare const rootsTag: unique symbol;
/** Source ids already flattened to roots. Only `resolveRoots` mints it; only it can be written to `derives`. */
type RootSources = { readonly ledger: readonly LedgerId[]; readonly cards: readonly CardId[]; readonly [rootsTag]: true };
interface Tx { readonly clockHeld: true }
type Writer =
  | { readonly by: 'user' }
  | { readonly by: 'liber'; readonly ticket: TurnTicket; readonly stance: Stance; readonly cites: readonly SourceRef[] };

function mutate<T>(_run: (tx: Tx) => Promise<T>): Promise<T> {
  // TODO: BEGIN; SELECT version FROM state_clock FOR UPDATE   -- FIRST statement of EVERY write txn
  //       run(tx); append contentless change_feed(version, entity, id, op); COMMIT; NOTIFY
  //       One writer at a time: version order == commit order, and no lock-order deadlocks.
  return todo();
}
function resolveRoots(_tx: Tx, _cites: readonly SourceRef[], _writtenText: string): Promise<RootSources> {
  // TODO: closure = cited rows ∪ turn's user message ∪ rows with significant n-gram overlap
  //   item cite → its derives edges; ledger cite → the row AND its own edges (edges are transitively closed)
  return todo();
}
function recordRead(_tx: Tx, _session: SessionId, _rows: readonly { id: LedgerId; label: Label }[]): Promise<Taint> {
  // TODO: insert session_reads; sessions.taint = joinTaint(sessions.taint, any label = external)
  //       taint is monotone: it survives even when the row that caused it is later forgotten
  return todo();
}
function commit(_tx: Tx, _set: ChangeSet, _writer: Writer): Promise<Outcome> {
  // TODO
  // 1 replay: commandId in command_log or proposals → return that stored Outcome
  // 2 roots = resolveRoots(...)                       (liber only; FK fails → rejected source_forgotten)
  // 3 taint = writer.by == 'liber' ? sessions.taint, re-read HERE (a VFS call in this turn may have raised it)
  //   effectiveStance = writer.by == 'liber' ? downgradeByHedgeLexicon(stance, turnUserText) : 'clear'
  //   disposition = writer.by == 'liber' ? WRITE_POLICY[effectiveStance][taint] : commit
  //   diary → return diary_only
  // 4 per op, row FOR UPDATE: each patched field must hold base.preimage OR already the target value
  //   (disjoint offline edits merge; real collisions → Proposal reason 'conflict', never last-write-wins)
  // 5 validate merged post-state: field schemas + kind invariant; append-only kinds reject patch
  // 6 propose → insert proposals + derives(child=proposal); second 'remember' in a turn → diary_only
  //   commit  → items, command_log(before, after), derives(child=item, roots), field labels
  return todo();
}
function decideProposal(_tx: Tx, _id: ProposalId, _d: Decision): Promise<Outcome> {
  // TODO: not pending → stored outcome (double-tap safe)
  //   label(field) = retyped ? user : endorsable(spec) ? user : tainted ? external : assistant
  //   then commit() with by:'user' and the proposal's roots copied onto the items (provenance never drops)
  return todo();
}
function compileBrief(_read: ItemReader, _aggregates: readonly DayAggregate[], _session: SessionId): Promise<ModelText> {
  // TODO: deterministic (same state_version → same bytes); no brief table
  //   Life Pulse, 5 lines: sleep/energy trend · distraction + lockdown streak · #1 priority per Space
  //   then this stream's items. external-labelled fields render as "[withheld: pull to view]"
  return todo();
}
function changesSince(_since: StateVersion): Promise<Delta> {
  // TODO: feed rows > since, collapsed per entity; upserts JOINed from current rows at one snapshot;
  //   missing row → purged; cursor older than the retained feed → { reset: true, full snapshot }
  return todo();
}
function finishTurn(_tx: Tx, _ticket: TurnTicket, _reply: Parameters<LiberPort['finish']>[0]): Promise<LedgerMessage | Rejection> {
  // TODO: replay on turn → stored message; session cut or user row gone → rejected(session_cut)
  //   label = sessions.taint == tainted ? external : assistant   (a paraphrase cannot launder taint)
  //   resolve each EvidenceRef mechanically → verified flag; insert row + derives(child=ledger, roots)
  return todo();
}
function forgetTx(_tx: Tx, _target: ForgetTarget): Promise<ForgetReport> {
  // TODO (runs inside mutate(), READ COMMITTED)
  // 0 tombstone exists → { alreadyGone: true }
  // card target: opaque_key = HMAC(source, external_id) → mirror_suppressions; delete raw + card;
  //              then continue below with every ledger row derived from the card
  // 1 SELECT .. FROM ledger_active WHERE id = $1 FOR UPDATE
  //   closure = {$1} ∪ ledger rows that are derives-children of $1 (assistant echoes, pulled quotes)
  //   lock closure ORDER BY id FOR UPDATE.  User rows are never children, so one statement of yours
  //   never silently erases another. Closure is complete in one hop because edges are transitive.
  // 2 delete disposable children: epoch snapshots/handoffs, proposals, drafts, roast_kit items
  // 3 cut every session in session_reads(closure) and each owning session: sessions.cut_at = now()
  // 4 authoritative items with an edge: scrub command_log before/after (receipt → 'scrubbed'),
  //   drop edges, needs_review = true. Item survives: a co-mentioned deadline is never lost silently
  // 5 delete session_reads, derives, ledger_active rows; insert contentless ledger_tombstone per row
  // 6 change_feed 'purge' entries. FKs are ON DELETE RESTRICT: a writer that bypassed mutate() still fails
  // after COMMIT (idempotent, re-driven from cut_at on reconnect): abort cut turns, tell the PC host to
  //   Destroy() its agent sessions, push purge delta to devices
  return todo();
}

// ═══════════════════════════════════════════════════════════════════════════
// §9 packages/liber — orchestrator. Depends on engine PORT TYPES only.
// ═══════════════════════════════════════════════════════════════════════════

export const LIBER_TOOLS = ['cat', 'draft', 'learn_reveal', 'ls', 'record', 'rg', 'show', 'sql'] as const; // frozen, sorted
export type ToolName = (typeof LIBER_TOOLS)[number];
export interface ToolHost { call(name: ToolName, args: unknown, toolCallId: string): Promise<ModelText> }
export type ToolTable = { readonly [N in ToolName]: (port: LiberPort, args: unknown, toolCallId: string) => Promise<ModelText> };

declare const systemTag: unique symbol;
export type SystemPrompt = string & { readonly [systemTag]: true }; // constitution + playbooks + sorted tools. Static.
export function buildSystemPrompt(): SystemPrompt { return todo(); } // takes NO arguments on purpose
export interface ModelRequest { readonly system: SystemPrompt; readonly prefix: EpochPrefix; readonly gear: 'fast' | 'deep'; readonly session: SessionId }
export type ModelEvent =
  | { readonly ev: 'text'; readonly delta: string }
  | { readonly ev: 'foreign_tool'; readonly name: string }
  | { readonly ev: 'end' };
export interface ModelBackend {
  readonly id: BackendId;
  readonly trainingFree: true; // a backend that trains on inputs cannot be registered
  available(): Promise<boolean>;
  run(request: ModelRequest, tools: ToolHost, signal: AbortSignal): AsyncIterable<ModelEvent>;
}
export interface Liber { respond(ticket: TurnTicket, signal: AbortSignal): AsyncIterable<TurnEvent> }
export function createLiber(_deps: { open(ticket: TurnTicket): LiberPort; backends: NonEmpty<ModelBackend> }): Liber {
  // respond TODO:
  //   port = open(ticket)                         // user message is already durable
  //   gear = ticket.cause is proactive | planning | strategy | spiralling → deep (2–3 VFS reads first)
  //   tools = bind TOOL_TABLE to port; token scoped to (turn), dead after finish
  //   effects = 0
  //   for backend in available(backends):
  //     for ev in backend.run(...):
  //       tool calls → port.*; every Outcome is forwarded; committed/proposed → effects++
  //       taint gating is NOT here: the engine reads it at commit
  //       foreign_tool → abort, quarantine backend until Preflight passes, interrupted('containment')
  //     on backend loss: effects == 0 → try next backend; else interrupted (never replay effects)
  //   finally: port.finish(parts, interrupted); rejected(session_cut) → discard stream, interrupted('forgotten')
  //   no repair loop: unresolved evidence refs are persisted verified:false and rendered as such
  return todo();
}

// ═══════════════════════════════════════════════════════════════════════════
// §10 packages/client — sync store. Transport, IndexedDB, Web Locks and
//     BroadcastChannel are internal; React sees items and Outcomes.
// ═══════════════════════════════════════════════════════════════════════════

export interface Submission {
  readonly commandId: CommandId;
  readonly settled: Promise<Outcome>; // receipts render only after this resolves `committed`
}
export interface ChatChannel {
  messages(): readonly LedgerMessage[]; // RAM only
  loadOlder(): Promise<void>; // scrolls across epochs seamlessly
  send(input: Omit<UserInput, 'clientMessageId'>): AsyncIterable<TurnEvent>;
  pull(card: CardId): Promise<void>;
  capture(material: { readonly text: string; readonly url: string | null }): AsyncIterable<TurnEvent>;
  cleanReset(): Promise<void>;
  taint(): Taint;
}
export interface LibertyStore extends ItemReader { // reads are the optimistic view
  subscribe(listener: () => void): () => void;
  proposals(): readonly Proposal[];
  receipts(): readonly Receipt[];
  cards(spaceId?: SpaceId): readonly CardView[];
  status(): SyncStatus;
  submit(...ops: NonEmpty<AnyOp>): Submission;
  undo(commandId: CommandId, only?: ItemId): Submission;
  decide(proposal: ProposalId, decision: Decision): Submission;
  forget(target: ForgetTarget): Promise<ForgetReport>; // hides locally at once; queued if offline
  resolveReview(item: ItemId, choice: 'keep' | 'delete'): Promise<void>;
  confirm(intent: PrivilegedIntent): Promise<{ readonly applied: true } | Rejection>;
  chat(stream: StreamRef): ChatChannel;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
  readonly lockdown: LockdownBridge;
}
export function createStore(_options: { origin: string; shellBridge: boolean }): LibertyStore { return todo(); }
export function useLiberty(): LibertyStore { return todo(); }
export function useItem<K extends KindName>(_id: ItemId<K>): Item<K> | undefined { return todo(); }
export function useItems<K extends KindName>(_kind: K, _spaceId?: SpaceId): readonly Item<K>[] { return todo(); }

// ── client internals ───────────────────────────────────────────────────────

type Pending =
  | { readonly send: 'change'; readonly set: ChangeSet }
  | { readonly send: 'say'; readonly stream: StreamRef; readonly input: UserInput }
  | { readonly send: 'forget'; readonly target: ForgetTarget };
interface Replica { readonly confirmed: ReadonlyMap<ItemId, AnyItem>; readonly pending: readonly Pending[]; readonly at: StateVersion }
/** Offline-readable IndexedDB store. The signature admits ONLY items and safe card metadata (raw chat/diary stay strictly RAM-only). */
export interface LocalVault {
  write(entities: readonly Persistable[], at: StateVersion): Promise<void>;
  purge(ids: readonly string[], at: StateVersion): Promise<void>; // removes forgotten/deleted items on sync
}
function applyDelta(_r: Replica, _d: Delta): Replica {
  // TODO: the ONLY mutator of `confirmed`. The view is overlay(confirmed, pending), recomputed, never patched.
  //   d.to <= r.at → ignore (duplicate/reordered frames are no-ops); reset → replace confirmed
  //   apply upserts, then purged: drop entity, drop pending ops that touch or cite it (no resurrection),
  //   drop RAM chat rows, then vault.purge(purgedIds, d.to)
  return todo();
}
function flushPending(_r: Replica): Promise<void> {
  // TODO: only the Web-Locks leader tab; FIFO; server is idempotent on commandId so resend freely
  //   remove an entry only after a delta with to >= outcome.at is applied (no flicker)
  //   stale base: server merges disjoint fields, else returns a 'conflict' proposal → same ProposalCard path
  return todo();
}

// ═══════════════════════════════════════════════════════════════════════════
// §11 packages/surfaces — coverage contract: a variant without a view fails tsc
// ═══════════════════════════════════════════════════════════════════════════

export type ProposalViews = { readonly [R in ProposalReason]: Component<{ readonly proposal: Proposal }> };
export interface SurfaceCoverage {
  readonly outcomes: { readonly [K in Outcome['kind']]: Component<Extract<Outcome, { kind: K }>> | 'silent' };
  readonly proposals: ProposalViews;
  readonly blocks: { readonly [N in CoreBlockName]: Component<Hydrated<N>> };
  readonly records: { readonly [K in CoreKindName]: Component<{ readonly id: ItemId<K> }> | 'generic' };
  readonly fields: { readonly [T in FieldSpec['t']]: Component<{ readonly change: FieldChange }> };
  readonly gauntlet: { readonly [S in GauntletStage['stage']]: Component<{ readonly view: Extract<GauntletStage, { stage: S }>; send(i: GauntletInput): void }> };
  readonly confirms: { readonly [D in Confirmable['do']]: Component<{ readonly intent: Extract<Confirmable, { do: D }> }> };
  readonly parts: { readonly [P in ReplyPart['part']]: Component<{ readonly part: Extract<ReplyPart, { part: P }> }> };
  readonly spotlight: { readonly [A in SpotlightAction['do']]: Component<{ readonly action: Extract<SpotlightAction, { do: A }> }> };
  readonly presence: { readonly [P in Presence]: Component<unknown> };
  readonly rooms: { readonly [R in RoomId]: Component<unknown> };
}

// ═══════════════════════════════════════════════════════════════════════════
// §12 usage conformance — the call sites in rationale.md, compiled. Each
//     expected-error line is an invariant: if it ever compiles, the build fails.
// ═══════════════════════════════════════════════════════════════════════════

export async function usageToggleTask(store: LibertyStore, id: ItemId<'task'>) {
  const task = store.get(id);
  if (!task) return;
  const { commandId, settled } = store.submit(edit(task, { state: 'done' }));
  const outcome = await settled;
  if (outcome.kind === 'committed') store.undo(commandId);
}
export async function usageLiberMovesDate(port: LiberPort, id: ItemId<'task'>, due: IsoDate, said: LedgerId) {
  const task = await port.item(id);
  const outcome = await port.submit({ toolCallId: 't1', stance: 'reversal', cites: [{ kind: 'ledger', id: said }], ops: [edit(task, { due })] });
  return outcome.kind; // 'committed' when clean, 'proposed' when tainted — same call
}
export async function usageForget(store: LibertyStore, id: LedgerId) {
  const report = await store.forget({ kind: 'ledger', id });
  for (const item of report.needsReview) await store.resolveReview(item, 'keep');
}
export function usageWaitingDrill(store: LibertyStore, now: Instant) {
  return nextDrill(store, now);
}
const releases = defineModule({
  id: 'releases',
  version: '1',
  blocks: { checklist: bound({ spaceId: f.ref('space') }, () => todo()) },
});
declare const Checklist: Component<ModuleBlockProps>;
export const releasesWeb: WebImpl<typeof releases> = { blocks: { checklist: Checklist } };

export function invariantsThatMustNotCompile(
  store: LibertyStore, port: LiberPort, vault: LocalVault, attempt: Item<'attempt'>, prefix: EpochPrefix, proposal: Proposal,
  view: Component<{ proposal: Proposal }>,
) {
  // @ts-expect-error append-only evidence cannot be edited
  edit(attempt, { grade: 'easy' });
  // @ts-expect-error a model has no forget
  port.forget({ kind: 'ledger', id: '' as LedgerId });
  // @ts-expect-error a model cannot draft a loosening edit
  port.draft({ do: 'lock.tighten', edits: [{ edit: 'lock.release' }] }, []);
  // @ts-expect-error a model cannot draft a gauntlet loosening edit
  port.draft({ do: 'lock.tighten', edits: [{ edit: 'gauntlet.loosen', rules: { cooldownSec: 5 } }] }, []);
  // @ts-expect-error the brief can never be placed in `system`
  const request: ModelRequest = { system: prefix.brief, prefix, gear: 'fast', session: prefix.session };
  // @ts-expect-error proposals carry text and are never persisted on device
  vault.write([{ e: 'proposal', v: proposal }], 0 as StateVersion);
  // @ts-expect-error every proposal reason needs a view
  const views: ProposalViews = { tainted: view, hedged: view, remember: view };
  // @ts-expect-error privileged state is not an item kind
  store.list('policy');
  return { request, views };
}
export function usageModuleMissingView(): void {
  // @ts-expect-error a declared block must be implemented
  const broken: WebImpl<typeof releases> = { blocks: {} };
  void broken;
}

// Package-private internals stay unexported; silence unused warnings in this single-file review sketch.
void [mutate, resolveRoots, recordRead, commit, decideProposal, compileBrief, changesSince, finishTurn, forgetTx, applyDelta, flushPending];
type _UnusedInternalTypes = [RootSources, Writer, Replica, Pending];
type _KeepInternalCheck = _UnusedInternalTypes;
export type _SketchMarker = _KeepInternalCheck extends unknown ? true : never;
