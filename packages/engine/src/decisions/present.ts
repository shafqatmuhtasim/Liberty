/** Turns a stored decision into what the owner sees: one honest state, its words, and which actions are live. */
import type {
  AccountConfig,
  DecisionActions,
  DecisionStatus,
  DecisionView,
  EffectState,
  Evidence,
  Failure,
  HistoryEntry,
  Origin,
  Preview,
  ProviderId,
  Receipt,
  RemoteStage,
  Risk,
  StateView,
} from './model';

export interface DecisionRow {
  readonly id: string;
  readonly request_id: string;
  readonly request_hash: string;
  readonly account: string;
  readonly provider: ProviderId;
  readonly operation: string;
  readonly target_kind: string;
  readonly target_id: string;
  readonly target_revision: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly payload_hash: string;
  readonly revision: number;
  readonly operation_key: string;
  readonly risk: Risk;
  readonly origin: Origin;
  readonly taint: 'clean' | 'tainted';
  readonly reason: string;
  readonly evidence: readonly Evidence[];
  readonly preview: Preview;
  readonly status: DecisionStatus;
  readonly approval: { readonly kind: 'once' | 'grant'; readonly by?: string | null; readonly grantId?: string | null } | null;
  readonly approved_at: string | null;
  readonly effect: EffectState;
  readonly attempt: number;
  readonly lease_token: string | null;
  readonly lease_until: string | null;
  readonly receipt: Receipt | null;
  readonly failure: Failure | null;
  readonly remote_stage: RemoteStage | null;
  readonly check_count: number;
  readonly last_checked_at: string | null;
  readonly created_at: string;
  readonly expires_at: string;
  readonly decided_at: string | null;
  readonly updated_at: string;
}

export const DECISION_COLUMNS = `id, request_id, request_hash, account, provider, operation, target_kind, target_id, target_revision, payload, payload_hash, revision,
  operation_key, risk, origin, taint, reason, evidence, preview, status, approval, approved_at, effect, attempt, lease_token, lease_until, receipt, failure,
  remote_stage, check_count, last_checked_at, created_at, expires_at, decided_at, updated_at`;

const view = (key: StateView['key'], label: string, detail: string | null, attention: boolean, terminal: boolean): StateView => ({ key, label, detail, attention, terminal });

const REVIEW: Readonly<Record<RemoteStage, StateView>> = {
  awaiting_review: view('awaiting_review', 'Awaiting review', 'Submitted. A person still has to review it at the destination. Nothing has been sent.', false, false),
  approved: view('awaiting_review', 'Approved, not yet sent', 'A person approved it there. Sending and marking it sent stay manual.', false, false),
  sent: view('done', 'Marked sent', 'A person sent it and marked it sent at the destination.', false, true),
  rejected: view('done', 'Rejected in review', 'A person rejected it at the destination.', false, true),
  withdrawn: view('done', 'Removed from review', 'It is no longer in the review queue. That does not show it was sent.', false, true),
  unknown: view('awaiting_review', 'Awaiting review', 'Its current state could not be confirmed. It is not shown as sent.', false, false),
};

const EFFECT: Readonly<Record<Exclude<EffectState, 'none' | 'in_flight' | 'awaiting_review' | 'failed'>, StateView>> = {
  applied: view('done', 'Done', null, false, true),
  existing: view('existing', 'Already there', 'The destination already had this record, so nothing new was created.', false, true),
  provider_pending: view('provider_pending', 'Waiting for dashboard approval', 'The destination holds this operation for its own approval. It has not run yet.', false, false),
  uncertain: view('needs_verification', 'Needs verification', 'It may or may not have gone through. Nothing will be retried until this is checked.', true, false),
  not_applied: view('not_applied', 'Not applied', 'Checked, and nothing was created. You can try again.', true, false),
};

const TERMINAL_STATUS: Readonly<Record<'denied' | 'expired' | 'stale' | 'cancelled', StateView>> = {
  denied: view('denied', 'Denied', null, false, true),
  expired: view('expired', 'Expired', 'It was not decided in time. Ask again if you still want it.', false, true),
  stale: view('stale', 'Target changed', 'The record changed after this was proposed. It needs a new decision.', false, true),
  cancelled: view('cancelled', 'Withdrawn', 'It was withdrawn before anything happened.', false, true),
};

function approvedState(row: DecisionRow): StateView {
  if (row.effect === 'none') return view('queued', 'Approved, waiting to send', null, false, false);
  if (row.effect === 'in_flight') return view('sending', 'Sending', null, false, false);
  if (row.effect === 'awaiting_review') return REVIEW[row.remote_stage ?? 'awaiting_review'];
  if (row.effect === 'failed') {
    const failure = row.failure;
    return view('failed', 'Failed', failure?.message ?? null, failure?.retryable === true, failure?.retryable !== true);
  }
  return EFFECT[row.effect];
}

/** `pending` past its expiry reads as expired even before a writer records it. */
export const effectiveStatus = (row: Pick<DecisionRow, 'status' | 'expires_at'>, now: Date): DecisionStatus =>
  row.status === 'pending' && Date.parse(row.expires_at) <= now.getTime() ? 'expired' : row.status;

export function stateOf(row: DecisionRow, now: Date): StateView {
  const status = effectiveStatus(row, now);
  if (status === 'pending') return view('needs_decision', 'Needs your decision', null, true, false);
  if (status === 'approved') return approvedState(row);
  return TERMINAL_STATUS[status];
}

/** A retry is offered only when a read proved nothing landed, or the provider said the attempt definitely failed. */
function retryable(row: DecisionRow): boolean {
  if (row.effect === 'not_applied') return true;
  return (row.effect === 'failed' || row.effect === 'uncertain') && row.failure?.retryable === true;
}

export function actionsOf(row: DecisionRow, now: Date, grantable: boolean): DecisionActions {
  const status = effectiveStatus(row, now);
  const open = status === 'pending';
  const queued = status === 'approved' && row.effect === 'none';
  return {
    approve: open,
    edit: open,
    deny: open || queued,
    retry: status === 'approved' && retryable(row),
    verify: status === 'approved' && row.effect === 'uncertain',
    grant: open && grantable && row.risk === 'standard' && row.taint === 'clean',
  };
}

export function toView(row: DecisionRow, account: AccountConfig | undefined, grantable: boolean, now: Date, history: readonly HistoryEntry[]): DecisionView {
  return {
    id: row.id,
    requestId: row.request_id,
    account: { id: row.account, label: account?.label ?? row.account, provider: row.provider },
    operation: row.operation,
    target: { kind: row.target_kind, id: row.target_id, revision: row.target_revision },
    hash: row.payload_hash,
    revision: row.revision,
    preview: row.preview,
    reason: row.reason,
    evidence: row.evidence,
    origin: row.origin,
    risk: row.risk,
    status: effectiveStatus(row, now),
    effect: row.effect,
    remoteStage: row.remote_stage,
    state: stateOf(row, now),
    actions: actionsOf(row, now, grantable),
    approval: row.approval === null ? null : { kind: row.approval.kind, by: row.approval.by ?? null, grantId: row.approval.grantId ?? null },
    receipt: row.receipt,
    failure: row.failure,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    approvedAt: row.approved_at,
    decidedAt: row.decided_at,
    updatedAt: row.updated_at,
    history,
  };
}
