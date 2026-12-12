/**
 * Proposing an action. A proposal carries no authority: it is stored as `pending` and waits for the owner,
 * unless an unexpired, narrow, owner-made grant covers exactly this clean, standard-risk action.
 */
import { randomUUID } from 'node:crypto';
import type { Tx } from '../db/pool';
import { hashOf } from './canonical';
import type { Ctx } from './core';
import { bindingHash, iso, MINUTE, operationKeyOf, record, viewOf } from './core';
import { firstCovering } from './grants';
import type { ProposalInput, ProposeResult, Refusal } from './model';
import type { OperationSpec } from './operations';
import { resolveOperation } from './operations';
import { pipelineReady } from './pipeline';
import type { DecisionRow } from './present';
import { activeGrants, findByRequest, insertDecision, patchDecision, useGrant } from './store';
import { grantRecord } from './core';

const REQUEST_ID = /^[\x21-\x7e]{8,200}$/;
const MIN_TTL = MINUTE;
const MAX_TTL = 7 * 24 * 60 * MINUTE;
const MAX_TEXT = 2000;
const MAX_EVIDENCE = 10;

const refused = (why: Refusal, issues: readonly string[] = []): ProposeResult => ({ kind: 'refused', why, issues });

interface Checked {
  readonly spec: OperationSpec;
  readonly accountLabel: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

function checkInput(c: Ctx, input: ProposalInput): Checked | ProposeResult {
  if (!REQUEST_ID.test(input.requestId)) return refused('invalid', ['requestId must be 8 to 200 visible characters']);
  const resolved = resolveOperation(c.accounts(), input.account, input.operation);
  if (!resolved.ok) return refused(resolved.why);
  const parsed = resolved.spec.parse(input.payload);
  if (!parsed.ok) return refused('invalid', [parsed.error]);
  if (resolved.spec.revisioned && (input.targetRevision ?? '') === '') return refused('invalid', ['targetRevision is required: say what you read the target as']);
  return { spec: resolved.spec, accountLabel: resolved.account.label, payload: parsed.value };
}

const isChecked = (value: Checked | ProposeResult): value is Checked => 'spec' in value;

const cleanText = (value: string | undefined): string => (value ?? '').trim().slice(0, MAX_TEXT);

function evidenceOf(input: ProposalInput): DecisionRow['evidence'] {
  return (input.evidence ?? []).slice(0, MAX_EVIDENCE).map((e) => ({ label: cleanText(e.label), url: e.url ?? null, note: e.note === undefined || e.note === null ? null : cleanText(e.note) }));
}

function buildRow(c: Ctx, input: ProposalInput, checked: Checked, requestHash: string): Parameters<typeof insertDecision>[1] {
  const { spec, payload } = checked;
  const id = randomUUID();
  const target = spec.target(payload, input.requestId);
  const ttl = Math.min(MAX_TTL, Math.max(MIN_TTL, input.ttlMs ?? c.ttlMs));
  const account = c.accounts().find((a) => a.id === input.account);
  const base = {
    account: input.account,
    provider: spec.provider,
    operation: input.operation,
    target_kind: target.kind,
    target_id: target.id,
    target_revision: input.targetRevision ?? null,
    expires_at: iso(new Date(c.now().getTime() + ttl)),
    payload,
  };
  const hash = bindingHash(base);
  return {
    ...base,
    id,
    request_id: input.requestId,
    request_hash: requestHash,
    payload_hash: hash,
    operation_key: operationKeyOf(id, hash),
    risk: spec.risk,
    origin: { kind: input.origin.kind, taint: input.origin.taint, ref: input.origin.ref ?? null },
    taint: input.origin.taint,
    reason: cleanText(input.reason),
    evidence: evidenceOf(input),
    preview: spec.describe(payload, account ?? { id: input.account, provider: spec.provider, label: checked.accountLabel, operations: [] }, null),
  };
}

/** A covering standing grant approves at creation. Anything tainted, fresh-only or uncovered waits for the owner. */
async function approveByGrant(c: Ctx, tx: Tx, row: DecisionRow, spec: OperationSpec): Promise<DecisionRow> {
  if (row.risk !== 'standard' || row.taint !== 'clean') return row;
  const grants = await activeGrants(tx, row.account, row.operation);
  const subject = { account: row.account, operation: row.operation, risk: row.risk, origin: row.origin, targetId: row.target_id, recipients: spec.recipients(row.payload) };
  const covering = firstCovering(grants.map(grantRecord), subject, c.now());
  if (covering === null) return row;
  const at = iso(c.now());
  await useGrant(tx, covering.id, row.id, at);
  const next = await patchDecision(tx, row.id, { status: 'approved', approval: { kind: 'grant', grantId: covering.id }, approved_at: at, decided_at: at }, at);
  await record(tx, row.id, 'approved', `grant:${covering.id}`, { hash: row.payload_hash });
  return next;
}

export async function proposeIn(c: Ctx, tx: Tx, input: ProposalInput): Promise<ProposeResult> {
  const checked = checkInput(c, input);
  if (!isChecked(checked)) return checked;
  const requestHash = hashOf({ account: input.account, operation: input.operation, payload: checked.payload, targetRevision: input.targetRevision ?? null });
  const existing = await findByRequest(tx, input.requestId);
  if (existing !== null) {
    return existing.request_hash === requestHash ? { kind: 'replayed', decision: await viewOf(c, tx, existing) } : refused('conflict', ['requestId was already used for different content']);
  }
  const at = iso(c.now());
  if (!(await pipelineReady(tx, input.origin, input.requestId))) return refused('invalid', ['The pipeline check is no longer current.']);
  const inserted = await insertDecision(tx, buildRow(c, input, checked, requestHash), at);
  await record(tx, inserted.id, 'proposed', `${input.origin.kind}${input.origin.ref ? `:${input.origin.ref}` : ''}`, { hash: inserted.payload_hash, taint: inserted.taint });
  const settled = await approveByGrant(c, tx, inserted, checked.spec);
  return { kind: 'created', decision: await viewOf(c, tx, settled) };
}
