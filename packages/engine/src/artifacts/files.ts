import { createHash } from 'node:crypto';
import { ARTIFACT_LIMITS } from '@liberty/domain';
import type { Sql } from '../db/pool';
import type { ArtifactFileData, FileResult, NewFile } from './types';

const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}$/i;

/** A file name is only a label: no path, no control characters. */
export const cleanName = (name: string): string =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/\u0000-\u001f\u007f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 200);

const cleanMime = (mime: string): string => (MIME.test(mime.split(';')[0]!.trim()) ? mime.split(';')[0]!.trim().toLowerCase() : 'application/octet-stream');

const invalid = (error: string): FileResult => ({ kind: 'invalid', error });

async function checkRoom(sql: Sql, artifactId: string, size: number): Promise<FileResult | null> {
  const [own] = await sql.rows<{ n: number }>("SELECT count(*)::int AS n FROM artifact_files WHERE artifact_id = $1 AND role = 'attachment'", [artifactId]);
  if ((own?.n ?? 0) >= ARTIFACT_LIMITS.filesPerArtifact) return { kind: 'limit', error: `An output keeps at most ${String(ARTIFACT_LIMITS.filesPerArtifact)} files.` };
  const [all] = await sql.rows<{ bytes: number }>('SELECT COALESCE(sum(size), 0)::bigint AS bytes FROM artifact_files');
  if ((all?.bytes ?? 0) + size > ARTIFACT_LIMITS.libraryFileBytes) return { kind: 'limit', error: 'The Library has no room for more files.' };
  return null;
}

/** The owner attached it, so it is approved at once and never expires. */
export async function insertFile(sql: Sql, artifactId: string, file: NewFile): Promise<FileResult> {
  const name = cleanName(file.name);
  if (name === '') return invalid('A file needs a name.');
  if (file.data.byteLength > ARTIFACT_LIMITS.fileBytes) return invalid(`A file holds at most ${String(ARTIFACT_LIMITS.fileBytes / 1_048_576)} MiB.`);
  const full = await checkRoom(sql, artifactId, file.data.byteLength);
  if (full) return full;
  const data = Buffer.from(file.data);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const [row] = await sql.rows<{ id: string; created_at: string }>(
    `INSERT INTO artifact_files (artifact_id, role, name, mime, size, sha256, data, approved_at) VALUES ($1, 'attachment', $2, $3, $4, $5, $6, now()) RETURNING id, created_at`,
    [artifactId, name, cleanMime(file.mime), data.byteLength, sha256, data],
  );
  return { kind: 'saved', file: { id: row!.id, name, mime: cleanMime(file.mime), size: data.byteLength, sha256, createdAt: row!.created_at } };
}

export async function loadFile(sql: Sql, artifactId: string, fileId: string): Promise<ArtifactFileData | null> {
  const [f] = await sql.rows<{ id: string; name: string; mime: string; size: number; sha256: string; created_at: string; data: Buffer }>(
    "SELECT id, name, mime, size, sha256, created_at, data FROM artifact_files WHERE id = $1 AND artifact_id = $2 AND role = 'attachment'",
    [fileId, artifactId],
  );
  return f ? { id: f.id, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, createdAt: f.created_at, data: new Uint8Array(f.data) } : null;
}

export async function deleteFile(sql: Sql, artifactId: string, fileId: string): Promise<boolean> {
  return (await sql.rows('DELETE FROM artifact_files WHERE id = $1 AND artifact_id = $2 AND role = \'attachment\' RETURNING id', [fileId, artifactId])).length > 0;
}
