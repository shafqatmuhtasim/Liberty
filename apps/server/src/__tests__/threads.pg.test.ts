import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Delta, LedgerMessage, TemporaryEvent, ThreadSummary, TurnEvent } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, migrate } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend, type ModelBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { ensureDatabase } from '../pg-local';
import { createSettingsStore } from '../settings';

let engine: LibertyEngine;
let app: ReturnType<typeof createServerApp>;

beforeAll(async () => {
  const shared = new URL(inject('databaseUrl'));
  const url = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_threads_test');
  await migrate({ url });
  engine = createEngine({ url }, []);
  const local = createLocalCompanionBackend({ paceMs: 0 });
  const settings = Object.assign(createSettingsStore({ env: {} }), {
    backends: () => [local] as [ModelBackend],
  });
  app = createServerApp({
    engine,
    settings,
    liber: createLiber({ open: (t) => engine.liber(t), backends: [local] }),
    pollMs: 50,
    keepaliveMs: 150,
  });
});
afterAll(async () => {
  await engine?.close();
});

const HEADERS = { 'content-type': 'application/json', 'x-liberty-device': 'test-web' };
const call = (path: string, method = 'GET', body?: unknown) =>
  app.request(path, { method, headers: HEADERS, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function json<T>(path: string, method = 'GET', body?: unknown, status = 200): Promise<T> {
  const res = await call(path, method, body);
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
}

const sse = async <T>(path: string, body: unknown): Promise<T[]> => {
  const res = await call(path, 'POST', body);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  return (await res.text())
    .split(/\n\n/)
    .filter((block) => block.includes('data:'))
    .map((block) => JSON.parse(block.split('\n').find((l) => l.startsWith('data:'))!.slice(5)) as T);
};

const say = (stream: unknown, text: string, mode?: 'plan') =>
  sse<TurnEvent>('/api/v1/chat/say', { stream, input: { text, via: 'typed', clientMessageId: randomUUID(), ...(mode ? { mode } : {}) } });
const doneOf = (events: readonly TurnEvent[]): LedgerMessage => {
  const done = events.find((e): e is Extract<TurnEvent, { ev: 'done' }> => e.ev === 'done');
  if (!done) throw new Error(`no reply: ${JSON.stringify(events)}`);
  return done.message;
};
const registry = async () => (await json<{ threads: ThreadSummary[] }>('/api/v1/threads')).threads;
const newThread = (title: string) => ({ id: randomUUID(), title, spaceId: null });

describe('the thread routes', () => {
  it('creates once, renames, pins, archives and deletes, and tells the change feed', async () => {
    const req = newThread('  Pricing   review ');
    const { thread } = await json<{ thread: ThreadSummary }>('/api/v1/threads', 'POST', req);
    expect(thread).toMatchObject({ key: `thread:${req.id}`, title: 'Pricing review' });
    expect((await json<{ thread: ThreadSummary }>('/api/v1/threads', 'POST', { ...req, title: 'Other' })).thread.key).toBe(thread.key);

    const patched = await json<{ thread: ThreadSummary }>(`/api/v1/threads/${encodeURIComponent(thread.key)}`, 'PATCH', { title: 'Pricing', pinned: true });
    expect(patched.thread).toMatchObject({ title: 'Pricing', pinned: true });
    expect((await registry()).map((t) => t.key)).toContain(thread.key);

    const delta = await json<Delta>('/api/v1/changes?since=0');
    expect(delta.upserts.some((u) => u.e === 'thread' && u.v.key === thread.key)).toBe(true);

    await json(`/api/v1/threads/${encodeURIComponent(thread.key)}`, 'DELETE');
    expect((await registry()).map((t) => t.key)).not.toContain(thread.key);
  });

  it('refuses a bad key, an empty patch and Main chat archiving with a 400', async () => {
    expect((await call('/api/v1/threads/nonsense', 'PATCH', { pinned: true })).status).toBe(400);
    expect((await call('/api/v1/threads/thread%3Anot-a-uuid', 'PATCH', { pinned: true })).status).toBe(400);
    const made = await json<{ thread: ThreadSummary }>('/api/v1/threads', 'POST', newThread('Empty'));
    expect((await call(`/api/v1/threads/${encodeURIComponent(made.thread.key)}`, 'PATCH', {})).status).toBe(400);
    expect((await call('/api/v1/threads/companion', 'PATCH', { archived: true })).status).toBe(400);
    expect((await call('/api/v1/threads', 'POST', { title: 'No id' })).status).toBe(400);
  });

  it('splits chosen messages into a thread that links back, and recalls a saved decision', async () => {
    const reply = doneOf(await say({ stream: 'companion' }, 'we agreed the pricing is fixed per project'));
    const history = await json<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    const mine = history.messages.find((m) => m.principal === 'user' && JSON.stringify(m.parts).includes('pricing is fixed'));
    expect(mine).toBeDefined();
    const split = { id: randomUUID(), title: 'Pricing', from: { stream: 'companion' }, mode: 'selected', ledgerIds: [mine!.id, reply.id] };
    const { thread } = await json<{ thread: ThreadSummary }>('/api/v1/threads/split', 'POST', split);
    expect(thread).toMatchObject({ origin: 'split', parentKey: 'companion' });
    expect((await json<{ thread: ThreadSummary }>('/api/v1/threads/split', 'POST', split)).thread.key).toBe(thread.key);

    const copy = await json<{ messages: LedgerMessage[] }>(`/api/v1/history?stream=thread&threadId=${thread.key.slice(7)}`);
    expect(copy.messages).toHaveLength(2);

    const decision = { id: randomUUID(), stream: { stream: 'companion' }, title: 'Fixed pricing', body: 'Charge a fixed price per project.', sources: [mine!.id] };
    await json('/api/v1/threads/decisions', 'POST', decision);
    const found = await json<{ hits: { kind: string }[] }>('/api/v1/recall?q=fixed+pricing+project');
    expect(found.hits.some((h) => h.kind === 'decision')).toBe(true);
    await json(`/api/v1/threads/decisions/${decision.id}`, 'DELETE');
    expect((await json<{ hits: { kind: string }[] }>('/api/v1/recall?q=fixed+pricing+project')).hits.some((h) => h.kind === 'decision')).toBe(false);
  });
});

describe('plan mode and Start', () => {
  it('answers in Plan mode, then starts the plan exactly once', async () => {
    const stream = { stream: 'companion' } as const;
    const plan = doneOf(await say(stream, 'plan how I should price the audit', 'plan'));
    const planOf = async () => (await json<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion')).messages.find((m) => m.id === plan.id)?.plan;
    expect(await planOf()).toBe('open');
    const first = await sse<TurnEvent>('/api/v1/chat/start', { stream, plan: plan.id });
    expect(first.some((e) => e.ev === 'done')).toBe(true);
    expect(await planOf()).toBe('started');
    const second = await json<{ started: boolean }>('/api/v1/chat/start', 'POST', { stream, plan: plan.id });
    expect(second).toEqual({ started: false });
  });

  it('refuses Start for a reply that was not a plan', async () => {
    const stream = { stream: 'companion' } as const;
    const reply = doneOf(await say(stream, 'just chatting here'));
    expect((await call('/api/v1/chat/start', 'POST', { stream, plan: reply.id })).status).toBe(400);
    expect((await call('/api/v1/chat/say', 'POST', { stream, input: { text: 'x', clientMessageId: randomUUID(), mode: 'sudo' } })).status).toBe(400);
  });
});

describe('temporary chat', () => {
  const PHRASE = `zephyrquokka${randomUUID().slice(0, 8)}`;

  it('replies without storing a line, a title or a search entry', async () => {
    const events = await sse<TemporaryEvent>('/api/v1/chat/temporary', { lines: [{ role: 'user', text: `hello, my secret word is ${PHRASE}` }] });
    expect(events.at(-1)).toEqual({ ev: 'done' });
    expect(events.some((e) => e.ev === 'text')).toBe(true);

    expect((await json<{ hits: unknown[] }>(`/api/v1/recall?q=${PHRASE}`)).hits).toEqual([]);
    const main = await json<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    expect(JSON.stringify(main.messages)).not.toContain(PHRASE);
    expect(JSON.stringify(await registry())).not.toContain(PHRASE);
  });

  it('keeps only the lines the owner picks, in a conversation they choose', async () => {
    const kept = `kept-${randomUUID().slice(0, 8)}`;
    await json('/api/v1/chat/keep', 'POST', { stream: { stream: 'companion' }, lines: [kept] });
    const main = await json<{ messages: LedgerMessage[] }>('/api/v1/history?stream=companion');
    expect(JSON.stringify(main.messages)).toContain(kept);
    expect(JSON.stringify(main.messages)).not.toContain(PHRASE);
    expect((await call('/api/v1/chat/keep', 'POST', { stream: { stream: 'companion' }, lines: [] })).status).toBe(400);
  });

  it('refuses a chat whose last line is not the owner’s', async () => {
    const bad = [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' }];
    expect((await call('/api/v1/chat/temporary', 'POST', { lines: bad })).status).toBe(400);
    expect((await call('/api/v1/chat/temporary', 'POST', { lines: [] })).status).toBe(400);
  });
});
