/**
 * The engine's four capability ports, as types only. `packages/liber` and `packages/mirror` import
 * this entrypoint and nothing else from the engine: holding a port is the only way to act, and the
 * port you hold decides which principal you are.
 */
import type {
  AnyOp,
  CardId,
  CardView,
  ChangeSet,
  CommandId,
  DayAggregate,
  Decision,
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
  LedgerId,
  LedgerMessage,
  LiberDraftable,
  LockdownStatus,
  MetricName,
  MetricSeries,
  NonEmpty,
  Outcome,
  PrivilegedIntent,
  ProactiveSignal,
  ProposalId,
  Rejection,
  ReplyPart,
  SessionId,
  SourceRef,
  SpaceId,
  Stance,
  StateVersion,
  StreamRef,
  TighteningEdit,
  TurnId,
  UserInput,
} from '@liberty/domain';
import type { ConnectorDef, ExternalDelta } from '@liberty/module-sdk';

declare const authTag: unique symbol;
/** Minted by the auth middleware through `mintDeviceAuth`. */
export type DeviceAuth = { readonly device: DeviceId; readonly [authTag]: true };

declare const ticketTag: unique symbol;
/** Liber cannot act without one. Only `say`, `capture`, or a gated signal mints it. */
export type TurnTicket = {
  readonly turn: TurnId;
  readonly session: SessionId;
  readonly cause: 'user' | ProactiveSignal;
  readonly [ticketTag]: true;
};

declare const modelTextTag: unique symbol;
/** Text cleared for a model. Only engine renderers mint it, after recording the read. */
export type ModelText = string & { readonly [modelTextTag]: true };

export interface UserPort {
  /** Commits the message and its FTS row BEFORE inference. */
  say(stream: StreamRef, input: UserInput): Promise<TurnTicket>;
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
  confirm(intent: PrivilegedIntent): Promise<{ readonly applied: true } | Rejection>;
  /** Server side of the remote lockdown bridge. */
  relayTighten(edits: NonEmpty<TighteningEdit>): Promise<'applied' | 'queued_for_pc'>;
  history(stream: StreamRef, before: LedgerId | null): Promise<readonly LedgerMessage[]>;
  cards(spaceId?: SpaceId): Promise<readonly CardView[]>;
  changes(since: StateVersion): Promise<Delta>;
  metric(metric: MetricName, days: number): Promise<MetricSeries>;
}

export type VfsPath = `/spaces${string}` | `/diary${string}` | `/mirrors${string}` | `/learn${string}`;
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
export interface LiberPort {
  readonly turn: TurnId;
  prefix(): Promise<EpochPrefix>;
  readonly vfs: Vfs;
  item<K extends KindName>(id: ItemId<K>): Promise<Item<K>>;
  /** Commit or proposal is decided inside the transaction. */
  submit(write: LiberWrite): Promise<Outcome>;
  /** Tainted → rejected. A loosening edit cannot even be spelled. */
  draft(intent: LiberDraftable, cites: readonly SourceRef[]): Promise<ReplyPart | Rejection>;
  finish(reply: LiberReply): Promise<LedgerMessage | Rejection>;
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
}
