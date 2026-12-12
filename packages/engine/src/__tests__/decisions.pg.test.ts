import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import type { AccountConfig, DecisionsAgentPort, DecisionsExecutorPort, DecisionsOwnerPort, DecisionView, LibertyEngine, ProposalInput } from '../index';
import { createEngine, mintDeviceAuth } from '../index';
import { useEngine } from './harness';

const h = useEngine();
const T0 = new Date('2026-12-12T10:00:00.000Z');
let clock = T0;
const setNow = (ms: number) => {
  clock = new Date(T0.getTime() + ms);
};
const MIN = 60_000;
const HOUR = 60 * MIN;

const ZM = 'zitemaker:https://crm.test#agent-1';
const GM = 'gmail:owner@liberty.test';
const MCP = 'mcp:https://tools.test#abc';

const accounts: readonly AccountConfig[] = [
  { id: ZM, provider: 'zitemaker', label: 'Zitemaker CRM', operations: ['add_draft', 'add_lead'] },
  { id: GM, provider: 'gmail', label: 'Owner mailbox', operations: ['send_message'] },
  {
    id: MCP,
    provider: 'mcp',
    label: 'Tools server',
    operations: ['create_note', 'pay_invoice', 'approve_draft'],
    mcp: [
      { tool: 'create_note', label: 'Create a note', eligible: true, targetProperty: 'project', properties: { project: { type: 'string', required: true }, text: { type: 'string', required: true, multiline: true } } },
      { tool: 'pay_invoice', label: 'Pay an invoice', eligible: true, targetProperty: 'invoice', properties: { invoice: { type: 'string', required: true } } },
      { tool: 'approve_draft', label: 'Approve a draft', eligible: true, targetProperty: 'draft', properties: { draft: { type: 'string', required: true } } },
    ],
  },
];

let engine: LibertyEngine;
const phone = () => mintDeviceAuth('phone' as DeviceId);
const pc = () => mintDeviceAuth('pc' as DeviceId);
let owner: DecisionsOwnerPort;
let agent: DecisionsAgentPort;
let exec: DecisionsExecutorPort;

beforeAll(() => {
  engine = createEngine({ url: h.url, decisions: { accounts: () => accounts, now: () => clock } }, []);
  owner = engine.decisions.owner(phone());
  agent = engine.decisions.agent();
  exec = engine.decisions.executor();
});
afterAll(() => engine.close());

const draft = (extra: Record<string, unknown> = {}) => ({ lead_id: 'lead-1', kind: 'follow_up', subject: 'Quick idea', body: 'Hello there, a short note.', ...extra });
const pipeline = { kind: 'pipeline', taint: 'clean' } as const;

function proposal(over: Partial<ProposalInput> = {}): ProposalInput {
  return { requestId: `req-${randomUUID()}`, account: ZM, operation: 'add_draft', payload: draft(), targetRevision: 'rev-1', reason: 'Lead went quiet', origin: pipeline, ...over };
}

async function created(input: ProposalInput = proposal()): Promise<DecisionView> {
  const out = await agent.propose(input);
  if (out.kind === 'refused') throw new Error(`refused: ${out.why} ${out.issues.join(',')}`);
  return out.decision;
}

async function approved(input: ProposalInput = proposal()): Promise<DecisionView> {
  const view = await created(input);
  const out = await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' });
  if (out.kind !== 'done') throw new Error(`not approved: ${JSON.stringify(out)}`);
  return out.decision;
}

async function claimed(view: DecisionView, observed = 'rev-1') {
  const out = await exec.claim(view.id, view.hash, observed);
  if (out.kind !== 'claimed') throw new Error(`not claimed: ${out.why}`);
  return out.run;
}

const applied = { kind: 'applied', receipt: { remoteId: 'draft-9', summary: 'Draft saved' } } as const;
const stored = async (id: string) => (await h.q<{ status: string; effect: string; approval: unknown; attempt: number; operation_key: string }>('SELECT status, effect, approval, attempt, operation_key FROM decisions WHERE id = $1', [id]))[0]!;

describe('proposals carry no authority', () => {
  it('stores a pending decision with the exact destination and replays the same request', async () => {
    const input = proposal();
    const first = await agent.propose(input);
    expect(first).toMatchObject({ kind: 'created', decision: { status: 'pending', effect: 'none', state: { key: 'needs_decision' }, risk: 'standard' } });
    if (first.kind === 'refused') throw new Error('unreachable');
    expect(first.decision.preview.destination).toContain('review queue');
    const again = await agent.propose(input);
    expect(again).toMatchObject({ kind: 'replayed', decision: { id: first.decision.id } });
    expect(await agent.propose({ ...input, payload: draft({ body: 'A different body' }) })).toMatchObject({ kind: 'refused', why: 'conflict' });
  });

  it('refuses accounts, operations and fields that were never allowed', async () => {
    expect(await agent.propose(proposal({ account: 'zitemaker:https://elsewhere#x' }))).toMatchObject({ why: 'unknown_account' });
    expect(await agent.propose(proposal({ account: MCP, operation: 'approve_draft', payload: { draft: 'd1' } }))).toMatchObject({ why: 'unknown_operation' });
    expect(await agent.propose(proposal({ operation: 'mark_sent' }))).toMatchObject({ why: 'unknown_operation' });
    expect(await agent.propose(proposal({ payload: draft({ status: 'approved' }) }))).toMatchObject({ why: 'invalid' });
    expect(await agent.propose(proposal({ payload: draft({ subject: 'line one\nline two' }) }))).toMatchObject({ why: 'invalid' });
    expect(await agent.propose(proposal({ requestId: 'short' }))).toMatchObject({ why: 'invalid' });
  });

  it('needs a stated target revision for an operation whose target can change', async () => {
    const { targetRevision: _omit, ...rest } = proposal();
    expect(await agent.propose(rest)).toMatchObject({ why: 'invalid' });
  });

  it('cannot speak as the owner, and a model origin is always tainted', async () => {
    expect(await agent.propose(proposal({ origin: { kind: 'owner_ui', taint: 'clean' } }))).toMatchObject({ why: 'not_allowed' });
    const view = await created(proposal({ origin: { kind: 'liber', taint: 'clean' } }));
    expect(view.origin.taint).toBe('tainted');
    expect(view.actions.grant).toBe(false);
  });

  it('exposes no way for the agent port to approve, edit or grant', () => {
    expect(Object.keys(agent)).toEqual(['propose']);
    expect(() => engine.decisions.owner({ device: 'forged' } as never)).toThrow(TypeError);
  });
});

describe('an approval binds one exact, unchanged decision', () => {
  it('lets two devices race: one approves, the other sees it already approved', async () => {
    const view = await created();
    const second = engine.decisions.owner(pc());
    const [a, b] = await Promise.all([owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' }), second.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })]);
    expect([a.kind, b.kind].sort()).toEqual(['already', 'done']);
    const row = await stored(view.id);
    expect(row).toMatchObject({ status: 'approved', effect: 'none' });
    expect((await h.q('SELECT 1 FROM decision_events WHERE decision_id = $1 AND kind = $2', [view.id, 'approved'])).length).toBe(1);
  });

  it('refuses an approval of an older hash after the other device edited it', async () => {
    const view = await created();
    const edited = await owner.edit(view.id, { hash: view.hash, changes: { subject: 'A better subject' } });
    expect(edited).toMatchObject({ kind: 'done', decision: { revision: 2 } });
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })).toMatchObject({ kind: 'refused', why: 'changed' });
    expect((await stored(view.id)).status).toBe('pending');
    const next = edited.kind === 'done' ? edited.decision : view;
    expect(next.hash).not.toBe(view.hash);
    expect(await owner.approve(view.id, { hash: next.hash, observedRevision: 'rev-1' })).toMatchObject({ kind: 'done' });
  });

  it('edits only the fields a preview marks editable, and re-validates the result', async () => {
    const view = await created();
    expect(await owner.edit(view.id, { hash: view.hash, changes: { lead_id: 'lead-2' } })).toMatchObject({ why: 'invalid' });
    expect(await owner.edit(view.id, { hash: view.hash, changes: { subject: '' } })).toMatchObject({ why: 'invalid' });
    expect(await owner.edit(view.id, { hash: view.hash, changes: { body: view.preview.fields.find((f) => f.key === 'body')!.value } })).toMatchObject({ kind: 'already' });
  });

  it('denies once, and a denied decision can no longer be approved or claimed', async () => {
    const view = await created();
    expect(await owner.deny(view.id, view.hash)).toMatchObject({ kind: 'done', decision: { status: 'denied' } });
    expect(await owner.deny(view.id)).toMatchObject({ kind: 'already' });
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })).toMatchObject({ why: 'not_pending' });
    expect(await exec.claim(view.id, view.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'not_approved' });
  });

  it('expires an unanswered decision', async () => {
    const view = await created();
    setNow(25 * HOUR);
    expect((await owner.get(view.id))?.state.key).toBe('expired');
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })).toMatchObject({ why: 'expired' });
    expect((await stored(view.id)).status).toBe('expired');
    setNow(0);
  });

  it('turns a changed target into a stale decision that needs a new proposal', async () => {
    const view = await created();
    expect(await owner.approve(view.id, { hash: view.hash })).toMatchObject({ why: 'unavailable' });
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-2' })).toMatchObject({ why: 'retarget' });
    expect((await stored(view.id)).status).toBe('stale');
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })).toMatchObject({ why: 'not_pending' });
  });

  it('rejects an approval whose stored hash no longer matches its content', async () => {
    const view = await created();
    await h.q("UPDATE decisions SET payload = jsonb_set(payload, '{body}', '\"swapped\"') WHERE id = $1", [view.id]);
    expect(await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1' })).toMatchObject({ why: 'changed' });
  });
});

describe('checked delivery', () => {
  it('claims once, re-checks the target, and records the draft as awaiting review rather than sent', async () => {
    const view = await approved();
    const run = await claimed(view);
    expect(run).toMatchObject({ attempt: 1, operation: 'add_draft', provider: 'zitemaker' });
    expect(await exec.claim(view.id, view.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'in_progress' });
    expect(await exec.settle(view.id, 'not-the-token', applied)).toBeNull();
    const done = await exec.settle(view.id, run.token, applied);
    expect(done).toMatchObject({ effect: 'awaiting_review', state: { key: 'awaiting_review', label: 'Awaiting review' }, receipt: { remoteId: 'draft-9', operationKey: run.operationKey } });
    expect(done?.actions).toMatchObject({ approve: false, deny: false, retry: false });
  });

  it('never dispatches against a target that changed after approval', async () => {
    const view = await approved();
    expect(await exec.claim(view.id, view.hash, undefined)).toEqual({ kind: 'refused', why: 'unavailable' });
    expect(await exec.claim(view.id, view.hash, 'rev-2')).toEqual({ kind: 'refused', why: 'changed' });
    expect((await stored(view.id)).status).toBe('stale');
  });

  it('sends an approval that outlived its window back to the owner', async () => {
    const view = await approved();
    setNow(31 * MIN);
    expect(await exec.claim(view.id, view.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'lapsed' });
    expect(await stored(view.id)).toMatchObject({ status: 'pending', approval: null });
    setNow(0);
  });

  it('keeps an ambiguous outcome as needs-verification and never retries it blindly', async () => {
    const view = await approved();
    const run = await claimed(view);
    const settled = await exec.settle(view.id, run.token, { kind: 'uncertain', message: 'The connection dropped after the request was sent.' });
    expect(settled).toMatchObject({ effect: 'uncertain', state: { key: 'needs_verification', attention: true }, actions: { verify: true, retry: false } });
    expect(await exec.claim(view.id, view.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'not_approved' });
    expect(await owner.retry(view.id)).toMatchObject({ kind: 'refused', why: 'not_allowed' });

    expect(await exec.readback(view.id, { kind: 'unknown', reason: 'The dashboard could not be read.' })).toMatchObject({ effect: 'uncertain', actions: { retry: false } });
    expect(await exec.readback(view.id, { kind: 'unknown', reason: 'No matching draft; resending is safe.', retrySafe: true })).toMatchObject({ actions: { retry: true } });
    const found = await exec.readback(view.id, { kind: 'present', stage: 'awaiting_review', attributed: true, receipt: { remoteId: 'draft-42' } });
    expect(found).toMatchObject({ effect: 'awaiting_review', receipt: { remoteId: 'draft-42' }, state: { key: 'awaiting_review' } });
  });

  it('turns a worker that vanished mid-send into needs-verification', async () => {
    const view = await approved();
    const run = await claimed(view);
    setNow(5 * MIN);
    expect(await exec.sweep()).toMatchObject({ interrupted: 1 });
    expect((await owner.get(view.id))?.state.key).toBe('needs_verification');
    const late = await exec.settle(view.id, run.token, applied);
    expect(late).toMatchObject({ effect: 'awaiting_review' });
    setNow(0);
  });

  it('allows a retry only after a read proves nothing was applied, under the same operation key', async () => {
    const view = await approved();
    const run = await claimed(view);
    await exec.settle(view.id, run.token, { kind: 'uncertain', message: 'timeout' });
    expect(await exec.readback(view.id, { kind: 'absent' })).toMatchObject({ effect: 'not_applied', actions: { retry: true } });
    expect(await owner.retry(view.id)).toMatchObject({ kind: 'done', decision: { effect: 'none' } });
    const again = await claimed(view);
    expect(again.attempt).toBe(2);
    expect(again.operationKey).toBe(run.operationKey);
  });

  it('records a duplicate as existing, a dashboard denial as a failure, and a held operation as waiting', async () => {
    const dup = await approved();
    expect(await exec.settle(dup.id, (await claimed(dup)).token, { kind: 'existing', receipt: { remoteId: 'lead-7', summary: 'Acme Dental' } })).toMatchObject({ state: { key: 'existing' }, receipt: { remoteId: 'lead-7' } });

    const denied = await approved();
    expect(await exec.settle(denied.id, (await claimed(denied)).token, { kind: 'denied', message: 'Agent lacks CRM write access', reason: 'dashboard' })).toMatchObject({ failure: { code: 'rejected_by_dashboard', retryable: false }, actions: { retry: false } });

    const held = await approved();
    const pending = await exec.settle(held.id, (await claimed(held)).token, { kind: 'pending_approval', approvalId: 'appr-1' });
    expect(pending).toMatchObject({ effect: 'provider_pending', receipt: { approvalId: 'appr-1' } });
    expect(await exec.readback(held.id, { kind: 'approval', status: 'rejected', message: 'Rejected in the dashboard' })).toMatchObject({ failure: { code: 'rejected_by_dashboard' } });
  });

  it.each(['rejected', 'withdrawn'] as const)('stops checking a %s dashboard draft', async (stage) => {
    const view = await approved();
    await exec.settle(view.id, (await claimed(view)).token, applied);
    expect((await exec.watched(0, 100)).some(item => item.id === view.id)).toBe(true);
    await exec.readback(view.id, { kind: 'present', stage, attributed: true, receipt: {} });
    expect((await exec.watched(0, 100)).some(item => item.id === view.id)).toBe(false);
  });

  it('follows a review through the dashboard without ever marking it sent itself', async () => {
    const view = await approved();
    await exec.settle(view.id, (await claimed(view)).token, applied);
    expect(await exec.readback(view.id, { kind: 'present', stage: 'approved', attributed: true, receipt: {} })).toMatchObject({ state: { label: 'Approved, not yet sent' } });
    expect(await exec.readback(view.id, { kind: 'present', stage: 'sent', attributed: true, receipt: {} })).toMatchObject({ state: { key: 'done', label: 'Marked sent' } });
    expect(await exec.readback(view.id, { kind: 'absent' })).toBeNull();
  });
});

describe('standing grants', () => {
  const grantFor = (over: Partial<Parameters<DecisionsOwnerPort['createGrant']>[0]> = {}) =>
    owner.createGrant({ account: ZM, operation: 'add_draft', targets: ['lead-g1'], maxUses: 2, expiresAt: new Date(clock.getTime() + 10 * HOUR).toISOString(), ...over });

  it('approves only what a narrow grant exactly covers, and counts its uses', async () => {
    const made = await grantFor();
    if (made.kind !== 'created') throw new Error('grant refused');
    const covered = await created(proposal({ payload: draft({ lead_id: 'lead-g1' }) }));
    expect(covered).toMatchObject({ status: 'approved', approval: { kind: 'grant', grantId: made.grant.id } });
    expect(await created(proposal({ payload: draft({ lead_id: 'lead-other' }) }))).toMatchObject({ status: 'pending' });
    expect(await created(proposal({ payload: draft({ lead_id: 'lead-g1' }), origin: { kind: 'pipeline', taint: 'tainted' } }))).toMatchObject({ status: 'pending' });
    expect((await owner.grants()).find((g) => g.id === made.grant.id)).toMatchObject({ uses: 1, active: true });
    await owner.revokeGrant(made.grant.id);
  });

  it('refuses grants that would be broad, unbounded, long-lived or for money', async () => {
    expect(await grantFor({ targets: ['*'] })).toMatchObject({ kind: 'refused' });
    expect(await grantFor({ targets: [], maxUses: null })).toMatchObject({ kind: 'refused' });
    expect(await grantFor({ expiresAt: new Date(clock.getTime() + 200 * 24 * HOUR).toISOString() })).toMatchObject({ kind: 'refused' });
    expect(await owner.createGrant({ account: MCP, operation: 'pay_invoice', targets: ['inv-1'], expiresAt: new Date(clock.getTime() + HOUR).toISOString() })).toMatchObject({ kind: 'refused', why: 'not_allowed' });
    expect(await owner.createGrant({ account: GM, operation: 'send_message', targets: ['t'], expiresAt: new Date(clock.getTime() + HOUR).toISOString() })).toMatchObject({ kind: 'refused' });
  });

  it('keeps money and anything with a human-only name under a fresh human decision every time', async () => {
    const pay = await created(proposal({ account: MCP, operation: 'pay_invoice', payload: { invoice: 'inv-1' }, targetRevision: undefined }));
    expect(pay).toMatchObject({ risk: 'fresh', status: 'pending', actions: { grant: false } });
    expect(await owner.approve(pay.id, { hash: pay.hash, grant: { days: 7, maxUses: 5 } })).toMatchObject({ kind: 'refused', why: 'not_allowed' });
    expect(await owner.approve(pay.id, { hash: pay.hash })).toMatchObject({ kind: 'done', decision: { approval: { kind: 'once' } } });
  });

  it('takes the approval back from queued work when the grant is revoked', async () => {
    const made = await grantFor({ targets: ['lead-g2'] });
    if (made.kind !== 'created') throw new Error('grant refused');
    const queued = await created(proposal({ payload: draft({ lead_id: 'lead-g2' }) }));
    expect(queued.status).toBe('approved');
    await owner.revokeGrant(made.grant.id);
    expect(await stored(queued.id)).toMatchObject({ status: 'pending', approval: null });
    expect(await exec.claim(queued.id, queued.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'not_approved' });
    expect((await h.q('SELECT 1 FROM decision_grant_uses WHERE grant_id = $1', [made.grant.id])).length).toBe(0);
  });

  it('re-checks the grant at dispatch even if it was revoked behind the engine', async () => {
    const made = await grantFor({ targets: ['lead-g3'] });
    if (made.kind !== 'created') throw new Error('grant refused');
    const queued = await created(proposal({ payload: draft({ lead_id: 'lead-g3' }) }));
    await h.q('UPDATE decision_grants SET revoked_at = now() WHERE id = $1', [made.grant.id]);
    expect(await exec.claim(queued.id, queued.hash, 'rev-1')).toEqual({ kind: 'refused', why: 'grant_revoked' });
    expect((await stored(queued.id)).status).toBe('pending');
  });

  it('creates a pinned grant from the decision being approved', async () => {
    const view = await created(proposal({ payload: draft({ lead_id: 'lead-g4' }) }));
    expect(view.actions.grant).toBe(true);
    const out = await owner.approve(view.id, { hash: view.hash, observedRevision: 'rev-1', grant: { days: 7, maxUses: 3 } });
    expect(out).toMatchObject({ kind: 'done', decision: { approval: { kind: 'once' } } });
    const grant = (await owner.grants()).find((g) => g.scope.targets?.includes('lead-g4'));
    expect(grant).toMatchObject({ operation: 'add_draft', maxUses: 3, active: true });
    await owner.revokeGrant(grant!.id);
  });
});

describe('the existing outbox', () => {
  it('is never read, drained or changed by any decision work', async () => {
    const [seed] = await h.q<{ id: string }>("INSERT INTO outbox (connector, text) VALUES ('gmail', 'pre-existing reply') RETURNING id");
    const before = JSON.stringify(await h.q('SELECT * FROM outbox ORDER BY id'));
    const view = await approved();
    await exec.settle(view.id, (await claimed(view)).token, applied);
    await owner.deny((await created()).id);
    expect(JSON.stringify(await h.q('SELECT * FROM outbox ORDER BY id'))).toBe(before);
    expect((await h.q<{ status: string }>('SELECT status FROM outbox WHERE id = $1', [seed!.id]))[0]?.status).toBe('queued');
  });
});
