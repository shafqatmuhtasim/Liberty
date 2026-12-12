import { streamKey } from '../codec';
import { isUuid } from './links';
import type { ArtifactQuery } from './types';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

export interface Built {
  readonly text: string;
  readonly values: unknown[];
}

type Bind = (value: unknown) => string;
type Clause = (query: ArtifactQuery, bind: Bind) => string | null;

const like = (word: string): string => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const wordsOf = (q: string): string[] => q.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];

/** `after` is "<timestamp text>|<id>", the exact values of the last row, so paging neither repeats nor skips. */
export function parseAfter(after: string | undefined): { readonly at: string; readonly id: string } | null {
  if (!after) return null;
  const [at, id] = after.split('|');
  return at && /^[0-9: .+-]+$/.test(at) && isUuid(id) ? { at, id } : null;
}

export const pageSize = (query: ArtifactQuery): number => Math.min(Math.max(Math.trunc(query.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);

const searchClause: Clause = (query, bind) => {
  const words = wordsOf(query.q ?? '');
  if (words.length === 0) return null;
  return `(a.tsv @@ to_tsquery('simple', ${bind(words.map((w) => `${w}:*`).join(' & '))}) OR a.title ILIKE ${bind(like(words.join(' ')))})`;
};

const afterClause: Clause = (query, bind) => {
  const after = parseAfter(query.after);
  return after ? `(a.updated_at, a.id) < (${bind(after.at)}::timestamptz, ${bind(after.id)}::uuid)` : null;
};

const CLAUSES: readonly Clause[] = [
  (q, bind) => ((q.lifecycle ?? 'live') === 'all' ? null : `a.lifecycle = ${bind(q.lifecycle ?? 'live')}`),
  (q, bind) => (q.kind ? `a.kind = ${bind(q.kind)}` : null),
  (q, bind) => (q.spaceId ? `a.space_id = ${bind(q.spaceId)}` : null),
  (q, bind) => (q.needsReview === undefined ? null : `a.needs_review = ${bind(q.needsReview)}`),
  (q, bind) => (q.stream ? `EXISTS (SELECT 1 FROM artifact_streams s WHERE s.artifact_id = a.id AND s.stream_key = ${bind(streamKey(q.stream))})` : null),
  searchClause,
  afterClause,
];

/** One WHERE clause per filter, each with its own parameter, so no value is ever spliced into the SQL text. */
export function buildList(query: ArtifactQuery): Built {
  const values: unknown[] = [];
  const bind: Bind = (value) => {
    values.push(value);
    return `$${String(values.length)}`;
  };
  const where = CLAUSES.map((clause) => clause(query, bind)).filter((c): c is string => c !== null);
  const text = `WHERE ${where.length > 0 ? where.join(' AND ') : 'true'} ORDER BY a.updated_at DESC, a.id DESC LIMIT ${String(pageSize(query) + 1)}`;
  return { text, values };
}
