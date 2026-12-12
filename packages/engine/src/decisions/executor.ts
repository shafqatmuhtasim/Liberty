/**
 * The delivery side. Only an approved decision can be claimed, a claim re-checks everything that can have changed
 * since the owner looked (hash, expiry, approval window, grant, target), and an outcome is written only by the
 * attempt that holds the claim. A result that is not certain is stored as uncertain and never retried until checked.
 */
import { randomUUID } from 'node:crypto';
import type { Sql, Tx } from '../db/pool';
import type { Ctx } from './core';
import { bindingHash, iso, lockRow, record, specOf, viewOf } from './core';
import type {
  ClaimedRun, ClaimRefusal, ClaimResult, DecisionView, EffectOutcome, EffectState, Failure, ReadbackResult, Receipt, ReceiptInput, RemoteStage, WorkItem,
} from './model';
import { grantStillCovers, returnToOwner } from './owner';
import type { OperationSpec } from './operations';
import type { DecisionRow } from './present';
import { pipelineReady } from './pipeline';
import type { DecisionPatch } from './store';
import { patchDecision, rowsWhere } from './store';

const refused = (why: ClaimRefusal): ClaimResult => ({ kind: 'refused', why });

export function workOf(row: DecisionRow): WorkItem {
  return {
    id: row.id,
    hash: row.payload_hash,
    account: row.account,
    provider: row.provider,
    operation: row.operation,
    target: { kind: row.target_kind, id: row.target_id, revision: row.target_revision },
    payload: row.payload,
    operationKey: row.operation_key,
    status: row.status,
    effect: row.effect,
    receipt: row.receipt,
    attempt: row.attempt,
  };
}

/** Stage one: is this even the decision the executor thinks it is? */
function identityRefusal(c: Ctx, row: DecisionRow, hash: string): ClaimRefusal | null {
  if (row.status !== 'approved') return 'not_approved';
  if (row.effect === 'in_flight' && row.lease_until !== null && Date.parse(row.lease_until) > c.now().getTime()) return 'in_progress';
  if (row.effect !== 'none') return 'not_approved';
  return hash !== row.payload_hash || bindingHash(row) !== row.payload_hash ? 'changed' : null;
}

/** Stage two: is the authority behind it still standing? A lapsed approval goes back to the owner. */
async function authorityRefusal(c: Ctx, tx: Tx, row: DecisionRow): Promise<ClaimRefusal | null> {
  if (!(await pipelineReady(tx, row.origin, row.request_id))) return 'unavailable';
  if (row.approval?.kind === 'grant') {
    if (await grantStillCovers(c, tx, row)) return null;
    await returnToOwner(c, tx, row, 'grant_revoked', { grantId: row.approval.grantId ?? null });
    return 'grant_revoked';
  }
  const age = c.now().getTime() - Date.parse(row.approved_at ?? row.created_at);
  if (age <= c.approvalWindowMs) return null;
  await returnToOwner(c, tx, row, 'lapsed', { approvedAt: row.approved_at });
  return 'lapsed';
}

async function targetRefusal(c: Ctx, tx: Tx, row: DecisionRow, spec: OperationSpec, observed: string | undefined): Promise<ClaimRefusal | null> {
  if (!spec.revisioned) return null;
  if (observed === undefined) return 'unavailable';
  if (observed === row.target_revision) return null;
  await patchDecision(tx, row.id, { status: 'stale', decided_at: iso(c.now()) }, iso(c.now()));
  await record(tx, row.id, 'stale', 'system', { proposed: row.target_revision, observed, at: 'dispatch' });
  return 'changed';
}

async function expireQueued(c: Ctx, tx: Tx, row: DecisionRow): Promise<ClaimRefusal | null> {
  if (Date.parse(row.expires_at) > c.now().getTime()) return null;
  await patchDecision(tx, row.id, { status: 'expired' }, iso(c.now()));
  await record(tx, row.id, 'expired', 'system', { at: 'dispatch' });
  return 'expired';
}

export async function claimIn(c: Ctx, tx: Tx, id: string, hash: string, observed: string | undefined): Promise<ClaimResult> {
  const row = await lockRow(tx, id);
  if (row === null) return refused('missing');
  const early = identityRefusal(c, row, hash) ?? (await expireQueued(c, tx, row));
  if (early !== null) return refused(early);
  const spec = specOf(c, row);
  if (spec === null) return refused('unavailable');
  const late = (await authorityRefusal(c, tx, row)) ?? (await targetRefusal(c, tx, row, spec, observed));
  if (late !== null) return refused(late);
  const at = iso(c.now());
  const token = randomUUID();
  const next = await patchDecision(tx, id, { effect: 'in_flight', attempt: row.attempt + 1, lease_token: token, lease_until: iso(new Date(c.now().getTime() + c.leaseMs)), failure: null }, at);
  await record(tx, id, 'claimed', 'executor', { attempt: next.attempt });
  const run: ClaimedRun = { id, attempt: next.attempt, token, hash: next.payload_hash, account: next.account, provider: next.provider, operation: next.operation, payload: next.payload, operationKey: next.operation_key, target: { kind: next.target_kind, id: next.target_id, revision: next.target_revision } };
  return { kind: 'claimed', run };
}

interface Landing {
  readonly effect: EffectState;
  readonly failure: Failure | null;
  readonly receipt: Receipt | null;
  readonly remote_stage: RemoteStage | null;
}

const receiptFor = (input: ReceiptInput, key: string, at: string): Receipt => ({ ...input, operationKey: key, observedAt: at });
const failed = (code: Failure['code'], message: string, retryable: boolean): Landing => ({ effect: 'failed', failure: { code, message, retryable }, receipt: null, remote_stage: null });

/** Where a successful write lands: done, or waiting for a person at the destination. */
function applied(spec: OperationSpec, receipt: Receipt): Landing {
  const review = spec.afterApply === 'awaiting_review';
  return { effect: review ? 'awaiting_review' : 'applied', failure: null, receipt, remote_stage: review ? 'awaiting_review' : null };
}

function landingOf(outcome: EffectOutcome, spec: OperationSpec, key: string, at: string): Landing {
  switch (outcome.kind) {
    case 'applied':
      return applied(spec, receiptFor(outcome.receipt, key, at));
    case 'existing':
      return { effect: 'existing', failure: null, receipt: receiptFor(outcome.receipt, key, at), remote_stage: null };
    case 'pending_approval':
      return { effect: 'provider_pending', failure: null, receipt: receiptFor({ ...outcome.receipt, approvalId: outcome.approvalId }, key, at), remote_stage: null };
    case 'denied':
      return failed(outcome.reason === 'authorization' ? 'authorization' : outcome.reason === 'dashboard' ? 'rejected_by_dashboard' : 'denied', outcome.message, false);
    case 'invalid':
      return failed('invalid', outcome.message, false);
    case 'unavailable':
      return failed('unavailable', outcome.message, true);
    case 'uncertain':
      return { effect: 'uncertain', failure: { code: 'uncertain', message: outcome.message, retryable: false }, receipt: null, remote_stage: null };
  }
}

const landed = (l: Landing): DecisionPatch => ({ effect: l.effect, failure: l.failure, receipt: l.receipt, remote_stage: l.remote_stage, lease_until: null });

/** Writes an attempt's outcome. Only the holder of the claim may; a late or foreign result changes nothing. */
export async function settleIn(c: Ctx, tx: Tx, id: string, token: string, outcome: EffectOutcome): Promise<DecisionView | null> {
  const row = await lockRow(tx, id);
  const spec = row === null ? null : specOf(c, row);
  if (row === null || spec === null || row.lease_token !== token || (row.effect !== 'in_flight' && row.effect !== 'uncertain')) return null;
  const at = iso(c.now());
  const next = await patchDecision(tx, id, landed(landingOf(outcome, spec, row.operation_key, at)), at);
  await record(tx, id, `outcome_${outcome.kind}`, 'executor', { attempt: row.attempt, effect: next.effect });
  return viewOf(c, tx, next);
}

const INTERRUPTED: Failure = { code: 'interrupted', message: 'The attempt stopped before it reported back, so it is not known whether it went through.', retryable: false };

/** Moves what the clock has overtaken: unanswered requests expire, attempts that lost their worker become uncertain. */
export async function sweepIn(c: Ctx, tx: Tx): Promise<{ readonly expired: number; readonly interrupted: number }> {
  const at = iso(c.now());
  const expired = await tx.rows<{ id: string }>(
    "UPDATE decisions SET status = 'expired', updated_at = $1 WHERE (status = 'pending' OR (status = 'approved' AND effect = 'none')) AND expires_at <= $1 RETURNING id",
    [at],
  );
  const interrupted = await tx.rows<{ id: string }>(
    "UPDATE decisions SET effect = 'uncertain', failure = $2::jsonb, updated_at = $1 WHERE effect = 'in_flight' AND lease_until <= $1 RETURNING id",
    [at, JSON.stringify(INTERRUPTED)],
  );
  for (const row of expired) await record(tx, row.id, 'expired', 'system');
  for (const row of interrupted) await record(tx, row.id, 'interrupted', 'system');
  return { expired: expired.length, interrupted: interrupted.length };
}

export const queuedIn = async (tx: Sql, limit: number): Promise<readonly WorkItem[]> => (await rowsWhere(tx, "status = 'approved' AND effect = 'none'", [], limit)).map(workOf);

export async function watchedIn(c: Ctx, tx: Tx, quietMs: number, limit: number): Promise<readonly WorkItem[]> {
  const before = iso(new Date(c.now().getTime() - quietMs));
  const rows = await rowsWhere(tx, "status = 'approved' AND effect IN ('uncertain', 'awaiting_review', 'provider_pending') AND (last_checked_at IS NULL OR last_checked_at <= $1) AND (remote_stage IS NULL OR remote_stage NOT IN ('sent', 'rejected', 'withdrawn'))", [before], limit);
  return rows.map(workOf);
}

export async function itemIn(tx: Sql, id: string): Promise<WorkItem | null> {
  const [row] = await rowsWhere(tx, 'id = $1', [id], 1);
  return row === undefined ? null : workOf(row);
}

const TERMINAL_STAGES: ReadonlySet<RemoteStage> = new Set(['sent', 'rejected', 'withdrawn']);

function finished(row: DecisionRow, receipt: ReceiptInput | undefined, spec: OperationSpec, at: string, attributed: boolean): DecisionPatch {
  const key = row.operation_key;
  const base = receipt === undefined ? (row.receipt ?? null) : receiptFor(receipt, key, at);
  if (!attributed) return { effect: 'existing', receipt: base, failure: null, remote_stage: null };
  return landed(applied(spec, base ?? receiptFor({}, key, at)));
}

function fromUncertain(row: DecisionRow, result: ReadbackResult, spec: OperationSpec, at: string): DecisionPatch {
  switch (result.kind) {
    case 'present':
      return { ...finished(row, result.receipt, spec, at, result.attributed), ...(result.attributed && spec.afterApply === 'awaiting_review' ? { remote_stage: result.stage } : {}) };
    case 'absent':
      return { effect: 'not_applied', failure: null };
    case 'unknown':
      return { failure: { code: 'uncertain', message: result.reason, retryable: result.retrySafe === true } };
    case 'approval':
      return {};
  }
}

function fromReview(result: ReadbackResult): DecisionPatch {
  if (result.kind === 'present') return { remote_stage: result.stage };
  return result.kind === 'absent' ? { remote_stage: 'withdrawn' } : {};
}

const NO_RECEIPT: DecisionPatch = { effect: 'uncertain', failure: { code: 'uncertain', message: 'The dashboard approved it, but no receipt came back.', retryable: false } };

function approvedByProvider(row: DecisionRow, receipt: ReceiptInput | undefined, spec: OperationSpec, at: string): DecisionPatch {
  if (receipt === undefined) return NO_RECEIPT;
  return finished(row, { ...receipt, approvalId: row.receipt?.approvalId ?? receipt.approvalId ?? null }, spec, at, true);
}

function fromProviderPending(row: DecisionRow, result: ReadbackResult, spec: OperationSpec, at: string): DecisionPatch {
  if (result.kind !== 'approval') return {};
  switch (result.status) {
    case 'rejected':
      return landed(failed('rejected_by_dashboard', result.message ?? 'The dashboard rejected it. Nothing was applied.', false));
    case 'failed':
      return landed(failed('unavailable', result.message ?? 'The dashboard approved it but could not carry it out.', false));
    case 'approved':
      return approvedByProvider(row, result.receipt, spec, at);
    case 'pending':
      return {};
  }
}

function readbackPatch(row: DecisionRow, result: ReadbackResult, spec: OperationSpec, at: string): DecisionPatch {
  if (row.effect === 'uncertain') return fromUncertain(row, result, spec, at);
  if (row.effect === 'awaiting_review') return fromReview(result);
  return fromProviderPending(row, result, spec, at);
}

/** Applies what a provider read says. A read can move a decision forward; it never starts a write. */
export async function readbackIn(c: Ctx, tx: Tx, id: string, result: ReadbackResult): Promise<DecisionView | null> {
  const row = await lockRow(tx, id);
  const spec = row === null ? null : specOf(c, row);
  const open = row !== null && row.status === 'approved' && ['uncertain', 'awaiting_review', 'provider_pending'].includes(row.effect);
  if (row === null || spec === null || !open || (row.remote_stage !== null && TERMINAL_STAGES.has(row.remote_stage))) return null;
  const at = iso(c.now());
  const next = await patchDecision(tx, id, { ...readbackPatch(row, result, spec, at), check_count: row.check_count + 1, last_checked_at: at }, at);
  await record(tx, id, `readback_${result.kind}`, 'executor', { effect: next.effect, stage: next.remote_stage });
  return viewOf(c, tx, next);
}
