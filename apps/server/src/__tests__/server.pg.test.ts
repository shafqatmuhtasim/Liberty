import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { AnyItem, BackendId, BlockSpec, Delta, DeviceId, ForgetReport, LedgerMessage, LockdownStatus, Outcome, Proposal, TurnEvent } from '@liberty/domain';
import { create, isMemoryTitle, MAX_REMOTE_LOCK_MS } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate, mintDeviceAuth } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend, type ModelBackend, type ModelEvent } from '@liberty/liber';
import { contract as agentsContract } from '@liberty/module-agents';
import { contract as releasesContract, seedChecklist } from '@liberty/module-releases';
import { createServerApp } from '../app';
import { type SystemStatus } from '../desktop';
import { compileInboxRules } from '../inbox-rules';
import { createMemoryExtractor } from '../memory-extractor';
import { buildManagedMirror, configureConnectorSpaces } from '../mirror';
import { seedInitialData } from '../seed';
import { createSettingsStore } from '../settings';

const WEBHOOK_SECRET = 'test-github-webhook-secret';

const url = inject('databaseUrl');
let engine: LibertyEngine;
let app: ReturnType<typeof createServerApp>;
const firstSeed: { result?: string } = {};
const backupDir = mkdtempSync(join(tmpdir(), 'liberty-backups-'));
writeFileSync(join(backupDir, 'liberty-2026-12-01.tar.age'), 'older');
writeFileSync(join(backupDir, 'liberty-2026-12-02.tar.age'), 'newest');
writeFileSync(join(backupDir, 'notes.txt'), 'not a backup');
const staticDir = mkdtempSync(join(tmpdir(), 'liberty-web-'));
const SCRIPT = `console.log(${JSON.stringify('liberty '.repeat(400))});`;
writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Liberty</title>');
mkdirSync(join(staticDir, 'assets'));
writeFileSync(join(staticDir, 'assets', 'app.js'), SCRIPT);

const REGISTERED_MODULES = [agentsContract, releasesContract] as const;
const MODULE_BLOCKS: Readonly<Record<string, BlockSpec>> = Object.fromEntries(
  REGISTERED_MODULES.flatMap((mod) => Object.entries(mod.blocks ?? {}).map(([name, spec]) => [`${mod.id}/${name}`, spec])),
);

beforeAll(async () => {
  await migrate({ url });
  await migrate({ url });
  engine = createEngine({ url }, REGISTERED_MODULES);
  firstSeed.result = await seedInitialData(engine.user(mintDeviceAuth('seed' as DeviceId)));
  await configureConnectorSpaces(engine);
  const settings = createSettingsStore({ env: { GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET } });
  const mirror = buildManagedMirror(engine, { GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET }, settings);
  app = createServerApp({
    engine,
    settings,
    liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })], moduleBlocks: MODULE_BLOCKS }),
    syncMirror: async () => {
      const res = await mirror.syncAll();
      return { synced: res.synced, summarized: res.summarized };
    },
    testConnector: (id) => mirror.testConnector(id),
    handleWebhook: async (connector, req) => {
      const res = await mirror.handleWebhook(connector, req);
      return { ingested: res.ingested, summarized: res.summarized };
    },
    connectorStatuses: () => mirror.statuses(),
    backendNames: ['local companion'],
    backupDir,
    staticDir,
    pollMs: 50,
    keepaliveMs: 150,
  });
});
afterAll(async () => {
  await engine?.close();
});

const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'test-web' };
const request = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });
async function get<T>(path: string): Promise<T> {
  const res = await request(path);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as T;
}
async function post<T>(path: string, body: unknown, status = 200): Promise<T> {
  const res = await request(path, { method: 'POST', body: JSON.stringify(body) });
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}

/** Reads a finished turn stream the way packages/client does: `event: turn` blocks of JSON. */
async function turn(path: string, body: unknown): Promise<TurnEvent[]> {
  const res = await request(path, { method: 'POST', body: JSON.stringify(body), headers: { accept: 'text/event-stream' } });
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  return (await res.text())
    .split(/\n\n/)
    .filter((block) => block.includes('event: turn'))
    .map((block) => JSON.parse(block.split('\n').find((l) => l.startsWith('data:'))!.slice(5)) as TurnEvent);
}
const companion = { stream: 'companion' } as const;
const say = (text: string) => turn('/api/v1/chat/say', { stream: companion, input: { text, via: 'typed', clientMessageId: randomUUID() } });
const of = <E extends TurnEvent['ev']>(events: readonly TurnEvent[], ev: E) => events.filter((e): e is Extract<TurnEvent, { ev: E }> => e.ev === ev);
const items = async (kind: string) => (await get<Delta>('/api/v1/changes?since=0')).upserts.flatMap((e) => (e.e === 'item' && e.v.kind === kind && e.v.lifecycle === 'live' ? [e.v] : []));
const title = (i: AnyItem) => (i.fields as { title?: string }).title;

describe('boot', () => {
  it('answers health and lets the Vite dev origin through CORS', async () => {
    expect(await get('/api/v1/health')).toMatchObject({ ok: true, quarantined: [] });
    const pre = await app.request('/api/v1/submit', { method: 'OPTIONS', headers: { origin: 'http://localhost:4174', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-liberty-device' } });
    expect(pre.headers.get('access-control-allow-origin')).toBe('http://localhost:4174');
    expect(pre.headers.get('access-control-allow-headers')).toContain('x-liberty-device');
  });

  it('seeds the founder workspace once', async () => {
    expect(firstSeed.result).toBe('seeded');
    expect(await seedInitialData(engine.user(mintDeviceAuth('seed' as DeviceId)))).toBe('skipped');
    const spaces = await items('space');
    expect(spaces.map((s) => (s.fields as { name: string }).name).sort()).toEqual(['Life', 'Minecraft', 'Startup', 'Zitemaker']);
    expect(new Set(spaces.map((s) => (s.fields as { accentHue: number }).accentHue)).size).toBe(4);
    expect(await items('task')).toHaveLength(6);
    expect((await items('habit')).map(title).sort()).toEqual(['Deep work block', 'Sleep by 11:30 PM', 'Walk outside']);
    const [plan] = await items('day_plan');
    expect((plan!.fields as { priorities: string[] }).priorities).toHaveLength(3);
    const [track] = await items('skill_track');
    expect(track?.fields).toMatchObject({ goal: 'Rust Ownership & Borrowing', phase: 'diagnosing' });
    expect((track!.fields as { graph: { subskills: unknown[] } }).graph.subskills).toHaveLength(4);
    expect((await items('learn_slots'))[0]?.fields).toMatchObject({ first: track?.id, second: null });
  });
});

describe('backups', () => {
  it('lists the newest encrypted backup and serves only real backup files', async () => {
    expect(await (await request('/api/v1/backups')).json()).toEqual({ latest: 'liberty-2026-12-02.tar.age', count: 2 });
    const file = await request('/api/v1/backups/liberty-2026-12-02.tar.age');
    expect(file.status).toBe(200);
    expect(await file.text()).toBe('newest');
    expect((await request('/api/v1/backups/notes.txt')).status).toBe(404);
    expect((await request('/api/v1/backups/liberty-2026-12-09.tar.age')).status).toBe(404);
  });
});

describe('static web app', () => {
  it('sends text files compressed to browsers that accept it, and as they are otherwise', async () => {
    const br = await app.request('/assets/app.js', { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    expect(br.headers.get('content-encoding')).toBe('br');
    expect(br.headers.get('vary')).toContain('accept-encoding');
    const packed = Buffer.from(await br.arrayBuffer());
    expect(packed.length).toBeLessThan(SCRIPT.length / 4);
    expect(brotliDecompressSync(packed).toString()).toBe(SCRIPT);

    const gz = await app.request('/assets/app.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString()).toBe(SCRIPT);

    const plain = await app.request('/assets/app.js');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe(SCRIPT);
    // Too small to be worth it.
    expect((await app.request('/', { headers: { 'accept-encoding': 'br' } })).headers.get('content-encoding')).toBeNull();
  });
});

describe('sync', () => {
  it('submits, reports changes since a version, and undoes', async () => {
    const before = (await get<Delta>('/api/v1/changes?since=0')).to;
    const op = create('task', null, { title: 'Water the plants', state: 'todo', size: 'micro', due: null, parent: null });
    const commandId = randomUUID();
    const outcome = await post<Outcome>('/api/v1/submit', { commandId, ops: [op] });
    expect(outcome.kind).toBe('committed');
    expect(await post<Outcome>('/api/v1/submit', { commandId, ops: [op] })).toEqual(outcome);

    const delta = await get<Delta>(`/api/v1/changes?since=${before}`);
    expect(delta.to).toBeGreaterThan(before);
    expect(delta.upserts.some((e) => e.e === 'item' && e.v.id === op.id)).toBe(true);

    expect((await post<Outcome>('/api/v1/undo', { targetCommandId: commandId, undoCommandId: randomUUID() })).kind).toBe('committed');
    expect((await items('task')).some((t) => t.id === op.id)).toBe(false);
  });

  it('rejects malformed requests with 400', async () => {
    await post('/api/v1/submit', { commandId: 'nope', ops: [] }, 400);
    expect((await request('/api/v1/changes?since=-1')).status).toBe(400);
    expect((await request('/api/v1/history?stream=space')).status).toBe(400);
    expect((await request('/api/v1/metrics/vibes')).status).toBe(400);
    await post('/api/v1/confirm', { do: 'lock.release' }, 400);
  });

  it('pushes a delta over SSE when a write lands, and keeps the link alive', async () => {
    const since = (await get<Delta>('/api/v1/changes?since=0')).to;
    const res = await request(`/api/v1/events?since=${since}`, { headers: { accept: 'text/event-stream' } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let seen = '';
    const until = async (pattern: RegExp) => {
      const deadline = Date.now() + 5_000;
      while (!pattern.test(seen) && Date.now() < deadline) seen += decoder.decode((await reader.read()).value ?? new Uint8Array(), { stream: true });
      return pattern.test(seen);
    };

    expect(await until(/: keepalive/)).toBe(true);
    const op = create('note', null, { title: 'SSE canary' });
    await post('/api/v1/submit', { commandId: randomUUID(), ops: [op] });
    expect(await until(/event: delta\ndata: .*SSE canary/)).toBe(true);
    const delta = JSON.parse(/event: delta\ndata: (.*)/.exec(seen)![1]!) as Delta;
    expect(delta.to).toBeGreaterThan(since);
    await reader.cancel();
  });

  it('serves metrics and history', async () => {
    const series = await get<{ metric: string; points: unknown[] }>('/api/v1/metrics/tasks_done?days=7');
    expect(series).toMatchObject({ metric: 'tasks_done' });
    expect(series.points).toHaveLength(7);
    expect((await get<{ messages: unknown[] }>('/api/v1/history?stream=companion')).messages).toBeInstanceOf(Array);
  });
});

describe('chat', () => {
  it('streams a planning turn with live steps, a rendered block and a stored reply', async () => {
    const events = await say('plan my day');
    const steps = of(events, 'step');
    expect(steps[0]).toMatchObject({ id: 'context', status: 'running' });
    expect(steps.some((s) => s.label === 'Querying your items' && s.status === 'done' && (s.detail ?? '').endsWith('rows'))).toBe(true);
    expect(of(events, 'part')[0]?.part).toMatchObject({ part: 'block', block: { type: 'priority_stack' } });
    expect(of(events, 'text').map((e) => e.delta).join('')).toContain('Ship the template gallery');
    const done = of(events, 'done')[0]!;
    expect(done.message).toMatchObject({ principal: 'assistant', label: 'assistant', interrupted: false });

    const { messages } = await get<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    expect(messages.at(-1)?.id).toBe(done.message.id);
    expect(messages.at(-2)?.parts[0]).toEqual({ part: 'text', text: 'plan my day' });
  });

  it('commits a clear request through Liber with a receipt', async () => {
    const events = await say('add a task to email the accountant in Startup by friday');
    const outcome = of(events, 'outcome')[0]?.outcome;
    expect(outcome?.kind).toBe('committed');
    expect(outcome?.kind === 'committed' && outcome.receipt.actor).toBe('assistant');
    const task = (await items('task')).find((t) => title(t) === 'Email the accountant');
    expect(task?.fields).toMatchObject({ state: 'todo' });
  });

  it('downgrades hedged wording to a proposal the user can accept', async () => {
    const before = (await items('task')).find((t) => title(t) === 'Write the investor update')!;
    const events = await say('maybe move the investor update to tomorrow');
    const outcome = of(events, 'outcome')[0]?.outcome;
    expect(outcome).toMatchObject({ kind: 'proposed', proposal: { reason: 'hedged', status: 'pending' } });
    const proposal = (outcome as { proposal: Proposal }).proposal;
    expect((await items('task')).find((t) => t.id === before.id)?.fields).toMatchObject({ due: (before.fields as { due: string }).due });
    expect((await get<Delta>('/api/v1/changes?since=0')).upserts.some((e) => e.e === 'proposal' && e.v.id === proposal.id)).toBe(true);

    expect((await post<Outcome>(`/api/v1/proposals/${proposal.id}/decide`, { accept: true })).kind).toBe('committed');
    expect((await items('task')).find((t) => t.id === before.id)?.fields).not.toMatchObject({ due: (before.fields as { due: string }).due });
  });

  it('parks captured outside material as a tainted proposal', async () => {
    const events = await turn('/api/v1/chat/capture', { stream: { stream: 'thread', threadId: randomUUID(), spaceId: null }, text: 'Rust atomics deep dive', url: 'https://example.com/atomics' });
    expect(of(events, 'outcome')[0]?.outcome).toMatchObject({ kind: 'proposed', proposal: { reason: 'tainted' } });
    expect(of(events, 'done')[0]?.message.label).toBe('external');
  });

  it('forgets a message: it leaves history and the session is cut', async () => {
    await say('note: forget me later');
    const { messages } = await get<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    const said = messages.find((m) => m.parts.some((p) => p.part === 'text' && p.text === 'note: forget me later'))!;
    const report = await post<ForgetReport>('/api/v1/forget', { kind: 'ledger', id: said.id });
    expect(report.erased).toContain(said.id);
    expect(report.cutSessions.length).toBeGreaterThan(0);
    const after = await get<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    expect(after.messages.some((m) => m.id === said.id)).toBe(false);
    const fresh = await post<{ sessionId: string }>('/api/v1/chat/clean-reset', { stream: companion });
    expect(fresh.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('lockdown', () => {
  it('turns a drafted focus lock into a live lock on confirm', async () => {
    const events = await say('lock me in for 45 minutes');
    const card = of(events, 'part')[0]?.part;
    expect(card).toMatchObject({ part: 'confirm', intent: { do: 'lock.tighten' } });
    expect(await post('/api/v1/confirm', (card as { intent: unknown }).intent)).toEqual({ applied: true });
    const status = await get<LockdownStatus>('/api/v1/lockdown/status');
    expect(status.lock).toMatchObject({ state: 'locked', preset: 'focus' });
  });

  it('caps a remote tighten at 24 hours and refuses loosening', async () => {
    const asked = new Date(Date.now() + 72 * 3_600_000).toISOString();
    const { result, status } = await post<{ result: string; status: LockdownStatus }>('/api/v1/lockdown/tighten', { edits: [{ edit: 'lock.extend', until: asked }] });
    expect(result).toBe('applied');
    const until = Date.parse(status.lock.state === 'locked' ? status.lock.until : '');
    expect(until).toBeLessThanOrEqual(Date.now() + MAX_REMOTE_LOCK_MS);
    expect(until).toBeGreaterThan(Date.now() + MAX_REMOTE_LOCK_MS - 60_000);
    expect(await get<LockdownStatus>('/api/v1/lockdown/status')).toEqual(status);

    await post('/api/v1/lockdown/tighten', { edits: [{ edit: 'lock.release' }] }, 400);
    await post('/api/v1/lockdown/tighten', { edits: [{ edit: 'lock.shorten', until: new Date().toISOString() }] }, 400);
  });
});

describe('mirror connectors & hydrated cards', () => {
  it('syncs unconfigured connectors with zero fake cards, ingests signed webhooks routed to Spaces, and suppresses forgotten cards', async () => {
    const first = await post<{ synced: number; summarized: number }>('/api/v1/mirror/sync', {});
    expect(first.synced).toBe(5);
    expect(first.summarized).toBe(0);

    const before = await get<{ cards: unknown[] }>('/api/v1/cards');
    expect(before.cards).toHaveLength(0);

    // Ingest a real signed GitHub CI failure webhook routed to a Space.
    const payload = JSON.stringify({
      action: 'completed',
      repository: { full_name: 'studio/vaultshop' },
      sender: { login: 'octocat' },
      workflow_run: {
        id: 112233,
        run_number: 12,
        name: 'checkout-e2e',
        head_branch: 'main',
        conclusion: 'failure',
        updated_at: new Date().toISOString(),
        actor: { login: 'octocat' },
      },
    });
    const sig = `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex')}`;
    const ingestRes = await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'workflow_run', 'x-hub-signature-256': sig },
      body: payload,
    });
    expect(ingestRes.status).toBe(200);

    const { cards } = await get<{
      cards: { id: string; source: string; spaceId: string | null; sender: string; subject: string; summary: string; urgency: string }[];
    }>('/api/v1/cards');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ source: 'github', urgency: 'soon' });
    expect(cards[0]?.spaceId).not.toBeNull();
    expect(cards[0]?.summary.length).toBeGreaterThan(0);
    expect(cards[0]?.summary).not.toBe('[external text]');

    // Forgetting a card removes it permanently and keeps it suppressed if the same webhook replays.
    const victim = cards[0]!;
    const report = await post<ForgetReport>('/api/v1/forget', { kind: 'card', id: victim.id });
    expect(report.alreadyGone).toBe(false);

    await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'workflow_run', 'x-hub-signature-256': sig },
      body: payload,
    });
    const after = await get<{ cards: { id: string }[] }>('/api/v1/cards');
    expect(after.cards.some((c) => c.id === victim.id)).toBe(false);
    expect(after.cards).toHaveLength(0);
  });

  it('verifies GitHub HMAC webhooks and rejects tampered signatures', async () => {
    const payload = JSON.stringify({
      action: 'completed',
      repository: { full_name: 'studio/vaultshop' },
      sender: { login: 'octocat' },
      workflow_run: {
        id: 998877,
        run_number: 404,
        name: 'deploy-prod',
        head_branch: 'main',
        conclusion: 'failure',
        updated_at: new Date().toISOString(),
        actor: { login: 'octocat' },
      },
    });
    const badRes = await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'workflow_run', 'x-hub-signature-256': 'sha256=0000' },
      body: payload,
    });
    expect(badRes.status).toBe(401);

    const sig = `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex')}`;
    const okRes = await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'workflow_run', 'x-hub-signature-256': sig },
      body: payload,
    });
    expect(okRes.status, await okRes.clone().text()).toBe(200);
    const body = (await okRes.json()) as { ok: boolean; ingested: number; summarized: number };
    expect(body).toMatchObject({ ok: true, ingested: 1, summarized: 1 });
  });
});

describe('desktop uplink, system status & bearer auth', () => {
  it('tracks live desktop agent presence, lock replicas, and downstream SSE remote_tighten', async () => {
    const sysBefore = await get<SystemStatus>('/api/v1/system');
    expect(sysBefore.ok).toBe(true);
    expect(sysBefore.connectors).toHaveLength(5);
    expect(sysBefore.liber.backends).toContain('local companion');

    // Report live Claude Code agent working via desktop upstream.
    await post('/api/v1/desktop/upstream', {
      type: 'agent',
      event: { agent: 'claude', state: 'working', summary: 'Refactoring webhook handler' },
      activity: 'coding',
    });
    const sysAgent = await get<SystemStatus>('/api/v1/system');
    expect(sysAgent.agents).toEqual(expect.arrayContaining([expect.objectContaining({ agent: 'claude', state: 'working', summary: 'Refactoring webhook handler' })]));

    // Connect a desktop downstream SSE listener and trigger a remote tighten.
    const abort = new AbortController();
    const sseRes = await app.request('/api/v1/desktop/downstream', {
      headers: { accept: 'text/event-stream', 'x-liberty-device': 'pc-windows-test' },
      signal: abort.signal,
    });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const dec = new TextDecoder();
    const firstChunk = dec.decode((await reader.read()).value);
    expect(firstChunk).toContain(': connected');

    const sysConnected = await get<SystemStatus>('/api/v1/system');
    expect(sysConnected.lockdown.guardConnected).toBe(true);
    expect(sysConnected.lockdown.guardDevice).toBe('pc-windows-test');

    const until = new Date(Date.now() + 30 * 60_000).toISOString();
    await post('/api/v1/lockdown/tighten', { edits: [{ edit: 'lock.start', preset: 'focus', until, why: 'Pipe test' }] });

    const secondChunk = dec.decode((await reader.read()).value);
    expect(secondChunk).toContain('event: downstream');
    expect(secondChunk).toContain('"type":"remote_tighten"');
    abort.abort();
    await reader.cancel().catch(() => undefined);

    // Push a lock replica upstream and verify lockdown status updates.
    await post('/api/v1/desktop/upstream', {
      type: 'lock_replica',
      status: {
        lock: { state: 'locked', preset: 'focus', startedAt: new Date().toISOString(), until, why: 'Guard confirmed' },
        gauntlet: null,
        integrity: 'ok',
        enforcers: [{ name: 'windows-guard', healthy: true }],
      },
    });
    const replica = await get<LockdownStatus>('/api/v1/lockdown/status');
    expect(replica.lock).toMatchObject({ state: 'locked', why: 'Guard confirmed' });
  });

  it('enforces optional bearer auth token while keeping health public', async () => {
    const guarded = createServerApp({
      engine,
      liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
      authToken: 'super-secret-tailscale-token',
    });
    expect((await guarded.request('/api/v1/health')).status).toBe(200);
    expect((await guarded.request('/api/v1/system')).status).toBe(401);
    expect((await guarded.request('/api/v1/system', { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    expect((await guarded.request('/api/v1/system', { headers: { authorization: 'Bearer super-secret-tailscale-token' } })).status).toBe(200);
  });

  it('persists releases/release_check items in PG18 and streams verified module blocks from Liber', async () => {
    const spaces = await items('space');
    const mc = spaces.find((s) => (s.fields as { name: string }).name === 'Minecraft')!;
    const out = await post<Outcome>('/api/v1/submit', { commandId: randomUUID(), ops: seedChecklist(mc.id as never) });
    expect(out.kind).toBe('committed');
    expect(await items('releases/release_check')).toHaveLength(12);

    const relEvents = await say('open the plugin release checklist');
    expect(of(relEvents, 'part').some((p) => p.part.part === 'block' && p.part.block.type === 'releases/checklist')).toBe(true);

    const waitEvents = await say('what can I do while my agent is working?');
    expect(of(waitEvents, 'part').some((p) => p.part.part === 'block' && p.part.block.type === 'agents/queue')).toBe(true);
  });

  it('persists AI settings with masked keys, persona preferences, inbox rules, and lockdown config', async () => {
    const initial = await get<{ ai: { provider: string; anthropic: { hasApiKey: boolean } }; persona: { preset: string } }>('/api/v1/settings');
    expect(initial.persona.preset).toBe('cofounder');

    const updatedRes = await request('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify({
        ai: { provider: 'anthropic', anthropic: { model: 'claude-sonnet-4-20250514', apiKey: 'sk-ant-secret-9876' } },
        persona: { preset: 'socratic', tone: 'Ruthlessly clear Socratic mentor.' },
      }),
    });
    expect(updatedRes.status).toBe(200);
    const updated = (await updatedRes.json()) as {
      ai: { provider: string; anthropic: { hasApiKey: boolean; apiKeyPreview: string } };
      persona: { preset: string; tone: string };
    };
    expect(updated.ai.provider).toBe('anthropic');
    expect(updated.ai.anthropic.hasApiKey).toBe(true);
    expect(updated.ai.anthropic.apiKeyPreview).toBe('••••9876');
    expect(JSON.stringify(updated)).not.toContain('sk-ant-secret-9876');
    expect(updated.persona.tone).toBe('Ruthlessly clear Socratic mentor.');

    const rules = await get<{ rules: { id: string }[] }>('/api/v1/inbox/rules');
    expect(rules.rules.length).toBeGreaterThanOrEqual(4);

    const lockCfg = await get<{ presets: { id: string }[]; schedules: { id: string }[] }>('/api/v1/lockdown/config');
    expect(lockCfg.presets.map((p) => p.id)).toContain('focus');
    expect(lockCfg.schedules.length).toBeGreaterThanOrEqual(1);

    const ctxTurn = await turn('/api/v1/chat/say', {
      stream: companion,
      input: { text: 'quiz me on lifetimes', via: 'typed', clientMessageId: randomUUID() },
      context: { room: 'learn', subskillName: 'Lifetimes' },
    });
    const text = of(ctxTurn, 'text').map((e) => e.delta).join('');
    expect(text).toContain('Socratic check — Lifetimes');
  });

  it('re-scores live inbox cards deterministically when triage rules change', async () => {
    expect(compileInboxRules([], 'github' as never)).toEqual([]);
    // The prior GitHub webhook test ingested deploy-prod failure card in PG18.
    const putRes = await request('/api/v1/inbox/rules', {
      method: 'PUT',
      body: JSON.stringify({
        rules: [
          {
            id: 'rule-deploy-now',
            name: 'Deploy keyword rule',
            urgency: 'now',
            matchType: 'keyword',
            value: 'deploy-prod',
            connector: 'github',
            enabled: true,
          },
        ],
      }),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { rescored: { checked: number; updated: number } };
    expect(putBody.rescored.checked).toBeGreaterThan(0);

    const { cards } = await get<{ cards: { subject: string; urgency: string; rule: string | null }[] }>('/api/v1/cards');
    const deployCard = cards.find((c) => c.subject.includes('deploy-prod'));
    expect(deployCard).toMatchObject({ urgency: 'now', rule: 'Deploy keyword rule' });

    // Disabling the rule immediately drops the card back to FYI.
    await request('/api/v1/inbox/rules', {
      method: 'PUT',
      body: JSON.stringify({
        rules: [
          {
            id: 'rule-deploy-now',
            name: 'Deploy keyword rule',
            urgency: 'now',
            matchType: 'keyword',
            value: 'deploy-prod',
            connector: 'github',
            enabled: false,
          },
        ],
      }),
    });
    const after = await get<{ cards: { subject: string; urgency: string; rule: string | null }[] }>('/api/v1/cards');
    expect(after.cards.find((c) => c.subject.includes('deploy-prod'))).toMatchObject({ urgency: 'fyi', rule: null });
  });

  it('stores masked connector credentials, reports honest unconfigured state, and never leaks raw secrets', async () => {
    const before = await get<{ connectors: { id: string; mode: string; fields: { key: string; hasValue: boolean }[] }[] }>('/api/v1/connectors/config');
    expect(before.connectors.map((entry) => entry.id)).toEqual(expect.arrayContaining(['github', 'gmail', 'gcal', 'discord', 'zitemaker', 'zitemaker-crm', 'mcp']));
    expect(before.connectors.find((c) => c.id === 'github')?.mode).toBe('starter');

    const starterTest = await post<{ ok: boolean; mode: string }>('/api/v1/connectors/github/test', {});
    expect(starterTest).toMatchObject({ ok: false, mode: 'starter' });

    const savedRes = await request('/api/v1/connectors/config', {
      method: 'PUT',
      body: JSON.stringify({ values: { GITHUB_TOKEN: 'ghp_super_secret_token_4242' } }),
    });
    expect(savedRes.status).toBe(200);
    const savedText = await savedRes.clone().text();
    expect(savedText).not.toContain('ghp_super_secret_token_4242');
    expect(savedText).toContain('••••4242');
    const saved = (await savedRes.json()) as { connectors: { id: string; mode: string }[] };
    expect(saved.connectors.find((c) => c.id === 'github')?.mode).toBe('live');

    // Clear token again so subsequent tests stay deterministic.
    await request('/api/v1/connectors/config', { method: 'PUT', body: JSON.stringify({ values: { GITHUB_TOKEN: '' } }) });
  });

  it('auto-arms scheduled Lockdown windows, tracks broken_out early releases, and serves live daily briefs', async () => {
    const fixedNow = new Date('2026-12-09T10:00:00'); // Local Wednesday 10:00
    const schedSettings = createSettingsStore();
    schedSettings.setLockdownConfig({
      schedules: [
        { id: 'sched-wed', name: 'Morning Sprint', presetId: 'focus', days: ['Wed'], startTime: '09:00', endTime: '12:00', enabled: true },
      ],
    });
    const schedApp = createServerApp({
      engine,
      settings: schedSettings,
      liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
      now: () => fixedNow,
    });
    const req = (path: string, init: RequestInit = {}) =>
      schedApp.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });

    const tick1 = (await (await req('/api/v1/lockdown/scheduler/tick', { method: 'POST', body: '{}' })).json()) as {
      armed: boolean;
      scheduleName: string | null;
      lockdown: LockdownStatus;
    };
    expect(tick1.armed).toBe(true);
    expect(tick1.scheduleName).toBe('Morning Sprint');
    expect(tick1.lockdown.lock.state).toBe('locked');

    // Release via simulated gauntlet and verify broken_out outcome + no re-arming loop on the same occurrence.
    const rel = await req('/api/v1/lockdown/release', { method: 'POST', body: JSON.stringify({ confirmGauntlet: true, reason: 'Emergency deploy' }) });
    expect(rel.status).toBe(200);
    const cfg = (await (await req('/api/v1/lockdown/config')).json()) as { history: { outcome: string; source?: string }[] };
    expect(cfg.history[0]).toMatchObject({ outcome: 'broken_out', source: 'schedule' });

    const tick2 = (await (await req('/api/v1/lockdown/scheduler/tick', { method: 'POST', body: '{}' })).json()) as { armed: boolean };
    expect(tick2.armed).toBe(false);

    // Relay mode strictly refuses remote release.
    const relayApp = createServerApp({
      engine,
      liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
      lockdown: 'relay',
    });
    const relayRelease = await relayApp.request('/api/v1/lockdown/release', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ confirmGauntlet: true }),
    });
    expect(relayRelease.status).toBe(403);

    // Daily brief aggregates real live tasks, inbox metadata, learn frontier, and lockdown counts.
    const brief = (await (await req('/api/v1/brief?kind=morning')).json()) as {
      kind: string;
      headline: string;
      priorities: unknown[];
      lockdown: { brokenOut7d: number };
      learn: { activeTrackGoal: string | null };
    };
    expect(brief.kind).toBe('morning');
    expect(brief.headline.length).toBeGreaterThan(10);
    expect(brief.priorities.length).toBeGreaterThan(0);
    expect(brief.lockdown.brokenOut7d).toBeGreaterThanOrEqual(1);
    expect(brief.learn.activeTrackGoal).toBe('Rust Ownership & Borrowing');
  });

  it('runs the full 4-station PC Lockdown gauntlet with personalized roasts and resets workspace cleanly', async () => {
    const gSettings = createSettingsStore();
    const gApp = createServerApp({
      engine,
      settings: gSettings,
      liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
      gauntletConfig: { cooldownSec: 0, roastSec: 0, holdSec: 0, confession: 'I quit early.' },
    });
    const req = (path: string, init: RequestInit = {}) =>
      gApp.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });

    const until = new Date(Date.now() + 60 * 60_000).toISOString();
    await req('/api/v1/lockdown/tighten', {
      method: 'POST',
      body: JSON.stringify({ edits: [{ edit: 'lock.start', preset: 'focus', until, why: 'Ship v1 checkout' }] }),
    });

    // 1. Start gauntlet -> cooldown
    const s1 = (await (await req('/api/v1/lockdown/gauntlet/start', { method: 'POST', body: '{}' })).json()) as LockdownStatus;
    expect(s1.gauntlet?.stage.stage).toBe('cooldown');
    const attempt = s1.gauntlet!.attempt;

    // 2. Cooldown -> confession
    const s2 = (await (
      await req('/api/v1/lockdown/gauntlet/step', { method: 'POST', body: JSON.stringify({ attempt, input: { in: 'next' } }) })
    ).json()) as LockdownStatus;
    expect(s2.gauntlet?.stage.stage).toBe('confession');

    // Type exact confession char by char
    for (const ch of 'I quit early.') {
      await req('/api/v1/lockdown/gauntlet/step', { method: 'POST', body: JSON.stringify({ attempt, input: { in: 'type', append: ch } }) });
    }

    // 3. Confession -> roast (personalized with real promise)
    const s3 = (await (
      await req('/api/v1/lockdown/gauntlet/step', { method: 'POST', body: JSON.stringify({ attempt, input: { in: 'next' } }) })
    ).json()) as LockdownStatus;
    expect(s3.gauntlet?.stage.stage).toBe('roast');
    if (s3.gauntlet?.stage.stage === 'roast') {
      expect(s3.gauntlet.stage.lines.join(' ')).toContain('Ship v1 checkout');
    }

    // 4. Roast -> shame_hold -> release + broken_out recorded
    const s4 = (await (
      await req('/api/v1/lockdown/gauntlet/step', { method: 'POST', body: JSON.stringify({ attempt, input: { in: 'next' } }) })
    ).json()) as LockdownStatus;
    expect(s4.gauntlet?.stage.stage).toBe('shame_hold');

    const s5 = (await (
      await req('/api/v1/lockdown/gauntlet/step', { method: 'POST', body: JSON.stringify({ attempt, input: { in: 'hold', down: true } }) })
    ).json()) as LockdownStatus;
    expect(s5.lock.state).toBe('open');
    expect(s5.gauntlet).toBeNull();
    expect(gSettings.getLockdownConfig().history[0]?.outcome).toBe('broken_out');

    // Workspace reset wipes all items and forces clients to receive reset: true
    const resetRes = await req('/api/v1/workspace/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    expect(resetRes.status).toBe(200);
    const deltaAfter = (await (await req('/api/v1/changes?since=0')).json()) as Delta;
    expect(deltaAfter.reset).toBe(true);
    expect(deltaAfter.upserts).toMatchObject([{ e: 'thread', v: { key: 'companion', unread: 0, lastAt: null } }]);
    expect(gSettings.getLockdownConfig().history).toEqual([]);
  });

  it('exposes the live agy model catalog and switches active model and thoughtLevel cleanly', async () => {
    const mSettings = createSettingsStore();
    const mApp = createServerApp({
      engine,
      settings: mSettings,
      liber: createLiber({ open: (t) => engine.liber(t), backends: mSettings.backends(), resolveBackends: () => mSettings.backends() }),
    });
    const req = (path: string, init: RequestInit = {}) =>
      mApp.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });

    const before = (await (await req('/api/v1/settings')).json()) as {
      ai: { agyAcp: { model: string; thoughtLevel: string } };
      environment: { agyModels: readonly { id: string; name: string }[] };
    };
    expect(before.environment.agyModels.length).toBeGreaterThanOrEqual(5);
    expect(before.environment.agyModels.some((m) => m.id === 'claude-opus-5-5')).toBe(true);

    const switched = (await (
      await req('/api/v1/settings', {
        method: 'PUT',
        body: JSON.stringify({ ai: { agyAcp: { model: 'claude-opus-5-5', thoughtLevel: 'medium' } } }),
      })
    ).json()) as {
      ai: { agyAcp: { model: string; thoughtLevel: string } };
      environment: { activeBackends: readonly string[] };
    };
    expect(switched.ai.agyAcp.model).toBe('claude-opus-5-5');
    expect(switched.ai.agyAcp.thoughtLevel).toBe('medium');
  });

  it('auto-extracts durable memories after chat turns in PG18 and respects persona.autoMemory', async () => {
    const aSettings = createSettingsStore();
    let extractReply = JSON.stringify({
      ops: [{ action: 'create', topic: 'Agency', body: 'Runs Zitemaker, an AI web dev agency.' }],
    });
    const fakeLlm: ModelBackend = {
      id: 'fake-extractor' as BackendId,
      trainingFree: true,
      async available() {
        return true;
      },
      async *run(): AsyncIterable<ModelEvent> {
        yield { ev: 'text', delta: extractReply };
        yield { ev: 'end' };
      },
    };
    const extractor = createMemoryExtractor({
      backends: () => [fakeLlm],
      isEnabled: () => aSettings.get().persona.autoMemory,
      delayMs: 0,
    });
    const aApp = createServerApp({
      engine,
      settings: aSettings,
      liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })], moduleBlocks: MODULE_BLOCKS }),
      memoryExtractor: extractor,
    });
    const req = (path: string, init: RequestInit = {}) =>
      aApp.request(path, { ...init, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });

    const initialSettings = (await (await req('/api/v1/settings')).json()) as { persona: { autoMemory: boolean } };
    expect(initialSettings.persona.autoMemory).toBe(true);

    // 1. User reveals a durable fact in chat; local companion does not save a memory -> background extractor saves it.
    const sayRes = await req('/api/v1/chat/say', {
      method: 'POST',
      headers: { accept: 'text/event-stream' },
      body: JSON.stringify({
        stream: companion,
        input: { text: 'I run an AI web dev agency called Zitemaker.', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(sayRes.status).toBe(200);
    await sayRes.text();
    await extractor.flush();

    const delta1 = (await (await req('/api/v1/changes?since=0')).json()) as Delta;
    const memories1 = delta1.upserts.flatMap((u) =>
      u.e === 'item' && u.v.kind === 'note' && u.v.lifecycle === 'live' && isMemoryTitle(u.v.fields.title) ? [u.v] : [],
    );
    expect(memories1.some((m) => m.fields.title === 'Memory · Agency' && m.body.includes('Zitemaker'))).toBe(true);

    // 2. Toggle autoMemory off -> subsequent turns do NOT create new memories.
    const toggled = (await (
      await req('/api/v1/settings', { method: 'PUT', body: JSON.stringify({ persona: { autoMemory: false } }) })
    ).json()) as { persona: { autoMemory: boolean } };
    expect(toggled.persona.autoMemory).toBe(false);

    extractReply = JSON.stringify({
      ops: [{ action: 'create', topic: 'ShouldNotSave', body: 'Must be ignored when autoMemory is off.' }],
    });
    const sayRes2 = await req('/api/v1/chat/say', {
      method: 'POST',
      headers: { accept: 'text/event-stream' },
      body: JSON.stringify({
        stream: companion,
        input: { text: 'Remember I live in Dhaka and prefer working late at night.', via: 'typed', clientMessageId: randomUUID() },
      }),
    });
    expect(sayRes2.status).toBe(200);
    await sayRes2.text();
    await extractor.flush();

    const delta2 = (await (await req('/api/v1/changes?since=0')).json()) as Delta;
    const memories2 = delta2.upserts.flatMap((u) =>
      u.e === 'item' && u.v.kind === 'note' && u.v.lifecycle === 'live' && isMemoryTitle(u.v.fields.title) ? [u.v] : [],
    );
    expect(memories2.some((m) => m.fields.title === 'Memory · ShouldNotSave')).toBe(false);
  });
});

describe('durable confirm and skip resolution', () => {
  it('makes confirmed actions idempotent across retries and persists skipped dispositions across reload', async () => {
    const confirmEvents = await say('lock me in for 45 minutes');
    const confirmMsg = of(confirmEvents, 'done')[0]?.message;
    expect(confirmMsg).toBeDefined();
    const confirmPart = confirmMsg!.parts[0];
    expect(confirmPart).toMatchObject({ part: 'confirm', intent: { do: 'lock.tighten' } });

    const confirmRef = { ledgerId: confirmMsg!.id, partIndex: 0 };
    const first = await post<{ applied: boolean; status: string; alreadyResolved: boolean }>('/api/v1/confirm', {
      intent: (confirmPart as { intent: unknown }).intent,
      confirmRef,
      summary: 'Locked for 45m',
    });
    expect(first).toEqual({ applied: true, status: 'confirmed', alreadyResolved: false });
    const statusAfterFirst = await get<LockdownStatus>('/api/v1/lockdown/status');
    expect(statusAfterFirst.lock.state).toBe('locked');
    const firstUntil = statusAfterFirst.lock.state === 'locked' ? statusAfterFirst.lock.until : '';

    // Retrying with the same confirmRef must be idempotent and never repeat the lock extension.
    const second = await post<{ applied: boolean; status: string; alreadyResolved: boolean }>('/api/v1/confirm', {
      intent: {
        do: 'lock.tighten',
        edits: [{ edit: 'lock.extend', until: new Date(Date.now() + 2 * 3_600_000).toISOString() }],
      },
      confirmRef,
      summary: 'Duplicate retry',
    });
    expect(second).toEqual({ applied: true, status: 'confirmed', alreadyResolved: true });
    const statusAfterSecond = await get<LockdownStatus>('/api/v1/lockdown/status');
    expect(statusAfterSecond.lock.state === 'locked' ? statusAfterSecond.lock.until : '').toBe(firstUntil);

    const histAfterConfirm = await get<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    const confirmedRow = histAfterConfirm.messages.find((m) => m.id === confirmMsg!.id);
    expect(confirmedRow?.parts[0]).toMatchObject({
      part: 'confirm',
      status: 'confirmed',
      summary: 'Locked for 45m',
    });
    expect((confirmedRow?.parts[0] as { resolvedAt?: string } | undefined)?.resolvedAt).toBeTruthy();

    // Verify durable skip persists across reload and blocks subsequent confirm on that card.
    const skipEvents = await say('lock me in for 45 minutes');
    const skipMsg = of(skipEvents, 'done')[0]?.message;
    expect(skipMsg).toBeDefined();
    const skipRef = { ledgerId: skipMsg!.id, partIndex: 0 };

    const skipped = await post<{ skipped: boolean; status: string; alreadyResolved: boolean }>('/api/v1/confirm/skip', {
      confirmRef: skipRef,
      summary: 'Dismissed by owner',
    });
    expect(skipped).toEqual({ skipped: true, status: 'skipped', alreadyResolved: false });

    const skippedRetry = await post<{ skipped: boolean; status: string; alreadyResolved: boolean }>('/api/v1/confirm/skip', {
      confirmRef: skipRef,
      summary: 'Ignored second skip',
    });
    expect(skippedRetry).toEqual({ skipped: true, status: 'skipped', alreadyResolved: true });

    const histAfterSkip = await get<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    const skippedRow = histAfterSkip.messages.find((m) => m.id === skipMsg!.id);
    expect(skippedRow?.parts[0]).toMatchObject({
      part: 'confirm',
      status: 'skipped',
      summary: 'Dismissed by owner',
    });

    const confirmAfterSkip = await post<{ why: string; issues: string[] }>('/api/v1/confirm', {
      intent: {
        do: 'lock.tighten',
        edits: [{ edit: 'lock.extend', until: new Date(Date.now() + 3 * 3_600_000).toISOString() }],
      },
      confirmRef: skipRef,
    });
    expect(confirmAfterSkip.why).toBe('invalid');
    const statusAfterSkippedConfirm = await get<LockdownStatus>('/api/v1/lockdown/status');
    expect(statusAfterSkippedConfirm.lock.state === 'locked' ? statusAfterSkippedConfirm.lock.until : '').toBe(firstUntil);
  });
});


it('persists search overrides without exposing API keys or storing environment defaults', async () => {
  const filePath = join(mkdtempSync(join(tmpdir(), 'liberty-search-')), 'settings.json');
  const store = createSettingsStore({ filePath, env: { LIBERTY_SERPER_API_KEY: 'from-env' } });
  const masked = store.updateSettings({ search: { tavilyApiKey: 'fixture-key' } });
  expect(JSON.stringify(masked)).not.toContain('fixture-key');
  store.updateSettings({ search: masked.search });
  expect(createSettingsStore({ filePath, env: {} }).get().search).toMatchObject({ tavilyApiKey: 'fixture-key', serperApiKey: '' });
  const response = await request('/api/v1/research/search/test', { method: 'POST', body: JSON.stringify({provider:'invalid'}) });
  expect(response.status).toBe(400);
});
