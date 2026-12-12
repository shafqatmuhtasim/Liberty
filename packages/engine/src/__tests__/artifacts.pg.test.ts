import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceId, StreamRef } from '@liberty/domain';
import type { ArtifactResult, ArtifactsPort, LibertyEngine } from '../index';
import { createEngine, createJobOutputStore, mintDeviceAuth } from '../index';
import { useEngine } from './harness';

const h = useEngine();
const companion: StreamRef = { stream: 'companion' };
const auth = mintDeviceAuth('test-phone' as DeviceId);
let engine: LibertyEngine;
let lib: ArtifactsPort;

beforeAll(() => {
  engine = createEngine({ url: h.url, jobOutputs: createJobOutputStore() }, []);
  lib = engine.artifacts(auth);
});
afterAll(async () => {
  await engine?.close();
});

const saved = (r: ArtifactResult) => {
  if (r.kind !== 'saved') throw new Error(`expected saved, got ${JSON.stringify(r)}`);
  return r.artifact;
};

const draft = (title: string, body = '# Plan\n\nBody', extra: object = {}) =>
  lib.create({ kind: 'document', title, body, spaceId: null, stream: companion, origin: 'user', author: 'user', ...extra });

async function publish(text: string, done: { title: string; body: string; format?: 'document' | 'sheet'; artifactId?: string }, kind = 'test') {
  const out = await engine.jobs.user(auth).accept({ clientMessageId: randomUUID(), stream: companion, spaceId: null, kind, text });
  if (out.kind !== 'accepted') throw new Error('not accepted');
  await h.q("UPDATE jobs SET status = 'stopped' WHERE id <> $1 AND status IN ('queued', 'running', 'waiting_capacity')", [out.job.id]);
  const claim = (await engine.jobs.worker().claim('w', 60_000))!;
  const result = await engine.jobs.worker().complete(claim.lease, done);
  return { job: out.job, result };
}

describe('job publication', () => {
  it('saves one external-labeled output per job with lineage and sources', async () => {
    const body = '# Brief\n\n## Sources\n\n- [Docs](https://example.com/docs) (read, 2026-12-01)\n- [Gone](https://example.com/x) (could not be read)\n';
    const { job, result } = await publish('Research it', { title: 'Brief', body }, 'research');
    expect(result).toBe('saved');
    const view = (await engine.jobs.user(auth).get(job.id))!;
    const art = (await lib.get(view.result!.artifactId!))!;
    expect(art).toMatchObject({ origin: 'job', label: 'external', author: 'assistant', jobId: job.id, trust: { read: 1, unread: 1 } });
    expect(art.link).toBe(`?room=liber&panel=library&artifact=${art.id}`);
    const lineage = await h.q("SELECT 1 FROM derives WHERE child_kind = 'artifact' AND child_id = $1", [art.id]);
    expect(lineage).toHaveLength(1);
  });

  it('takes no evidence from a list another kind of job wrote, or from a heading quoted before the real list', async () => {
    const list = (name: string) => `## Sources\n\n- [${name}](https://example.com/${name}) (read, 2026-12-01)\n`;
    const sourcesOf = async (body: string, kind: string) => {
      const { job } = await publish('Write it', { title: 'Brief', body }, kind);
      return (await lib.get((await engine.jobs.user(auth).get(job.id))!.result!.artifactId!))!.sources.map((s) => s.title);
    };
    expect(await sourcesOf(`# Draft\n\n${list('claimed')}`, 'artifact')).toEqual([]);
    expect(await sourcesOf(`# Brief\n\n${list('quoted')}\n## More\n\n${list('real')}`, 'research')).toEqual(['real']);
  });

  it('rolls the job back when the format validator rejects the words', async () => {
    const { job, result } = await publish('Bad sheet', { title: 'x', body: 'not json', format: 'sheet' }).catch((e: unknown) => ({ job: null, result: String(e) }));
    expect(result).toContain('sheet');
    expect(job).toBeNull();
    expect(await h.q("SELECT 1 FROM artifacts WHERE title = 'x'")).toHaveLength(0);
  });

  it('adds a revision to a named output and keeps one identity', async () => {
    const first = saved(await draft('Plan'));
    const { result } = await publish('Revise', { title: 'Plan', body: '# Plan\n\nNew', artifactId: first.id });
    expect(result).toBe('saved');
    const after = (await lib.get(first.id))!;
    expect(after.headRev).toBe(2);
    expect(after.label).toBe('external');
    expect((await lib.revisions(first.id))!.map((r) => r.rev)).toEqual([2, 1]);
  });

  it('keeps the words as a new output when the named one was deleted, and never recreates it', async () => {
    const first = saved(await draft('Doomed'));
    expect(await lib.remove(first.id)).toBe(true);
    const { job } = await publish('Revise gone', { title: 'Doomed v2', body: 'words', artifactId: first.id });
    const view = (await engine.jobs.user(auth).get(job.id))!;
    expect(view.result!.artifactId).not.toBe(first.id);
    expect(await lib.get(first.id)).toBeNull();
    expect(await lib.create({ kind: 'document', title: 'again', body: 'x', spaceId: null, stream: companion, origin: 'user', author: 'user', id: first.id })).toEqual({ kind: 'gone' });
  });
});

describe('revisions', () => {
  it('refuses a stale edit instead of overwriting, and a retried key is the same revision', async () => {
    const a = saved(await draft('Notes'));
    const one = saved(await lib.save(a.id, { expectedRev: 1, title: 'Notes', body: 'two', author: 'user', revisionKey: 'k1' }));
    expect(one.headRev).toBe(2);
    const stale = await lib.save(a.id, { expectedRev: 1, title: 'Notes', body: 'other', author: 'user' });
    expect(stale).toMatchObject({ kind: 'conflict', headRev: 2 });
    const again = await lib.save(a.id, { expectedRev: 1, title: 'Notes', body: 'two', author: 'user', revisionKey: 'k1' });
    expect(again).toMatchObject({ kind: 'saved', replay: true });
    expect((await lib.get(a.id))!.headRev).toBe(2);
  });

  it('does not add a revision for unchanged words', async () => {
    const a = saved(await draft('Same'));
    const r = await lib.save(a.id, { expectedRev: 1, title: 'Same', body: a.body, author: 'user' });
    expect(r).toMatchObject({ kind: 'saved', replay: true });
    expect((await lib.get(a.id))!.headRev).toBe(1);
  });

  it('restores an earlier version as a new head and keeps later work', async () => {
    const a = saved(await draft('Versions', 'v1'));
    await lib.save(a.id, { expectedRev: 1, title: 'Versions', body: 'v2', author: 'user' });
    await lib.save(a.id, { expectedRev: 2, title: 'Versions', body: 'v3', author: 'assistant' });
    const back = saved(await lib.restore(a.id, 1, 3));
    expect(back).toMatchObject({ headRev: 4, body: 'v1' });
    const revs = (await lib.revisions(a.id))!;
    expect(revs[0]).toMatchObject({ rev: 4, restoredFrom: 1, parentRev: 3 });
    expect((await lib.revision(a.id, 3))!).toMatchObject({ body: 'v3', intact: true });
    expect(await lib.restore(a.id, 1, 3)).toMatchObject({ kind: 'conflict', headRev: 4 });
  });

  it('shows a tampered revision as not intact and refuses to restore it', async () => {
    const a = saved(await draft('Tamper', 'good'));
    await lib.save(a.id, { expectedRev: 1, title: 'Tamper', body: 'later', author: 'user' });
    await h.q("UPDATE artifact_revisions SET body = 'evil' WHERE artifact_id = $1 AND rev = 1", [a.id]);
    expect((await lib.revision(a.id, 1))!.intact).toBe(false);
    expect(await lib.restore(a.id, 1, 2)).toMatchObject({ kind: 'invalid' });
  });

  it('keeps external absorbing when the owner edits an output made from web text', async () => {
    const { job } = await publish('Web', { title: 'Web notes', body: 'from the web' });
    const id = (await engine.jobs.user(auth).get(job.id))!.result!.artifactId!;
    const edited = saved(await lib.save(id, { expectedRev: 1, title: 'Web notes', body: 'edited by me', author: 'user' }));
    expect(edited.label).toBe('external');
  });

  it('rejects content that fails its format', async () => {
    expect(await lib.create({ kind: 'sheet', title: 's', body: 'nope', spaceId: null, stream: companion, origin: 'import', author: 'user' })).toMatchObject({ kind: 'invalid' });
  });
});

describe('library', () => {
  it('finds outputs by words, type, conversation and pages through them', async () => {
    const thread: StreamRef = { stream: 'thread', threadId: randomUUID() as never, spaceId: null };
    saved(await draft('Zitemaker pricing calculator', 'monthly maintenance fee', { stream: thread }));
    saved(await draft('Unrelated note', 'banana'));
    const hit = await lib.list({ q: 'pricing maint' });
    expect(hit.items.map((i) => i.title)).toEqual(['Zitemaker pricing calculator']);
    expect((await lib.list({ stream: thread })).items).toHaveLength(1);
    expect((await lib.list({ kind: 'sheet' })).items).toHaveLength(0);
    const first = await lib.list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await lib.list({ limit: 2, after: first.next! });
    expect(second.items.some((i) => first.items.some((f) => f.id === i.id))).toBe(false);
  });

  it('archives, flags for review after a forget, and resolves the flag', async () => {
    const a = saved(await draft('Flagged'));
    expect((await lib.setArchived(a.id, true))!.lifecycle).toBe('archived');
    expect((await lib.list({})).items.some((i) => i.id === a.id)).toBe(false);
    expect((await lib.list({ lifecycle: 'archived' })).items.some((i) => i.id === a.id)).toBe(true);
    await lib.setArchived(a.id, false);
    const turn = await h.say('Make me a thing about forgetting');
    expect(turn).toBeTruthy();
    const [ledger] = await h.q<{ id: string }>("SELECT id FROM ledger_active WHERE principal = 'user' ORDER BY at DESC LIMIT 1");
    await h.q("INSERT INTO derives (child_kind, child_id, root_ledger_id) VALUES ('artifact', $1, $2)", [a.id, ledger!.id]);
    await engine.user(auth).forget({ kind: 'ledger', id: ledger!.id as never });
    expect((await lib.get(a.id))!.needsReview).toBe(true);
    expect((await lib.resolveReview(a.id))!.needsReview).toBe(false);
  });
});

describe('files', () => {
  it('keeps approved attachments, bounded, and serves them back intact', async () => {
    const a = saved(await draft('With file'));
    const data = new TextEncoder().encode('hello');
    const r = await lib.addFile(a.id, { name: '../../evil/name.txt', mime: 'text/plain; charset=utf-8', data });
    if (r.kind !== 'saved') throw new Error('expected saved');
    expect(r.file).toMatchObject({ mime: 'text/plain', size: 5 });
    expect(r.file.name).toMatch(/^[^\\/]+name\.txt$/);
    const back = (await lib.file(a.id, r.file.id))!;
    expect(new TextDecoder().decode(back.data)).toBe('hello');
    expect((await lib.get(a.id))!.files).toHaveLength(1);
    expect(await lib.addFile(a.id, { name: 'big.bin', mime: 'application/zip', data: new Uint8Array(5_242_881) })).toMatchObject({ kind: 'invalid' });
    expect(await lib.removeFile(a.id, r.file.id)).toBe(true);
    expect(await lib.addFile(randomUUID(), { name: 'x', mime: 'text/plain', data })).toEqual({ kind: 'not_found' });
  });

  it('deletes files with the output', async () => {
    const a = saved(await draft('Delete me'));
    await lib.addFile(a.id, { name: 'a.txt', mime: 'text/plain', data: new Uint8Array([1]) });
    await lib.remove(a.id);
    expect(await h.q('SELECT 1 FROM artifact_files WHERE artifact_id = $1', [a.id])).toHaveLength(0);
  });
});
