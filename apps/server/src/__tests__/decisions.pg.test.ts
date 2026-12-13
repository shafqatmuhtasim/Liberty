import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import type { DecisionView, LibertyEngine, ProposalInput } from '@liberty/engine';
import { createEngine, migrate, mintDeviceAuth, pipelineTerms } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { createFollowUpHandoff } from '../decisions/follow-up';
import { createDecisionAccounts, createDecisionService, type DecisionService } from '../decisions';
import type { EffectRequest, EffectResult, Integrations, ReconcileResult } from '../integrations';
import { ensureDatabase } from '../pg-local';
import { createSettingsStore } from '../settings';

async function ownDatabase(): Promise<string> {
  const shared = new URL(inject('databaseUrl'));
  return ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_decisions_test');
}

const ACCOUNTS = {
  zitemaker: 'zitemaker:https://crm.test#agent-1',
  gmail: 'gmail:owner@liberty.test',
  discord: 'discord:bot-1',
  github: 'github:liberty-bot',
  mcp: 'mcp:https://tools.test#abc',
} as const;

const MCP_TOOLS = JSON.stringify([
  ...['money','delete','permission'].map(risk => ({tool:`review_${risk}`,risk,eligible:true,targetProperty:'project',properties:{project:{type:'string',required:true}}})),
  { tool: 'create_note', label: 'Create a note', eligible: true, targetProperty: 'project', properties: { project: { type: 'string', required: true }, text: { type: 'string', required: true, multiline: true } } },
  { tool: 'pay_invoice', label: 'Pay an invoice', eligible: true, targetProperty: 'invoice', properties: { invoice: { type: 'string', required: true } } },
]);

/** The provider side, under the test's control. Nothing here touches a network. */
const remote = {
  dispatches: [] as EffectRequest[],
  reconciles: [] as EffectRequest[],
  stage: 'qualified',
  due: null as string | null,
  drafts: [] as { id: string; status: string }[],
  activities: [] as { id: string; kind: string; occurred_at: string }[],
  verdict: 'new' as 'new' | 'existing' | 'ambiguous' | 'unknown',
  brokenAccounts: new Set<string>(),
  dispatch: (request: EffectRequest): Promise<EffectResult> => Promise.reject(new Error('Unexpected dispatch ' + request.operation)),
  reconcile: (request: EffectRequest): Promise<ReconcileResult> => Promise.resolve({ status: 'unknown', message: 'Unexpected read ' + request.operation, retrySafe: false }),
};

const receipt = (req: EffectRequest, id: string, detail: Record<string, string> = {}): EffectResult => ({
  status: 'done',
  receipt: { provider: req.provider as 'zitemaker', operation: req.operation, id, account: req.account ?? 'x', detail },
});

const integrations = {
  capabilities: () => [
    { provider: 'zitemaker', configured: true, operations: ['add_lead', 'add_draft'] },
    { provider: 'gmail', configured: true, operations: ['send_message', 'create_draft'] },
    { provider: 'discord', configured: true, operations: ['post_message'] },
    { provider: 'github', configured: true, operations: ['create_issue', 'comment_issue'] },
    { provider: 'mcp', configured: true, operations: ['create_note', 'pay_invoice', 'review_money', 'review_delete', 'review_permission'] },
  ],
  accountOf: async (provider: keyof typeof ACCOUNTS) => {
    if (remote.brokenAccounts.has(provider)) throw new Error('credential rejected');
    return ACCOUNTS[provider];
  },
  dispatch: (req: EffectRequest) => {
    remote.dispatches.push(req);
    return remote.dispatch(req);
  },
  reconcile: (req: EffectRequest) => {
    remote.reconciles.push(req);
    return remote.reconcile(req);
  },
  lookup: async () => remote.verdict,
  read: async (name: string) => {
    if (name !== 'get_lead') throw new Error(`unexpected read ${name}`);
    return { id: 'lead-1', business_name: 'Test clinic', stage: remote.stage, flagged: false, owner_id: 'o1', next_follow_up_at: remote.due, drafts: remote.drafts, activities: remote.activities };
  },
} as unknown as Integrations;

let engine: LibertyEngine;
let service: DecisionService;
let app: ReturnType<typeof createServerApp>;
let guarded: ReturnType<typeof createServerApp>;

beforeAll(async () => {
  const url = await ownDatabase();
  await migrate({ url });
  const accounts = createDecisionAccounts(integrations, { getConnectorSecret: (name) => (name === 'MCP_DECISION_TOOLS' ? MCP_TOOLS : '') });
  engine = createEngine({ url, decisions: { accounts: () => accounts.accounts(), approvalWindowMs: 60_000 } }, []);
  service = createDecisionService({ engine, integrations, accounts, quietMs: 0 });
  const deps = { engine, settings: createSettingsStore(), liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }), backendNames: ['local companion'], decisions: { service } };
  app = createServerApp(deps);
  guarded = createServerApp({ ...deps, authToken: 'secret-token' });
});
afterAll(() => engine?.close());

beforeEach(async () => {
  remote.dispatches.length = 0;
  remote.reconciles.length = 0;
  remote.stage = 'qualified';
  remote.due = null;
  remote.drafts = [];
  remote.activities = [];
  remote.verdict = 'new';
  remote.brokenAccounts.clear();
  remote.dispatch = (req) => {
    if (req.operation === 'add_draft') remote.drafts = [{ id: 'remote-1', status: 'pending' }];
    return Promise.resolve(receipt(req, 'remote-1', { status: 'pending' }));
  };
  remote.reconcile = () => Promise.resolve({ status: 'unknown', message: 'nothing found', retrySafe: false });
  // A leftover queued decision from another test must not be delivered during this one.
  const owner = engine.decisions.owner(mintDeviceAuth('cleanup' as DeviceId));
  for (const open of await owner.list({ scope: 'open', limit: 200 })) if (open.status === 'pending' || open.effect === 'none') await owner.deny(open.id);
  await service.tick();
  remote.dispatches.length = 0;
  remote.reconciles.length = 0;
});

const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'test-phone' };
const call = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });
async function post<T = Record<string, never>>(path: string, body: unknown = {}, status = 200): Promise<T> {
  const res = await call(path, { method: 'POST', body: JSON.stringify(body) });
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}
const get = async (id: string) => ((await (await call(`/api/v1/decisions/${id}`)).json()) as { decision: DecisionView }).decision;

const pipeline = { kind: 'pipeline', taint: 'clean' } as const;
const draftPayload = (extra: Record<string, unknown> = {}) => ({ lead_id: 'lead-1', kind: 'follow_up', subject: 'Quick idea', body: 'A short, useful note for you.', ...extra });

async function propose(over: Partial<ProposalInput> = {}): Promise<DecisionView> {
  const out = await service.agentPropose({ requestId: `req-${randomUUID()}`, account: ACCOUNTS.zitemaker, operation: 'add_draft', payload: draftPayload(), targetRevision: await service.revisionOf({ provider: 'zitemaker', operation: 'add_draft', target: { kind: 'lead', id: 'lead-1', revision: null }, payload: {} }), origin: pipeline, ...over });
  if (out.kind === 'refused') throw new Error(`refused ${out.why} ${out.issues.join(',')}`);
  return out.decision;
}
const approve = (view: DecisionView, status = 200) => post<{ result?: string; error?: string; decision?: DecisionView }>(`/api/v1/decisions/${view.id}/approve`, { hash: view.hash }, status);

async function valueOf<T>(result: Promise<{ ok: true; value: T } | { ok: false; why: string }>) {
  const response = await result;
  if (!response.ok) throw new Error(response.why);
  return response.value;
}

async function dueFollowUp() {
  const owner = engine.responsibilities.user(mintDeviceAuth('pc' as DeviceId));
  const worker = engine.responsibilities.worker();
  const suggested = await valueOf(owner.propose({ terms: pipelineTerms('UTC'), proposedBy: 'owner' }));
  const { id } = await valueOf(owner.accept(suggested.id));
  await valueOf(owner.checkNow(id));
  await worker.tick();
  const check = (await worker.claimChecks(100)).find(c => c.responsibilityId === id)!;
  const lead = { id: 'lead-1', business_name: 'Test clinic', next_follow_up_at: remote.due };
  await worker.completeCheck(check.id, { ok: true, read: { crm: { drafts_to_approve: 0, drafts_to_send: 0, follow_ups_due: [lead], calls_today: [] } } });
  const [item] = await owner.items({ responsibilityId: id, status: 'open' });
  const proposal = await valueOf(owner.beginFollowUp(item!.id));
  const request = { proposal, lead: { id: proposal.leadId, name: proposal.leadName }, draft: null, signal: new AbortController().signal };
  const accounts = createDecisionAccounts(integrations, { getConnectorSecret: () => '' });
  return { request, owner, id, handoff: createFollowUpHandoff(service, accounts, integrations) };
}

describe('approval, then exactly one delivery', () => {
  it('submits a current follow-up once when the owner approves it under an active agreement', async () => {
    remote.due = '2026-01-02T08:00:00Z';
    const { request, owner, handoff } = await dueFollowUp();
    const { ref } = await handoff.propose(request);
    await valueOf(owner.finishFollowUp(request.proposal.itemId, { ok: true, ref }));
    await approve(await get(ref));
    await Promise.all([service.tick(), service.tick()]);
    expect(remote.dispatches).toHaveLength(1);
    expect((await get(ref)).effect).toBe('awaiting_review');
  });

  it('freezes approved drafts on pause, requires reconciliation on resume and cancels them on end', async () => {
    remote.due = '2026-01-01T08:00:00Z';
    const { request, owner, id, handoff } = await dueFollowUp();
    const { ref } = await handoff.propose(request);
    await valueOf(owner.finishFollowUp(request.proposal.itemId, { ok: true, ref }));
    await approve(await get(ref));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect((await get(ref)).effect).toBe('none');
    await valueOf(owner.pause(id));
    await service.tick();
    await valueOf(owner.resume(id));
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    await valueOf(owner.end(id, 'Stop managing sales'));
    expect((await get(ref)).status).toBe('cancelled');
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
  });

  it('keeps a pipeline follow-up pending across retries and blocks it after a lead changes', async () => {
    const { request, handoff } = await dueFollowUp();
    for (const status of ['pending', 'approved']) {
      remote.drafts = [{ id: 'already', status }];
      await expect(handoff.propose(request)).rejects.toThrow(/already has a draft/);
    }
    remote.drafts = [];
    remote.stage = 'replied';
    await expect(handoff.propose(request)).rejects.toThrow(/latest conversation/);
    remote.stage = 'emailed';
    const first = await handoff.propose(request);
    expect(await handoff.propose(request)).toEqual(first);
    expect(await handoff.propose({ ...request, draft: { subject: 'Edited', body: 'Different text' } })).toEqual(first);
    const view = await get(first.ref);
    expect(view.status).toBe('pending');
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    remote.activities = [{ id: 'new', kind: 'reply_received', occurred_at: new Date().toISOString() }];
    expect(await approve(view, 409)).toMatchObject({ error: 'retarget' });
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
  });

  it('sends one draft once however many devices tap Approve, and leaves it awaiting review', async () => {
    const view = await propose();
    const [a, b] = await Promise.all([approve(view), approve(view)]);
    expect([a.result, b.result].sort()).toEqual(['already', 'done']);
    await service.tick();
    await service.tick();
    expect(remote.dispatches).toHaveLength(1);
    expect(remote.dispatches[0]).toMatchObject({ provider: 'zitemaker', operation: 'add_draft', account: ACCOUNTS.zitemaker, operationKey: expect.stringMatching(/^lbr_/) });
    expect(await get(view.id)).toMatchObject({ effect: 'awaiting_review', state: { label: 'Awaiting review' }, receipt: { remoteId: 'remote-1' } });
  });

  it('never delivers what was not approved, edited after approval, or denied', async () => {
    const waiting = await propose();
    const denied = await propose();
    await post(`/api/v1/decisions/${denied.id}/deny`, { hash: denied.hash });
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    expect((await get(waiting.id)).state.key).toBe('needs_decision');
    await post(`/api/v1/decisions/${waiting.id}/edit`, { hash: waiting.hash, changes: { subject: 'Edited' } });
    await approve(waiting, 409);
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
  });

  it('refuses an approval when the record changed since it was proposed', async () => {
    const view = await propose();
    remote.stage = 'won';
    expect(await approve(view, 409)).toMatchObject({ error: 'retarget' });
    expect((await get(view.id)).state.key).toBe('stale');
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
  });

  it('blocks delivery when the record changes between approval and sending', async () => {
    const view = await propose();
    await approve(view);
    remote.stage = 'won';
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    expect((await get(view.id)).state.key).toBe('stale');
  });

  it('fails closed when the target cannot be read', async () => {
    const view = await propose();
    const readable = integrations.read;
    (integrations as { read: unknown }).read = async () => {
      throw new Error('dashboard offline');
    };
    try {
      expect(await approve(view, 503)).toMatchObject({ error: 'unavailable' });
    } finally {
      (integrations as { read: unknown }).read = readable;
    }
    expect((await get(view.id)).status).toBe('pending');
  });

  it('returns an existing lead instead of creating a second one', async () => {
    const view = await propose({ operation: 'add_lead', payload: { business_name: 'Acme Dental', website: 'https://acme-dental.test' }, targetRevision: 'absent' });
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'duplicate', account: ACCOUNTS.zitemaker, existing: { id: 'lead-77', summary: 'Acme Dental (acme-dental.test), stage qualified', stage: 'qualified' } });
    await service.tick();
    await service.tick();
    expect(remote.dispatches).toHaveLength(1);
    expect(await get(view.id)).toMatchObject({ effect: 'existing', state: { key: 'existing' }, receipt: { remoteId: 'lead-77' } });
  });

  it('stops an add-lead whose prospect appeared in the CRM after it was proposed', async () => {
    const view = await propose({ operation: 'add_lead', payload: { business_name: 'Beta Dental' }, targetRevision: 'absent' });
    remote.verdict = 'existing';
    expect(await approve(view, 409)).toMatchObject({ error: 'retarget' });
  });
});

describe('ambiguous outcomes', () => {
  it('keeps a dropped response as needs-verification and never resends until the read says so', async () => {
    const view = await propose();
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'unknown', code: 'timeout', message: 'The dashboard did not answer.', retrySafe: true });
    await service.tick();
    expect(await get(view.id)).toMatchObject({ effect: 'uncertain', state: { key: 'needs_verification' } });
    await service.tick();
    expect(remote.dispatches).toHaveLength(1);
    expect(remote.reconciles.length).toBeGreaterThan(0);
    expect(await get(view.id)).toMatchObject({ effect: 'uncertain', actions: { verify: true } });
  });

  it('reconciles the draft the dashboard already accepted, as awaiting review and never sent', async () => {
    const view = await propose();
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'unknown', code: 'timeout', message: 'Dropped.', retrySafe: true });
    await service.tick();
    remote.reconcile = (req) => Promise.resolve({ status: 'applied', receipt: { provider: 'zitemaker', operation: 'add_draft', id: 'draft-5', account: req.account ?? '', detail: { status: 'pending' } } });
    const checked = await post<{ decision: DecisionView }>(`/api/v1/decisions/${view.id}/verify`);
    expect(checked.decision).toMatchObject({ effect: 'awaiting_review', receipt: { remoteId: 'draft-5' }, state: { label: 'Awaiting review' } });
    remote.drafts = [{ id: 'draft-5', status: 'approved' }];
    expect((await post<{ decision: DecisionView }>(`/api/v1/decisions/${view.id}/verify`)).decision.state.label).toBe('Approved, not yet sent');
    remote.drafts = [{ id: 'draft-5', status: 'sent' }];
    expect((await post<{ decision: DecisionView }>(`/api/v1/decisions/${view.id}/verify`)).decision.state).toMatchObject({ key: 'done', label: 'Marked sent' });
    expect(remote.dispatches).toHaveLength(1);
  });

  it('allows one retry, under the same operation key, only after the read proves nothing landed', async () => {
    const view = await propose();
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'unknown', code: 'timeout', message: 'Dropped.', retrySafe: true });
    await service.tick();
    await post(`/api/v1/decisions/${view.id}/retry`, {}, 403);
    remote.reconcile = () => Promise.resolve({ status: 'not_applied' });
    expect((await post<{ decision: DecisionView }>(`/api/v1/decisions/${view.id}/verify`)).decision).toMatchObject({ effect: 'not_applied', actions: { retry: true } });
    remote.dispatch = (req) => Promise.resolve(receipt(req, 'draft-6', { status: 'pending' }));
    await post(`/api/v1/decisions/${view.id}/retry`);
    await service.tick();
    expect(remote.dispatches).toHaveLength(2);
    expect(remote.dispatches[1]?.operationKey).toBe(remote.dispatches[0]?.operationKey);
    expect((await get(view.id)).effect).toBe('awaiting_review');
  });

  it('records a dashboard denial as a failure that cannot be retried', async () => {
    const view = await propose();
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'denied', code: 'forbidden', message: 'The dashboard agent does not have CRM write access.' });
    await service.tick();
    expect(await get(view.id)).toMatchObject({ effect: 'failed', failure: { code: 'rejected_by_dashboard', retryable: false }, actions: { retry: false } });
  });

  it('holds an operation the dashboard queued for its own approval, and follows its answer', async () => {
    const view = await propose({ operation: 'add_lead', payload: { business_name: 'Gamma Dental' }, targetRevision: 'absent' });
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'pending_approval', account: ACCOUNTS.zitemaker, approvalId: 'appr-1' });
    await service.tick();
    expect(await get(view.id)).toMatchObject({ effect: 'provider_pending', state: { key: 'provider_pending' } });
    const read = integrations.read;
    (integrations as { read: unknown }).read = async () => ({ id: 'appr-1', op: 'add_lead', status: 'rejected', decided_at: null, created_at: '2026-12-12T00:00:00Z', result: 'Not now' });
    try {
      expect((await post<{ decision: DecisionView }>(`/api/v1/decisions/${view.id}/verify`)).decision).toMatchObject({ effect: 'failed', failure: { code: 'rejected_by_dashboard' } });
    } finally {
      (integrations as { read: unknown }).read = read;
    }
  });
});

describe('standing grants over the API', () => {
  const grantBody = (over: Record<string, unknown> = {}) => ({ account: ACCOUNTS.zitemaker, operation: 'add_draft', targets: ['lead-1'], maxUses: 3, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), ...over });

  it('lets a pinned grant approve matching work, and revocation stops it while queued', async () => {
    const { grant } = await post<{ grant: { id: string } }>('/api/v1/decision-grants', grantBody(), 201);
    const covered = await propose();
    expect(covered).toMatchObject({ status: 'approved', approval: { kind: 'grant', grantId: grant.id } });
    await post(`/api/v1/decision-grants/${grant.id}/revoke`);
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    expect((await get(covered.id)).state.key).toBe('needs_decision');
    const after = await propose({ requestId: `req-${randomUUID()}` });
    expect(after.status).toBe('pending');
  });

  it('does not let a tainted proposer or a model origin ride a grant', async () => {
    const { grant } = await post<{ grant: { id: string } }>('/api/v1/decision-grants', grantBody({ targets: ['lead-1'] }), 201);
    expect((await propose({ origin: { kind: 'pipeline', taint: 'tainted' } })).status).toBe('pending');
    expect((await propose({ origin: { kind: 'liber', taint: 'clean' } })).status).toBe('pending');
    await post(`/api/v1/decision-grants/${grant.id}/revoke`);
  });

  it('refuses to grant money or a broad or unbounded scope', async () => {
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    await post('/api/v1/decision-grants', { account: ACCOUNTS.mcp, operation: 'pay_invoice', targets: ['inv-1'], expiresAt }, 403);
    await post('/api/v1/decision-grants', grantBody({ targets: ['*'] }), 422);
    await post('/api/v1/decision-grants', grantBody({ targets: [], maxUses: null }), 422);
    await post('/api/v1/decision-grants', grantBody({ expiresAt: new Date(Date.now() + 400 * 86_400_000).toISOString() }), 422);
  });
});

describe('other providers use the same checks', () => {
  const cases = [
    { name: 'gmail', account: ACCOUNTS.gmail, operation: 'send_message', payload: { to: ['prospect@acme.test'], subject: 'Hello', body: 'Hi there.' } },
    { name: 'discord', account: ACCOUNTS.discord, operation: 'post_message', payload: { channel_id: 'chan-1', content: 'Release shipped.' } },
    { name: 'github', account: ACCOUNTS.github, operation: 'create_issue', payload: { repo: 'liberty/test', title: 'Track it', body: 'Details.' } },
    { name: 'mcp', account: ACCOUNTS.mcp, operation: 'create_note', payload: { project: 'p-1', text: 'Remember this.' } },
  ] as const;

  it.each(cases)('delivers $name only after approval, with the bound account and a receipt', async ({ account, operation, payload, name }) => {
    const view = await propose({ account, operation, payload, targetRevision: undefined });
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
    await approve(view);
    remote.dispatch = (req) => Promise.resolve(receipt(req, `${name}-receipt`));
    await service.tick();
    expect(remote.dispatches).toHaveLength(1);
    expect(remote.dispatches[0]).toMatchObject({ provider: name, operation, account });
    expect(await get(view.id)).toMatchObject({ effect: 'applied', state: { key: 'done' }, receipt: { remoteId: `${name}-receipt` } });
  });

  it('refuses a send when the credential now belongs to another account', async () => {
    const view = await propose({ account: ACCOUNTS.gmail, operation: 'send_message', payload: cases[0].payload, targetRevision: undefined });
    await approve(view);
    remote.dispatch = () => Promise.resolve({ status: 'denied', code: 'account_mismatch', message: 'The connected account is not the one this decision was made for.' });
    await service.tick();
    expect(await get(view.id)).toMatchObject({ effect: 'failed', failure: { code: 'authorization', retryable: false } });
  });

  it('drops an account whose credential cannot be verified, so nothing can name it', async () => {
    remote.brokenAccounts.add('gmail');
    const accounts = createDecisionAccounts(integrations, { getConnectorSecret: () => '' });
    await accounts.refresh(AbortSignal.timeout(5_000), true);
    expect(accounts.accounts().map((a) => a.provider)).not.toContain('gmail');
    expect(accounts.accounts().find((a) => a.provider === 'mcp')?.operations).toEqual([]);
  });
});

describe('who can reach the routes', () => {
  it('needs the bearer token, and exposes no way for a page or a model to approve', async () => {
    const res = await guarded.request('/api/v1/decisions', { headers: HEADERS });
    expect(res.status).toBe(401);
    const view = await propose();
    expect((await post<{ error: string }>(`/api/v1/decisions/${view.id}/approve`, { hash: 'f'.repeat(64) }, 409)).error).toBe('changed');
    await post('/api/v1/decisions/not-a-uuid/approve', { hash: 'x' }, 400);
  });

  it('lets the owner write a draft request, which still waits for approval', async () => {
    const out = await post<{ decision: DecisionView }>('/api/v1/decisions', { requestId: `req-${randomUUID()}`, account: ACCOUNTS.zitemaker, operation: 'add_draft', payload: draftPayload() }, 201);
    expect(out.decision).toMatchObject({ status: 'pending', origin: { kind: 'owner_ui', taint: 'clean' }, target: { kind: 'lead', id: 'lead-1' } });
    expect(out.decision.target.revision).toMatch(/^lead:/);
    await service.tick();
    expect(remote.dispatches).toHaveLength(0);
  });
});

import { operations, reviewedFixtures } from './reviewed-fixtures';

describe('HTTP adapters through durable decisions', () => {
  it.each(operations)('revokes a queued grant, then approves $operation exactly once', async entry => {
    const fixture = await reviewedFixtures();
    const accounts = createDecisionAccounts(fixture.integrations, fixture.settings);
    const db = createEngine({ url: await ownDatabase(), decisions: { accounts: () => accounts.accounts() } }, []);
    let holdReconcile = entry.provider !== 'mcp';
    const wrappedIntegrations = {
      ...fixture.integrations,
      reconcile: (req: Parameters<typeof fixture.integrations.reconcile>[0]) =>
        holdReconcile
          ? Promise.resolve({ status: 'unknown' as const, message: 'Provider search lag.', retrySafe: false })
          : fixture.integrations.reconcile(req),
    };
    const decisions = createDecisionService({ engine: db, integrations: wrappedIntegrations, accounts, quietMs: 60_000 });
    const auth = mintDeviceAuth('review' as DeviceId);
    try {
      await accounts.refresh(AbortSignal.timeout(10000));
      const account = accounts.accounts().find(value => value.provider === entry.provider)!.id;
      const { operation, payload } = entry;
      const scope = 'targets' in entry ? {targets:entry.targets} : {recipients:entry.recipients};
      const grant = await decisions.createGrant(auth, { account, operation, ...scope, maxUses: 2, expiresAt:new Date(Date.now()+3600000).toISOString() });
      if (grant.kind !== 'created') throw new Error(grant.why);
      const result = await decisions.agentPropose({ account, operation, payload, requestId:randomUUID(), origin:pipeline, targetRevision:entry.provider === 'zitemaker' ? 'absent' : undefined });
      if (result.kind === 'refused') throw new Error(result.why);
      expect(result.decision.status).toBe('approved');
      await decisions.revokeGrant(auth, grant.grant.id);
      await decisions.tick();
      expect(fixture.count()).toBe(0);
      const { id, hash } = result.decision;
      await Promise.all([decisions.approve(auth,id,hash), decisions.approve(auth,id,hash)]);
      if (entry.provider !== 'mcp') fixture.drop();
      await decisions.tick();
      if (entry.provider !== 'mcp') {
        expect((await decisions.get(auth,id))?.effect).toBe('uncertain');
        holdReconcile = false;
        await decisions.verify(auth,id);
      }
      await decisions.tick();
      expect((await decisions.get(auth,id))?.effect).toBe(entry.provider === 'zitemaker' ? 'existing' : 'applied');
      expect(fixture.count()).toBe(1);
    } finally { await db.close(); await fixture.close(); }
  });
});

it.each(['money','delete','permission'])('requires fresh approval for MCP risk %s', async risk => {
  const operation = `review_${risk}`;
  const account = ACCOUNTS.mcp;
  await post('/api/v1/decision-grants', { account, operation, targets:['p-1'], expiresAt:new Date(Date.now()+3600000).toISOString() },403);
  for (const project of ['p-1','p-2']) {
    const proposal = await propose({account,operation,payload:{project},targetRevision:undefined});
    expect(proposal).toMatchObject({risk:'fresh',status:'pending',actions:{grant:false}});
    await approve(proposal);
    await service.tick();
  }
  expect(remote.dispatches).toHaveLength(2);
});
