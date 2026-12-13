import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, createJobOutputStore, migrate } from '@liberty/engine';
import { createLiber, createLocalCompanionBackend } from '@liberty/liber';
import { createServerApp } from '../app';
import { CapacityPause } from '../operator/capacity';
import type { OperatorCapacity } from '../operator/capacity';
import { ensureDatabase } from '../pg-local';
import { createSettingsStore } from '../settings';

const analyze = vi.fn<(instruction: string, material: string, signal: AbortSignal) => Promise<string>>();
let engine: LibertyEngine;
let app: ReturnType<typeof createServerApp>;

beforeAll(async () => {
  const shared = new URL(inject('databaseUrl'));
  const url = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_artifacts_test');
  await migrate({ url });
  engine = createEngine({ url, jobOutputs: createJobOutputStore() }, []);
  app = createServerApp({
    engine,
    settings: createSettingsStore(),
    liber: createLiber({ open: (t) => engine.liber(t), backends: [createLocalCompanionBackend({ paceMs: 0 })] }),
    backendNames: ['local companion'],
    artifacts: engine.artifacts,
    capacity: { analyze } as unknown as OperatorCapacity,
  });
});
afterAll(async () => {
  await engine?.close();
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method,
    headers: { 'x-liberty-device': 'web', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async <T = Record<string, any>>(res: Response): Promise<T> => (await res.json()) as T;

async function make(title: string, body: string, kind = 'document') {
  const res = await call('POST', '/api/v1/artifacts', { kind, title, body, stream: { stream: 'companion' } });
  expect(res.status).toBe(200);
  return (await json(res)).artifact;
}

describe('artifact routes', () => {
  it('creates, reads, lists and links by id', async () => {
    const a = await make('Pricing calculator', '<html><body>calc</body></html>', 'prototype');
    expect(a).toMatchObject({ kind: 'prototype', headRev: 1, origin: 'user', label: 'user', link: `?room=liber&panel=library&artifact=${a.id}` });
    expect((await json(await call('GET', `/api/v1/artifacts/${a.id}`))).artifact.body).toContain('calc');
    const list = await json(await call('GET', '/api/v1/artifacts?q=pricing&kind=prototype'));
    expect(list.items.map((i: { id: string }) => i.id)).toContain(a.id);
    expect((await call('GET', '/api/v1/artifacts/not-a-uuid')).status).toBe(400);
  });

  it('answers a stale edit with the current head and never overwrites', async () => {
    const a = await make('Notes', 'one');
    const first = await call('PUT', `/api/v1/artifacts/${a.id}`, { expectedRev: 1, title: 'Notes', body: 'two' });
    expect(first.status).toBe(200);
    const stale = await call('PUT', `/api/v1/artifacts/${a.id}`, { expectedRev: 1, title: 'Notes', body: 'three' });
    expect(stale.status).toBe(409);
    expect(await json(stale)).toMatchObject({ error: 'conflict', headRev: 2, head: { body: 'two' } });
  });

  it('restores an earlier revision as a new head', async () => {
    const a = await make('History', 'v1');
    await call('PUT', `/api/v1/artifacts/${a.id}`, { expectedRev: 1, title: 'History', body: 'v2' });
    const back = await json(await call('POST', `/api/v1/artifacts/${a.id}/restore`, { rev: 1, expectedRev: 2 }));
    expect(back.artifact).toMatchObject({ headRev: 3, body: 'v1' });
    const revs = await json(await call('GET', `/api/v1/artifacts/${a.id}/revisions`));
    expect(revs.revisions.map((r: { rev: number }) => r.rev)).toEqual([3, 2, 1]);
  });

  it('revises with the prior draft and returns it for review without saving', async () => {
    const a = await make('Quote', '# Quote\n\nOld');
    analyze.mockResolvedValueOnce('# Quote\n\nNew');
    const res = await call('POST', `/api/v1/artifacts/${a.id}/revise`, { instruction: 'Add a new line' });
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ baseRev: 1, draft: { title: 'Quote', body: '# Quote\n\nNew', format: 'document' } });
    expect(analyze.mock.calls.at(-1)?.[1]).toBe('# Quote\n\nOld');
    expect((await json(await call('GET', `/api/v1/artifacts/${a.id}`))).artifact.headRev).toBe(1);
  });

  it('reports capacity waits and unusable drafts without a server error', async () => {
    analyze.mockRejectedValueOnce(new CapacityPause('Waiting for the current turn.'));
    expect((await call('POST', '/api/v1/artifacts/draft', { instruction: 'Write a plan' })).status).toBe(503);
    analyze.mockResolvedValueOnce('<html>incomplete');
    const bad = await call('POST', '/api/v1/artifacts/draft', { instruction: 'Build an interactive calculator' });
    expect(bad.status).toBe(422);
  });

  it('downloads each format with isolation headers, and keeps attachments as downloads', async () => {
    const t = await make('Costs', 'item,price\nA,2\n', 'table');
    const csv = await call('GET', `/api/v1/artifacts/${t.id}/export?format=csv`);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-security-policy')).toContain('sandbox');
    expect(csv.headers.get('content-disposition')).toContain('attachment');
    expect(csv.headers.get('x-content-type-options')).toBe('nosniff');
    const xlsx = await call('GET', `/api/v1/artifacts/${t.id}/export?format=xlsx`);
    expect(new Uint8Array(await xlsx.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
    expect((await call('GET', `/api/v1/artifacts/${t.id}/export?format=docx`)).status).toBe(400);

    const up = await app.request(`/api/v1/artifacts/${t.id}/files?name=${encodeURIComponent('note.html')}`, {
      method: 'POST',
      headers: { 'x-liberty-device': 'web', 'content-type': 'text/html' },
      body: '<script>alert(1)</script>',
    });
    const { file } = await json(up);
    const dl = await call('GET', `/api/v1/artifacts/${t.id}/files/${file.id}`);
    expect(dl.headers.get('content-disposition')).toContain('attachment');
    expect(dl.headers.get('content-security-policy')).toContain('sandbox');
    expect(await dl.text()).toContain('alert');
  });

  it('archives and deletes', async () => {
    const a = await make('Temp', 'x');
    expect((await json(await call('POST', `/api/v1/artifacts/${a.id}/archive`, { archived: true }))).artifact.lifecycle).toBe('archived');
    expect((await call('POST', `/api/v1/artifacts/${a.id}/delete`, {})).status).toBe(200);
    expect((await call('GET', `/api/v1/artifacts/${a.id}`)).status).toBe(404);
  });
});

it('reports revision conflicts and isolates prototype downloads', async () => {
  const artifact = await make('Price','<html>Price</html>','prototype');
  const path = `/api/v1/artifacts/${artifact.id}`;
  const edit = {expectedRevision:1,title:'Price',body:'<html>Updated</html>'};
  expect((await call('PATCH',path,edit)).status).toBe(200);
  const conflict = await call('PATCH',path,edit);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({code:'conflict',currentRevision:2,currentBody:edit.body});
  const download = await call('GET',`${path}/export/html`);
  expect(download.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
  await call('POST',`${path}/archive`,{});
  expect((await call('GET',`${path}/export/html`)).status).toBe(404);
});
