/**
 * The engine's four capability ports, as types only. `packages/liber` and `packages/mirror` import
 * this entrypoint and nothing else from the engine: holding a port is the only way to act, and the
 * port you hold decides which principal you are.
 */
import type {
  AnyOp,
  ArtifactKind,
  CardId,
  CardView,
  ChangeSet,
  CommandId,
  ConfirmDisposition,
  ConfirmRef,
  Confirmable,
  DayAggregate,
  Decision,
  DecisionDraft,
  DecisionRecord,
  Delta,
  DeviceId,
  EvidenceRef,
  ExternalText,
  ForgetReport,
  ForgetTarget,
  GateContext,
  Item,
  ItemId,
  KindName,
  Label,
  LedgerId,
  LedgerMessage,
  LiberDraftable,
  LockdownStatus,
  MetricName,
  MetricSeries,
  NewThread,
  NonEmpty,
  Outcome,
  PrivilegedIntent,
  ProactiveSignal,
  ProposalId,
  ProvenanceSource,
  RecallHit,
  Rejection,
  ReplyPart,
  SessionId,
  SkillDraftIntent,
  SourceRef,
  SpaceId,
  SplitRequest,
  Stance,
  StateVersion,
  StreamRef,
  Taint,
  ThreadPatch,
  ThreadSummary,
  TighteningEdit,
  TurnId,
  UserInput,
} from '@liberty/domain';
import type { ConnectorDef, ExternalDelta } from '@liberty/module-sdk';
import type { ArtifactResult, ArtifactSummary, ArtifactView } from './artifacts/types';
import type { SkillsPort } from './skills/types';

export type * from './skills/types';
export type { ArtifactFailure, ArtifactResult, ArtifactSummary, ArtifactView } from './artifacts/types';

declare const authTag: unique symbol;
/** Minted by the auth middleware through `mintDeviceAuth`. */
export type DeviceAuth = { readonly device: DeviceId; readonly [authTag]: true };

declare const ticketTag: unique symbol;
/** Liber cannot act without one. Only `say`, `capture`, or a gated signal mints it. */
export type TurnTicket = {
  readonly turn: TurnId;
  readonly session: SessionId;
  readonly cause: 'user' | ProactiveSignal;
  /** `plan`: Liber may read and talk, and nothing it does changes anything. Set when the turn opens, never by the model. */
  readonly mode: 'chat' | 'plan';
  readonly [ticketTag]: true;
};

declare const modelTextTag: unique symbol;
/** Text cleared for a model. Only engine renderers mint it, after recording the read. */
export type ModelText = string & { readonly [modelTextTag]: true };

/** What the reference data gathered for one turn brings into its session. */
export interface TurnReference {
  /** Some of it holds external material, so the session is tainted before any model sees it. */
  readonly external: boolean;
  /** Messages quoted in it, recorded as session reads like any diary read. */
  readonly reads: readonly LedgerId[];
}

export interface ConfirmOutcome {
  readonly applied: true;
  readonly status?: ConfirmDisposition;
  readonly alreadyResolved?: boolean;
}

export interface SkipConfirmResult {
  readonly skipped: boolean;
  readonly status: ConfirmDisposition;
  readonly alreadyResolved: boolean;
}

export interface ConfirmResolutionOutcome {
  readonly status: ConfirmDisposition;
  readonly alreadyResolved: boolean;
}

export interface UserPort {
  /** Commits the message and its FTS row BEFORE inference, together with what `reference` adds to the session. */
  say(stream: StreamRef, input: UserInput, reference?: TurnReference): Promise<TurnTicket>;
  submit(set: ChangeSet): Promise<Outcome>;
  /** Per-item or whole-command CAS undo. `undoCommandId` makes retries idempotent. */
  undo(targetCommandId: CommandId, undoCommandId: CommandId, onlyItemId?: ItemId): Promise<Outcome>;
  decide(proposal: ProposalId, decision: Decision): Promise<Outcome>;
  forget(target: ForgetTarget): Promise<ForgetReport>;
  /** 'delete' is a purge, not an archive. */
  resolveReview(item: ItemId, choice: 'keep' | 'delete'): Promise<void>;
  /** Appends an `external` ledger row, so the session is tainted. */
  pullCard(stream: StreamRef, card: CardId): Promise<void>;
  /** A dropped article is an `external` row, so whatever is extracted from it arrives as proposals. */
  capture(stream: StreamRef, material: { readonly text: string; readonly url: string | null }): Promise<TurnTicket>;
  /** A new session built from items only: no tail, no handoff. */
  cleanReset(stream: StreamRef): Promise<SessionId>;
  confirm(intent: PrivilegedIntent, confirmRef?: ConfirmRef, summary?: string): Promise<ConfirmOutcome | Rejection>;
  skipConfirm(confirmRef?: ConfirmRef, summary?: string): Promise<SkipConfirmResult>;
  resolveConfirm(confirmRef: ConfirmRef, status: ConfirmDisposition, summary?: string, expectedDo?: Confirmable['do']): Promise<ConfirmResolutionOutcome>;
  /** Server side of the remote lockdown bridge. */
  relayTighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>;
  history(stream: StreamRef, before: LedgerId | null): Promise<readonly LedgerMessage[]>;
  cards(spaceId?: SpaceId): Promise<readonly CardView[]>;
  /** Every conversation, with this device's unread marks. The first call also tells the registry this device exists. */
  threads(): Promise<readonly ThreadSummary[]>;
  /** A retried request with the same id returns the same thread. */
  createThread(thread: NewThread): Promise<ThreadSummary>;
  patchThread(key: string, patch: ThreadPatch): Promise<ThreadSummary>;
  /** Forgets every message in a thread and everything derived from them, then the thread. Main chat and Space chats stay. */
  deleteThread(key: string): Promise<void>;
  /** Moves this device's read cursor forward. It never moves back. */
  markRead(key: string, through: LedgerId): Promise<void>;
  /** A new thread from chosen messages (or up to one), with a link back. The copies are forgotten with their sources. */
  splitThread(request: SplitRequest): Promise<ThreadSummary>;
  saveDecision(draft: DecisionDraft): Promise<DecisionRecord>;
  deleteDecision(id: string): Promise<void>;
  /** Decisions, messages and thread names matching a topic. `scope` decides which decisions may appear. */
  recall(query: string, scope: StreamRef | null): Promise<readonly RecallHit[]>;
  /** Runs a plan's Start once. Null when it has already started, from any device. */
  startPlan(stream: StreamRef, plan: LedgerId, allowedJobs?: readonly string[]): Promise<TurnTicket | { job: string } | { draft: 'responsibilities' | 'automations'; prompt: string } | null>;
  recordOperatorDraft(stream: StreamRef, request: string, text: string): Promise<void>;
  /** Keeps exactly these lines from a temporary chat, as one note in a conversation the owner chose. */
  saveSelection(stream: StreamRef, lines: readonly string[]): Promise<LedgerId>;
  changes(since: StateVersion): Promise<Delta>;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
}

export type VfsPath =
  | `/spaces${string}`
  | `/diary${string}`
  | `/mirrors${string}`
  | `/learn${string}`
  | `/memories${string}`
  | `/archive${string}`;
/** Read-only. Every method records its ledger reads and raises taint in the same transaction that returns the text. */
export interface Vfs {
  ls(path: VfsPath): Promise<ModelText>;
  cat(path: VfsPath, range?: { readonly from: number; readonly to: number }): Promise<ModelText>;
  rg(pattern: string, path: VfsPath): Promise<ModelText>;
  /** Role `liber_ro`: allowlisted views only, external fields NULL, statement_timeout. */
  sql(query: string): Promise<ModelText>;
}
export interface EpochPrefix {
  readonly session: SessionId;
  readonly at: StateVersion;
  /** Compiled on demand; opens with the 5-line Life Pulse. */
  readonly brief: ModelText;
  /** Append-only: this session's turns so far. */
  readonly history: readonly ModelText[];
}
export interface LiberWrite {
  readonly toolCallId: string;
  readonly stance: Stance;
  readonly cites: readonly SourceRef[];
  readonly ops: NonEmpty<AnyOp>;
}
export interface LiberReply {
  readonly parts: readonly ReplyPart[];
  readonly cites: readonly EvidenceRef[];
  readonly interrupted: boolean;
}
export interface ArtifactHunk {
  readonly find: string;
  readonly replace: string;
}

export interface LiberArtifactPort {
  list(query: { readonly q?: string; readonly kind?: ArtifactKind; readonly spaceId?: SpaceId; readonly limit?: number }): Promise<readonly ArtifactSummary[]>;
  read(id: string): Promise<ArtifactView | null>;
  create(input: {
    readonly kind: ArtifactKind;
    readonly title: string;
    readonly body: string;
    readonly spaceId: SpaceId | null;
    readonly label?: Label;
    readonly sources?: readonly ProvenanceSource[];
    readonly note?: string;
    readonly id?: string;
  }): Promise<ArtifactResult>;
  patch(
    id: string,
    input: {
      readonly expectedRev: number;
      readonly title?: string;
      readonly hunks?: readonly ArtifactHunk[];
      readonly body?: string;
      readonly label?: Label;
      readonly sources?: readonly ProvenanceSource[];
      readonly note?: string;
      readonly revisionKey?: string;
    },
  ): Promise<ArtifactResult>;
}

export interface SessionHandoffCandidate {
  readonly sessionId: SessionId;
  readonly streamKey: string;
  readonly upToLedgerId: LedgerId;
  readonly coveredCount: number;
  readonly uncoveredChars: number;
  readonly transcript: readonly string[];
}

export interface LiberPort {
  readonly turn: TurnId;
  prefix(): Promise<EpochPrefix>;
  readonly vfs: Vfs;
  archiveSearch?(query: string, opts?: { readonly spaceId?: SpaceId | null; readonly limit?: number }): Promise<ModelText>;
  item<K extends KindName>(id: ItemId<K>): Promise<Item<K>>;
  /** Commit or proposal is decided inside the transaction. */
  submit(write: LiberWrite): Promise<Outcome>;
  /** Tainted → rejected. A loosening edit cannot even be spelled. A skill draft only ever opens a card the owner saves. */
  draft(intent: LiberDraftable | SkillDraftIntent, cites: readonly SourceRef[]): Promise<ReplyPart | Rejection>;
  finish(reply: LiberReply): Promise<LedgerMessage | Rejection>;
  readonly artifacts?: LiberArtifactPort;
  taint?(source: string): Promise<Taint>;
  taintState?(): Promise<Taint>;
  recordWorkspaceFile?(spaceScope: string, relPath: string, sha256: string, label: Label): Promise<void>;
  workspaceScopeLabel?(spaceScope: string): Promise<Label>;
}
export interface ConnectorPort {
  cursor(): Promise<string | null>;
  /** Upserts raw + card, scores urgency by rule, skips suppressed ids. Returns cards still lacking a summary. */
  ingest(deltas: readonly ExternalDelta[], nextCursor: string): Promise<ReadonlyMap<string, CardId>>;
  /** Written by the quarantined, tool-less summarizer after ingest commits. No txn spans the model call. */
  attachSummary(card: CardId, summary: ExternalText): Promise<void>;
}
export interface DevicePort {
  /** Gate + trigger_fire dedupe. */
  report(signal: ProactiveSignal, context: GateContext): Promise<TurnTicket | null>;
  aggregate(day: DayAggregate): Promise<void>;
  /** Replica only; the guard stays the owner. */
  replicateLockdown(status: LockdownStatus): Promise<void>;
}
export interface Engine {
  user(auth: DeviceAuth): UserPort;
  liber(ticket: TurnTicket): LiberPort;
  connector(def: ConnectorDef): ConnectorPort;
  device(auth: DeviceAuth): DevicePort;
  /** The owner's skills and their suggestions: owner-only, like `user`. */
  skills(auth: DeviceAuth): SkillsPort;
}

export type * from './job-ports';
