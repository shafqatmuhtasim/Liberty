/** SQL for outputs. Callers hold a transaction (writes) or a snapshot (reads); nothing here opens one. */
import { createHash } from 'node:crypto';
import type { ArtifactKind, ArtifactOrigin, Label, ProvenanceSource, RevisionAuthor, SpaceId, StreamRef } from '@liberty/domain';
import { ARTIFACT_LIMITS, isArtifactKind, plainDocument } from '@liberty/domain';
import { streamKey } from '../codec';
import type { Sql } from '../db/pool';
import { artifactLink } from './links';
import { joinLabel, normalizeSources, trustOf } from './sources';
import type { ArtifactFileSummary, ArtifactLifecycle, ArtifactSummary, ArtifactView, RevisionSummary, RevisionView } from './types';

export interface ArtifactRow {
  id: string;
  kind: ArtifactKind;
  title: string;
  space_id: SpaceId | null;
  stream: StreamRef;
  head_rev: number;
  lifecycle: ArtifactLifecycle;
  needs_review: boolean;
  origin: ArtifactOrigin;
  job_id: string | null;
  label: Label;
  created_at: string;
  updated_at: string;
}

export const COLUMNS = 'a.id, a.kind, a.title, a.space_id, a.stream, a.head_rev, a.lifecycle, a.needs_review, a.origin, a.job_id, a.label, a.created_at, a.updated_at';

export const checksumOf = (title: string, kind: ArtifactKind, body: string): string =>
  createHash('sha256').update(`${title}\u0000${kind}\u0000${body}`).digest('hex');

const MAX_SEARCH = 40_000;

/** The words the search index sees. Markup and scripts are not words. */
export function searchTextOf(kind: ArtifactKind, body: string): string {
  const text =
    kind === 'document' || kind === 'slides'
      ? plainDocument(body)
      : kind === 'prototype'
        ? body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
        : body;
  return text.replaceAll('\u0000', '').replace(/\s+/g, ' ').trim().slice(0, MAX_SEARCH);
}

export const summaryOf = (r: ArtifactRow): ArtifactSummary => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  spaceId: r.space_id,
  stream: r.stream,
  headRev: r.head_rev,
  lifecycle: r.lifecycle,
  needsReview: r.needs_review,
  origin: r.origin,
  jobId: r.job_id,
  label: r.label,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  link: artifactLink(r.id),
});

export async function loadRow(sql: Sql, id: string, lock = false): Promise<ArtifactRow | null> {
  const [row] = await sql.rows<ArtifactRow>(`SELECT ${COLUMNS} FROM artifacts a WHERE a.id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  return row ?? null;
}

interface RevisionRow {
  rev: number;
  title: string;
  body: string;
  checksum: string;
  author: RevisionAuthor;
  label: Label;
  parent_rev: number | null;
  restored_from: number | null;
  note: string | null;
  sources: unknown;
  created_at: string;
}

const REVISION_COLUMNS = 'rev, title, body, checksum, author, label, parent_rev, restored_from, note, sources, created_at';

const revisionSummary = (r: RevisionRow): RevisionSummary => ({
  rev: r.rev,
  title: r.title,
  author: r.author,
  label: r.label,
  parentRev: r.parent_rev,
  restoredFrom: r.restored_from,
  note: r.note,
  bytes: Buffer.byteLength(r.body, 'utf8'),
  createdAt: r.created_at,
});

export async function loadFiles(sql: Sql, id: string): Promise<ArtifactFileSummary[]> {
  const rows = await sql.rows<{ id: string; name: string; mime: string; size: number; sha256: string; created_at: string }>(
    "SELECT id, name, mime, size, sha256, created_at FROM artifact_files WHERE artifact_id = $1 AND role = 'attachment' ORDER BY created_at, id",
    [id],
  );
  return rows.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, createdAt: f.created_at }));
}

export async function loadView(sql: Sql, id: string): Promise<ArtifactView | null> {
  const row = await loadRow(sql, id);
  if (!row) return null;
  const [head] = await sql.rows<RevisionRow>(`SELECT ${REVISION_COLUMNS} FROM artifact_revisions WHERE artifact_id = $1 AND rev = $2`, [id, row.head_rev]);
  if (!head) return null;
  const streams = await sql.rows<{ stream: StreamRef }>('SELECT stream FROM artifact_streams WHERE artifact_id = $1 ORDER BY linked_at, stream_key', [id]);
  const sources = normalizeSources(head.sources);
  return {
    ...summaryOf(row),
    body: head.body,
    checksum: head.checksum,
    author: head.author,
    sources,
    trust: trustOf(sources),
    streams: streams.map((s) => s.stream),
    files: await loadFiles(sql, id),
  };
}

export async function loadRevisions(sql: Sql, id: string): Promise<RevisionSummary[]> {
  const rows = await sql.rows<RevisionRow>(`SELECT ${REVISION_COLUMNS} FROM artifact_revisions WHERE artifact_id = $1 ORDER BY rev DESC`, [id]);
  return rows.map(revisionSummary);
}

export async function loadRevision(sql: Sql, row: ArtifactRow, rev: number): Promise<RevisionView | null> {
  const [r] = await sql.rows<RevisionRow>(`SELECT ${REVISION_COLUMNS} FROM artifact_revisions WHERE artifact_id = $1 AND rev = $2`, [row.id, rev]);
  if (!r) return null;
  return { ...revisionSummary(r), body: r.body, kind: row.kind, sources: normalizeSources(r.sources), intact: checksumOf(r.title, row.kind, r.body) === r.checksum };
}

export interface RevisionWrite {
  readonly title: string;
  readonly body: string;
  readonly author: RevisionAuthor;
  readonly label: Label;
  readonly sources: readonly ProvenanceSource[];
  readonly note?: string | undefined;
  readonly restoredFrom?: number | undefined;
  readonly revisionKey?: string | undefined;
  readonly stream: StreamRef;
}

const INSERT_REVISION = `
  INSERT INTO artifact_revisions (artifact_id, rev, title, body, checksum, author, label, parent_rev, restored_from, revision_key, note, stream, sources)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`;

async function insertRevision(sql: Sql, id: string, kind: ArtifactKind, rev: number, w: RevisionWrite): Promise<void> {
  await sql.rows(INSERT_REVISION, [
    id, rev, w.title, w.body, checksumOf(w.title, kind, w.body), w.author, w.label, rev === 1 ? null : rev - 1,
    w.restoredFrom ?? null, w.revisionKey ?? null, w.note ?? null, JSON.stringify(w.stream), JSON.stringify(w.sources),
  ]);
}

/** The head revision whose key was already used, so a retried write is the same write. */
export async function revisionWithKey(sql: Sql, id: string, key: string): Promise<boolean> {
  return (await sql.rows('SELECT 1 FROM artifact_revisions WHERE artifact_id = $1 AND revision_key = $2', [id, key])).length > 0;
}

export async function linkStream(sql: Sql, id: string, stream: StreamRef): Promise<void> {
  await sql.rows('INSERT INTO artifact_streams (artifact_id, stream_key, stream) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, streamKey(stream), JSON.stringify(stream)]);
}

export interface Creation extends RevisionWrite {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly spaceId: SpaceId | null;
  readonly origin: ArtifactOrigin;
  readonly jobId: string | null;
}

export async function insertArtifact(sql: Sql, c: Creation): Promise<void> {
  await sql.rows(
    `INSERT INTO artifacts (id, kind, title, space_id, stream, origin, job_id, label, search_text) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [c.id, c.kind, c.title, c.spaceId, JSON.stringify(c.stream), c.origin, c.jobId, c.label, searchTextOf(c.kind, c.body)],
  );
  await insertRevision(sql, c.id, c.kind, 1, c);
  await linkStream(sql, c.id, c.stream);
}

/** Appends the next head. The row must be locked by the caller; the new head is the old one plus one. */
export async function appendRevision(sql: Sql, row: ArtifactRow, w: RevisionWrite): Promise<number> {
  const rev = row.head_rev + 1;
  if (rev > ARTIFACT_LIMITS.revisionsPerArtifact) throw new RevisionLimit();
  await insertRevision(sql, row.id, row.kind, rev, w);
  await sql.rows(
    'UPDATE artifacts SET head_rev = $2, title = $3, label = $4, search_text = $5, updated_at = now() WHERE id = $1',
    [row.id, rev, w.title, joinLabel(row.label, w.label), searchTextOf(row.kind, w.body)],
  );
  await linkStream(sql, row.id, w.stream);
  return rev;
}

export class RevisionLimit extends Error {
  constructor() {
    super(`An output keeps at most ${String(ARTIFACT_LIMITS.revisionsPerArtifact)} revisions.`);
  }
}

export const isTombstoned = async (sql: Sql, id: string): Promise<boolean> =>
  (await sql.rows('SELECT 1 FROM artifact_tombstones WHERE id = $1', [id])).length > 0;

export { isArtifactKind };
