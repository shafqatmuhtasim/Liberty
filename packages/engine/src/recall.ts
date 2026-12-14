import type { DecisionDraft, DecisionRecord, Instant, LedgerId, RecallHit, SpaceId, StreamRef } from '@liberty/domain';
import { cleanTitle, threadKey } from '@liberty/domain';
import type { Sql, Tx } from './db/pool';

const BODY_MAX = 2_000;
const RECALL_LIMIT = 8;
const EXCERPT_WORDS = 'MaxWords=24, MinWords=10, StartSel="", StopSel=""';

interface DecisionRow {
  id: string;
  stream_key: string;
  space_id: string | null;
  title: string;
  body: string;
  at: string;
}

const toDecision = (r: DecisionRow): DecisionRecord => ({
  id: r.id,
  streamKey: r.stream_key,
  spaceId: r.space_id as SpaceId | null,
  title: r.title,
  body: r.body,
  at: r.at as Instant,
});

/** Words a search can use. Nothing else reaches the query, so no operator can be smuggled in through the text. */
export function topicWords(text: string, max = 12): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(words)].slice(0, max);
}

const anyOf = (words: readonly string[]): string => words.map((w) => `'${w}'`).join(' | ');

/** Which Space a conversation belongs to, for deciding which decisions it may see. Null for Main chat and unscoped threads. */
export async function spaceOfStream(sql: Sql, stream: StreamRef): Promise<{ readonly space: string | null; readonly main: boolean }> {
  if (stream.stream === 'companion') return { space: null, main: true };
  if (stream.stream === 'space') return { space: stream.spaceId, main: false };
  const [row] = await sql.rows<{ space_id: string | null }>('SELECT space_id FROM threads WHERE stream_key = $1', [threadKey(stream)]);
  return { space: row?.space_id ?? null, main: false };
}

/**
 * A decision is seen by Main chat everywhere, and by a Space's own conversations. One made without a Space is seen by
 * every conversation, one made in a Space only by that Space's. An unrelated chat does not inherit another Space's work.
 */
export const decisionVisible = (mainParam = 2, spaceParam = 3): string =>
  `($${String(mainParam)}::boolean OR d.space_id IS NULL OR d.space_id = $${String(spaceParam)}::uuid)`;
export const DECISION_VISIBLE = decisionVisible(2, 3);

export async function saveDecision(tx: Tx, draft: DecisionDraft): Promise<DecisionRecord> {
  const key = threadKey(draft.stream);
  const title = cleanTitle(draft.title);
  const body = draft.body.trim();
  if (title === null || body === '') throw new TypeError('A decision needs a title and the words to keep.');
  if (body.length > BODY_MAX) throw new TypeError(`Keep a decision under ${String(BODY_MAX)} characters.`);
  const sources = [...new Set(draft.sources)];
  if (sources.length === 0) throw new TypeError('Choose the messages this decision came from.');
  const rows = await tx.rows<{ id: string; label: string }>('SELECT id, label FROM ledger_active WHERE id = ANY($1::uuid[]) AND stream_key = $2 FOR KEY SHARE', [sources, key]);
  if (rows.length !== sources.length) throw new TypeError('Some of those messages are no longer in this conversation.');
  if (rows.some((r) => r.label === 'external')) throw new TypeError('A decision cannot come from outside content. Say it in your own words in the chat first.');
  const { space } = await spaceOfStream(tx, draft.stream);
  const [saved] = await tx.rows<DecisionRow>(
    `INSERT INTO thread_decisions (id, stream_key, space_id, title, body) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET id = thread_decisions.id RETURNING id, stream_key, space_id, title, body, at`,
    [draft.id, key, space, title, body],
  );
  await tx.rows('INSERT INTO thread_decision_sources (decision_id, ledger_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [draft.id, sources]);
  return toDecision(saved!);
}

export async function deleteDecision(tx: Tx, id: string): Promise<void> {
  await tx.rows('DELETE FROM thread_decisions WHERE id = $1', [id]);
}

/** Decisions that match the words (English stemming + pg_trgm fallback), best first, among those this conversation may see. */
export async function decisionsFor(
  sql: Sql,
  stream: StreamRef,
  words: readonly string[],
  limit = RECALL_LIMIT,
  rawQuery?: string,
): Promise<DecisionRecord[]> {
  if (words.length === 0) return [];
  const { space, main } = await spaceOfStream(sql, stream);
  let rows = await sql.rows<DecisionRow>(
    `SELECT d.id, d.stream_key, d.space_id, d.title, d.body, d.at FROM thread_decisions d, to_tsquery('english', $1) q
     WHERE to_tsvector('english', d.title || ' ' || d.body) @@ q AND ${DECISION_VISIBLE}
     ORDER BY ts_rank(to_tsvector('english', d.title || ' ' || d.body), q) DESC, d.at DESC, d.id LIMIT ${String(limit)}`,
    [anyOf(words), main, space],
  );
  if (rows.length === 0 && rawQuery && rawQuery.trim().length >= 3) {
    rows = await sql.rows<DecisionRow>(
      `SELECT d.id, d.stream_key, d.space_id, d.title, d.body, d.at FROM thread_decisions d
       WHERE similarity(d.title || ' ' || d.body, $1) >= 0.16 AND ${DECISION_VISIBLE}
       ORDER BY similarity(d.title || ' ' || d.body, $1) DESC, d.at DESC, d.id LIMIT ${String(limit)}`,
      [rawQuery.trim().slice(0, 200), main, space],
    );
  }
  return rows.map(toDecision);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** One search over decisions, messages and thread names. The scope only decides which decisions may appear. */
export async function recall(sql: Sql, query: string, scope: StreamRef | null): Promise<RecallHit[]> {
  const q = query.trim().slice(0, 200);
  const words = topicWords(q);
  if (words.length === 0) return [];
  const stream: StreamRef = scope ?? { stream: 'companion' };
  const decisions = await decisionsFor(sql, stream, words, 5, q);
  const ts = anyOf(words);
  const messages = await sql.rows<{ id: string; stream_key: string; at: string; excerpt: string }>(
    `SELECT l.id, l.stream_key, l.at, ts_headline('english', l.content, to_tsquery('english', $1), '${EXCERPT_WORDS}') AS excerpt
     FROM ledger_active l WHERE to_tsvector('english', l.content) @@ to_tsquery('english', $1) AND l.label <> 'external'
     ORDER BY l.at DESC, l.id DESC LIMIT ${String(RECALL_LIMIT)}`,
    [ts],
  );
  const threads = await sql.rows<{ stream_key: string }>(
    `SELECT stream_key FROM threads WHERE title ILIKE $1 ESCAPE '\\' OR similarity(coalesce(title, ''), $2) >= 0.28 ORDER BY created_at DESC LIMIT 5`,
    [`%${escapeLike(q)}%`, q],
  );
  return [
    ...decisions.map((decision): RecallHit => ({ kind: 'decision', decision })),
    ...threads.map((t): RecallHit => ({ kind: 'thread', streamKey: t.stream_key })),
    ...messages.map((m): RecallHit => ({ kind: 'message', streamKey: m.stream_key, ledgerId: m.id as LedgerId, excerpt: m.excerpt, at: m.at as Instant })),
  ];
}
