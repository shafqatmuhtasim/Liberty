/**
 * What only the owner can do to a decision: approve, edit, deny, retry, and manage standing grants. These run only
 * behind a minted device auth. Each is one transaction under the row lock, so two devices cannot both win.
 */
import type { Tx } from '../db/pool';
import { canonicalJson } from './canonical';
import type { Ctx } from './core';
import { bindingHash, iso, lockRow, operationKeyOf, record, refusal, specOf, viewOf } from './core';
import { grantView, grantRecord } from './core';
import { grantCovers, grantIssues, MAX_GRANT_DAYS, MAX_OPEN_USES, normalizeScope } from './grants';
import type { DecisionView, GrantRequest, GrantResult, GrantView, Refusal, TransitionResult } from './model';
import { effectiveStatus } from './present';
import type { DecisionRow } from './present';
import { resolveOperation } from './operations';
import { grantById, insertGrant, patchDecision, queuedUnderGrant, releaseGrantUse, revokeGrantRow } from './store';

const DAY_MS = 86_400_000;

export interface ApproveOptions {
  /** The hash of what the owner is looking at. A different current hash means it changed and needs a new look. */
  readonly hash: string;
  /** What the server just read the target as. Required when the operation's target can change underneath it. */
  readonly observedRevision?: string | undefined;
  /** Also create a narrow standing grant for exactly this target or recipients. */
  readonly grant?: { readonly days: number; readonly maxUses: number | null } | undefined;
}

const done = (decision: DecisionView): TransitionResult => ({ kind: 'done', decision });
const already = (decision: DecisionView): TransitionResult => ({ kind: 'already', decision });

async function refuse(c: Ctx, tx: Tx, row: DecisionRow, why: Refusal, issues: readonly string[] = []): Promise<TransitionResult> {
  return refusal(why, issues, await viewOf(c, tx, row));
}

/** Records an expiry the first writer notices, so the stored status catches up with the clock. */
async function settleExpiry(c: Ctx, tx: Tx, row: DecisionRow): Promise<DecisionRow> {
  if (row.status !== 'pending' || effectiveStatus(row, c.now()) !== 'expired') return row;
  const next = await patchDecision(tx, row.id, { status: 'expired' }, iso(c.now()));
  await record(tx, row.id, 'expired', 'system');
  return next;
}

/** Fail closed: a row whose stored hash no longer matches its content is never approvable. */
const tampered = (row: DecisionRow): boolean => bindingHash(row) !== row.payload_hash;

type Gate = { readonly ok: true; readonly row: DecisionRow } | { readonly ok: false; readonly result: TransitionResult };

async function openGate(c: Ctx, tx: Tx, id: string, hash: string | undefined): Promise<Gate> {
  const found = await lockRow(tx, id);
  if (found === null) return { ok: false, result: refusal('missing') };
  const row = await settleExpiry(c, tx, found);
  const status = effectiveStatus(row, c.now());
  if (status === 'expired') return { ok: false, result: await refuse(c, tx, row, 'expired') };
  if (status !== 'pending') return { ok: false, result: await refuse(c, tx, row, 'not_pending') };
  if (tampered(row) || (hash !== undefined && hash !== row.payload_hash)) return { ok: false, result: await refuse(c, tx, row, 'changed', ['it changed after you opened it']) };
  return { ok: true, row };
}

async function markStale(c: Ctx, tx: Tx, row: DecisionRow, observed: string): Promise<TransitionResult> {
  const next = await patchDecision(tx, row.id, { status: 'stale', decided_at: iso(c.now()) }, iso(c.now()));
  await record(tx, row.id, 'stale', 'system', { proposed: row.target_revision, observed });
  return refuse(c, tx, next, 'retarget', ['the record changed after this was proposed']);
}

/** The target check for operations whose target can change: unobserved is "cannot tell", changed is stale. */
async function targetGate(c: Ctx, tx: Tx, row: DecisionRow, observed: string | undefined): Promise<TransitionResult | null> {
  const spec = specOf(c, row);
  if (spec === null) return refuse(c, tx, row, 'unavailable', ['this account or operation is no longer enabled']);
  if (!spec.revisioned) return null;
  if (observed === undefined) return refuse(c, tx, row, 'unavailable', ['the current state of the target could not be read']);
  return observed === row.target_revision ? null : markStale(c, tx, row, observed);
}

function grantRequestFor(row: DecisionRow, c: Ctx, grant: NonNullable<ApproveOptions['grant']>, pins: 'targets' | 'recipients', recipients: readonly string[]): GrantRequest {
  const days = Math.min(MAX_GRANT_DAYS, Math.max(1, Math.floor(grant.days)));
  return {
    account: row.account,
    operation: row.operation,
    targets: pins === 'targets' ? [row.target_id] : null,
    recipients: pins === 'recipients' ? recipients : null,
    maxUses: grant.maxUses ?? MAX_OPEN_USES,
    expiresAt: iso(new Date(c.now().getTime() + days * DAY_MS)),
    note: `Allowed while approving "${row.preview.title}"`,
  };
}

async function maybeGrant(c: Ctx, tx: Tx, row: DecisionRow, by: string, grant: ApproveOptions['grant']): Promise<readonly string[]> {
  if (grant === undefined) return [];
  const spec = specOf(c, row);
  if (spec === null || row.taint !== 'clean') return ['a standing permission cannot be created from this action'];
  const result = await createGrantIn(c, tx, grantRequestFor(row, c, grant, spec.grantPins, spec.recipients(row.payload)), by);
  return result.kind === 'created' ? [] : result.issues;
}

export async function approveIn(c: Ctx, tx: Tx, id: string, by: string, options: ApproveOptions): Promise<TransitionResult> {
  const gate = await openGate(c, tx, id, options.hash);
  if (!gate.ok) return alreadyApproved(c, tx, id, options.hash, gate.result);
  const blocked = await targetGate(c, tx, gate.row, options.observedRevision);
  if (blocked !== null) return blocked;
  const issues = await maybeGrant(c, tx, gate.row, by, options.grant);
  if (issues.length > 0) return refuse(c, tx, gate.row, 'not_allowed', issues);
  const at = iso(c.now());
  const next = await patchDecision(tx, id, { status: 'approved', approval: { kind: 'once', by }, approved_at: at, decided_at: at }, at);
  await record(tx, id, 'approved', by, { hash: next.payload_hash });
  return done(await viewOf(c, tx, next));
}

/** A second tap, or a second device, on an already-approved, unchanged decision is not an error and not a second effect. */
async function alreadyApproved(c: Ctx, tx: Tx, id: string, hash: string, result: TransitionResult): Promise<TransitionResult> {
  if (result.kind !== 'refused' || result.why !== 'not_pending' || result.decision === null) return result;
  const view = result.decision;
  return view.status === 'approved' && view.hash === hash && view.approval?.kind === 'once' ? already(view) : result;
}

export interface EditOptions {
  readonly hash: string;
  readonly changes: Readonly<Record<string, string>>;
}

function editedPayload(row: DecisionRow, changes: Readonly<Record<string, string>>): { readonly payload: Record<string, unknown> } | { readonly issues: readonly string[] } {
  const editable = new Set(row.preview.fields.filter((f) => f.editable).map((f) => f.key));
  const locked = Object.keys(changes).filter((k) => !editable.has(k));
  if (locked.length > 0) return { issues: locked.map((k) => `${k} cannot be edited`) };
  const payload: Record<string, unknown> = { ...row.payload };
  for (const [key, value] of Object.entries(changes)) {
    if (value.trim() === '') delete payload[key];
    else payload[key] = value;
  }
  return { payload };
}

export async function editIn(c: Ctx, tx: Tx, id: string, by: string, options: EditOptions): Promise<TransitionResult> {
  const gate = await openGate(c, tx, id, options.hash);
  if (!gate.ok) return gate.result;
  const { row } = gate;
  const spec = specOf(c, row);
  const resolved = resolveOperation(c.accounts(), row.account, row.operation);
  if (spec === null || !resolved.ok) return refuse(c, tx, row, 'unavailable', ['this account or operation is no longer enabled']);
  const edited = editedPayload(row, options.changes);
  if ('issues' in edited) return refuse(c, tx, row, 'invalid', edited.issues);
  const parsed = spec.parse(edited.payload);
  if (!parsed.ok) return refuse(c, tx, row, 'invalid', [parsed.error]);
  if (canonicalJson(parsed.value) === canonicalJson(row.payload)) return already(await viewOf(c, tx, row));
  const rebound = { ...row, payload: parsed.value };
  const hash = bindingHash(rebound);
  const at = iso(c.now());
  const next = await patchDecision(tx, id, { payload: parsed.value, payload_hash: hash, operation_key: operationKeyOf(id, hash), preview: spec.describe(parsed.value, resolved.account, null), revision: row.revision + 1 }, at);
  await record(tx, id, 'edited', by, { fields: Object.keys(options.changes), hash });
  return done(await viewOf(c, tx, next));
}

async function lapse(c: Ctx, tx: Tx, row: DecisionRow, kind: string, detail: Readonly<Record<string, unknown>>): Promise<DecisionRow> {
  await releaseGrantUse(tx, row.id);
  const next = await patchDecision(tx, row.id, { status: 'pending', approval: null, approved_at: null, decided_at: null }, iso(c.now()));
  await record(tx, row.id, kind, 'system', detail);
  return next;
}

/** An approval that can no longer stand goes back to the owner instead of being acted on. */
export const returnToOwner = lapse;

export async function denyIn(c: Ctx, tx: Tx, id: string, by: string, hash: string | undefined): Promise<TransitionResult> {
  const found = await lockRow(tx, id);
  if (found === null) return refusal('missing');
  const row = await settleExpiry(c, tx, found);
  if (row.status === 'denied') return already(await viewOf(c, tx, row));
  const queued = row.status === 'approved' && row.effect === 'none';
  if (effectiveStatus(row, c.now()) !== 'pending' && !queued) return refuse(c, tx, row, 'not_pending');
  if (hash !== undefined && hash !== row.payload_hash) return refuse(c, tx, row, 'changed', ['it changed after you opened it']);
  await releaseGrantUse(tx, id);
  const at = iso(c.now());
  const next = await patchDecision(tx, id, { status: 'denied', approval: null, approved_at: null, decided_at: at }, at);
  await record(tx, id, 'denied', by, { hash: row.payload_hash, wasQueued: queued });
  return done(await viewOf(c, tx, next));
}

export async function retryIn(c: Ctx, tx: Tx, id: string, by: string): Promise<TransitionResult> {
  const found = await lockRow(tx, id);
  if (found === null) return refusal('missing');
  const view = await viewOf(c, tx, found);
  if (!view.actions.retry) return refuse(c, tx, found, 'not_allowed', ['there is nothing to retry']);
  const at = iso(c.now());
  const refreshed = found.approval?.kind === 'once' ? { approved_at: at } : {};
  const next = await patchDecision(tx, id, { effect: 'none', failure: null, lease_token: null, lease_until: null, ...refreshed }, at);
  await record(tx, id, 'retried', by, { from: found.effect });
  return done(await viewOf(c, tx, next));
}

export async function createGrantIn(c: Ctx, tx: Tx, request: GrantRequest, by: string): Promise<GrantResult> {
  const resolved = resolveOperation(c.accounts(), request.account, request.operation);
  if (!resolved.ok) return { kind: 'refused', why: resolved.why, issues: [] };
  const issues = grantIssues(resolved.spec, request, c.now());
  if (issues.length > 0) return { kind: 'refused', why: resolved.spec.risk === 'standard' ? 'invalid' : 'not_allowed', issues };
  const at = iso(c.now());
  const id = await insertGrant(tx, { account: request.account, provider: resolved.spec.provider, operation: request.operation, scope: normalizeScope(request), maxUses: request.maxUses ?? null, note: (request.note ?? '').trim().slice(0, 500), by, expiresAt: request.expiresAt }, at);
  const row = await grantById(tx, id);
  if (row === null) throw new Error('grant vanished');
  return { kind: 'created', grant: grantView(c, row) };
}

/** Revoking also takes the approval back from anything it approved that has not been sent yet. */
export async function revokeGrantIn(c: Ctx, tx: Tx, id: string, by: string): Promise<GrantView | null> {
  const at = iso(c.now());
  const revoked = await revokeGrantRow(tx, id, by, at);
  if (revoked) {
    for (const row of await queuedUnderGrant(tx, id)) await lapse(c, tx, row, 'grant_revoked', { grantId: id });
  }
  const row = await grantById(tx, id);
  return row === null ? null : grantView(c, row);
}

/** Whether the grant that approved a queued decision still covers it right now. */
export async function grantStillCovers(c: Ctx, tx: Tx, row: DecisionRow): Promise<boolean> {
  const spec = specOf(c, row);
  const grantId = row.approval?.grantId;
  if (spec === null || grantId === undefined || grantId === null) return false;
  const grant = await grantById(tx, grantId);
  if (grant === null) return false;
  const subject = { account: row.account, operation: row.operation, risk: row.risk, origin: row.origin, targetId: row.target_id, recipients: spec.recipients(row.payload), alreadyUsed: true };
  return grantCovers(grantRecord(grant), subject, c.now());
}
