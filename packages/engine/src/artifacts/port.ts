import { randomUUID } from 'node:crypto';
import type { ArtifactKind, Label, ProvenanceSource, RevisionAuthor, StreamRef } from '@liberty/domain';
import { isArtifactKind, validateBody, validateTitle } from '@liberty/domain';
import type { Db, Sql } from '../db/pool';
import { deleteFile, insertFile, loadFile } from './files';
import { isUuid } from './links';
import { buildList, pageSize } from './query';
import { normalizeSources } from './sources';
import type { ArtifactRow } from './store';
import {
  appendRevision, checksumOf, insertArtifact, isTombstoned, linkStream, loadRevision, loadRevisions, loadRow, loadView, revisionWithKey,
  RevisionLimit, summaryOf,
} from './store';
import type { ArtifactFailure, ArtifactPage, ArtifactQuery, ArtifactResult, ArtifactsPort, ArtifactSummary, NewArtifact, SaveInput } from './types';

const labelOf = (author: RevisionAuthor): Label => (author === 'assistant' ? 'assistant' : author);

type Checked = { readonly ok: true; readonly title: string; readonly sources: readonly ProvenanceSource[] } | { readonly ok: false; readonly failure: ArtifactFailure };

function check(kind: ArtifactKind, title: string, body: string, sources: unknown, note: string | undefined): Checked {
  const t = title.trim();
  const verdict = validateTitle(t);
  if (!verdict.ok) return { ok: false, failure: { kind: 'invalid', error: verdict.error } };
  const content = validateBody(kind, body);
  if (!content.ok) return { ok: false, failure: { kind: 'invalid', error: content.error } };
  if (note !== undefined && note.length > 300) return { ok: false, failure: { kind: 'invalid', error: 'A note holds at most 300 characters.' } };
  return { ok: true, title: t, sources: normalizeSources(sources) };
}

const saved = (artifact: NonNullable<Awaited<ReturnType<typeof loadView>>>, replay = false): ArtifactResult => ({ kind: 'saved', artifact, replay });

async function conflict(sql: Sql, id: string, headRev: number): Promise<ArtifactResult> {
  const head = await loadView(sql, id);
  return head ? { kind: 'conflict', headRev, head } : { kind: 'not_found' };
}

async function spaceExists(sql: Sql, stream: StreamRef, spaceId: string | null): Promise<boolean> {
  const ids = [spaceId, stream.stream === 'companion' ? null : stream.spaceId].filter((s): s is string => s !== null);
  for (const id of ids) {
    if ((await sql.rows("SELECT 1 FROM items WHERE id = $1 AND kind = 'space'", [id])).length === 0) return false;
  }
  return true;
}

async function create(sql: Sql, input: NewArtifact): Promise<ArtifactResult> {
  if (!isArtifactKind(input.kind)) return { kind: 'invalid', error: 'Unknown format.' };
  const id = input.id ?? randomUUID();
  if (!isUuid(id)) return { kind: 'invalid', error: 'id must be a uuid' };
  if (await isTombstoned(sql, id)) return { kind: 'gone' };
  const existing = await loadView(sql, id);
  if (existing) return saved(existing, true);
  const ok = check(input.kind, input.title, input.body, input.sources, input.note);
  if (!ok.ok) return ok.failure;
  if (!(await spaceExists(sql, input.stream, input.spaceId))) return { kind: 'invalid', error: 'That Space does not exist.' };
  await insertArtifact(sql, {
    id, kind: input.kind, title: ok.title, body: input.body, spaceId: input.spaceId, stream: input.stream, origin: input.origin, jobId: null,
    author: input.author, label: labelOf(input.author), sources: ok.sources, note: input.note,
  });
  return saved((await loadView(sql, id))!);
}

/** A retried write carries the same key, and finds its revision already there. */
async function replayed(sql: Sql, id: string, key: string | undefined): Promise<ArtifactResult | null> {
  if (key === undefined || !(await revisionWithKey(sql, id, key))) return null;
  const view = await loadView(sql, id);
  return view ? saved(view, true) : null;
}

async function append(sql: Sql, row: ArtifactRow, input: SaveInput): Promise<ArtifactResult> {
  const ok = check(row.kind, input.title, input.body, input.sources, input.note);
  if (!ok.ok) return ok.failure;
  const headBody = (await loadView(sql, row.id))!;
  const nextSources = ok.sources.length > 0 ? ok.sources : headBody.sources;
  if (headBody.checksum === checksumOf(ok.title, row.kind, input.body) && JSON.stringify(headBody.sources) === JSON.stringify(nextSources)) {
    return saved(headBody, true);
  }
  try {
    await appendRevision(sql, row, {
      title: ok.title, body: input.body, author: input.author, label: labelOf(input.author), sources: nextSources,
      note: input.note, revisionKey: input.revisionKey, stream: row.stream,
    });
  } catch (error) {
    if (error instanceof RevisionLimit) return { kind: 'limit', error: error.message };
    throw error;
  }
  return saved((await loadView(sql, row.id))!);
}

async function save(sql: Sql, id: string, input: SaveInput): Promise<ArtifactResult> {
  const row = await loadRow(sql, id, true);
  if (!row) return (await isTombstoned(sql, id)) ? { kind: 'gone' } : { kind: 'not_found' };
  const again = await replayed(sql, id, input.revisionKey);
  if (again) return again;
  if (input.expectedRev !== row.head_rev) return conflict(sql, id, row.head_rev);
  return append(sql, row, input);
}

async function restore(sql: Sql, id: string, rev: number, expectedRev: number): Promise<ArtifactResult> {
  const row = await loadRow(sql, id, true);
  if (!row) return { kind: 'not_found' };
  if (expectedRev !== row.head_rev) return conflict(sql, id, row.head_rev);
  const old = await loadRevision(sql, row, rev);
  if (!old) return { kind: 'not_found' };
  if (!old.intact) return { kind: 'invalid', error: 'That revision did not come back intact.' };
  const head = (await loadView(sql, id))!;
  if (head.checksum === checksumOf(old.title, row.kind, old.body)) return saved(head, true);
  await appendRevision(sql, row, {
    title: old.title, body: old.body, author: old.author, label: old.label, sources: old.sources, note: `Restored revision ${String(rev)}`, restoredFrom: rev, stream: row.stream,
  });
  return saved((await loadView(sql, id))!);
}

async function list(sql: Sql, query: ArtifactQuery): Promise<ArtifactPage> {
  const built = buildList(query);
  const rows = await sql.rows<ArtifactRow & { cursor: string }>(
    `SELECT ${'a.id, a.kind, a.title, a.space_id, a.stream, a.head_rev, a.lifecycle, a.needs_review, a.origin, a.job_id, a.label, a.created_at, a.updated_at'}, a.updated_at::text AS cursor FROM artifacts a ${built.text}`,
    built.values,
  );
  const size = pageSize(query);
  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  return { items: page.map(summaryOf), next: rows.length > size && last ? `${last.cursor}|${last.id}` : null };
}

async function setFlag(sql: Sql, id: string, set: string, value: boolean | string): Promise<ArtifactSummary | null> {
  const rows = await sql.rows<{ id: string }>(`UPDATE artifacts SET ${set} WHERE id = $1 RETURNING id`, [id, value]);
  const row = rows[0] ? await loadRow(sql, id) : null;
  return row ? summaryOf(row) : null;
}

async function remove(sql: Sql, id: string): Promise<boolean> {
  const row = await loadRow(sql, id, true);
  if (!row) return false;
  await sql.rows('INSERT INTO artifact_tombstones (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  await sql.rows("DELETE FROM derives WHERE child_kind = 'artifact' AND child_id = $1", [id]);
  await sql.rows('DELETE FROM artifacts WHERE id = $1', [id]);
  return true;
}

export function artifactsPort(db: Db): ArtifactsPort {
  const read = <T>(run: (sql: Sql) => Promise<T>) => db.read(run);
  return {
    list: (query) => read((sql) => list(sql, query)),
    get: (id) => (isUuid(id) ? read((sql) => loadView(sql, id)) : Promise.resolve(null)),
    revisions: (id) => read(async (sql) => ((await loadRow(sql, id)) ? loadRevisions(sql, id) : null)),
    revision: (id, rev) =>
      read(async (sql) => {
        const row = await loadRow(sql, id);
        return row ? loadRevision(sql, row, rev) : null;
      }),
    create: (input) => db.mutate((tx) => create(tx, input)),
    save: (id, input) => db.mutate((tx) => save(tx, id, input)),
    restore: (id, rev, expectedRev) => db.mutate((tx) => restore(tx, id, rev, expectedRev)),
    setArchived: (id, archived) => db.mutate((tx) => setFlag(tx, id, 'lifecycle = $2', archived ? 'archived' : 'live')),
    resolveReview: (id) => db.mutate((tx) => setFlag(tx, id, 'needs_review = $2', false)),
    link: (id, stream) =>
      db.mutate(async (tx) => {
        if (!(await loadRow(tx, id))) return false;
        await linkStream(tx, id, stream);
        return true;
      }),
    remove: (id) => db.mutate((tx) => remove(tx, id)),
    addFile: (id, file) =>
      db.mutate(async (tx) => ((await loadRow(tx, id, true)) ? insertFile(tx, id, file) : { kind: 'not_found' as const })),
    file: (id, fileId) => read((sql) => loadFile(sql, id, fileId)),
    removeFile: (id, fileId) => db.mutate((tx) => deleteFile(tx, id, fileId)),
  };
}
