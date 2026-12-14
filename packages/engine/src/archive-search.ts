import type { SpaceId, StreamRef } from '@liberty/domain';
import { shown } from './brief';
import type { ItemRow } from './codec';
import { ITEM_COLUMNS, modelText, toItem } from './codec';
import type { Sql } from './db/pool';
import { decisionsFor, topicWords } from './recall';
import type { ModelText } from './ports';

export interface ArchiveSearchOptions {
  readonly spaceId?: SpaceId | null;
  readonly stream?: StreamRef;
  readonly limit?: number;
}

const clip = (s: string, max = 200): string => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/**
 * Deep archive search combining PostgreSQL `'english'` FTS stemming and `pg_trgm` fuzzy similarity
 * across live items (excluding `needs_review` and superseded memories), visible decisions, clean Library
 * artifacts, and clean ledger messages. Any external item fields remain withheld.
 */
export async function archiveSearch(sql: Sql, rawQuery: string, opts: ArchiveSearchOptions = {}): Promise<ModelText> {
  const query = rawQuery.trim().slice(0, 200);
  if (query.length < 2) return modelText('(query too short)');
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 8), 1), 25);
  const words = topicWords(query);
  const tsQuery = words.map((w) => `'${w}'`).join(' | ');
  const sections: string[] = [];

  // 1. Live items (including typed `memory` items, tasks, notes, projects, excluding superseded & needs_review).
  const spaceId = opts.spaceId ?? null;
  let itemRows = tsQuery
    ? await sql.rows<ItemRow & { rank: number }>(
        `SELECT ${ITEM_COLUMNS}, ts_rank(tsv, to_tsquery('english', $1)) AS rank
         FROM items
         WHERE lifecycle = 'live'
           AND needs_review = false
           AND NOT (kind = 'memory' AND fields ->> 'supersededBy' IS NOT NULL)
           AND ($2::uuid IS NULL OR space_id IS NULL OR space_id = $2)
           AND tsv @@ to_tsquery('english', $1)
         ORDER BY rank DESC, version DESC, id
         LIMIT $3`,
        [tsQuery, spaceId, limit],
      )
    : [];
  if (itemRows.length === 0) {
    itemRows = await sql.rows<ItemRow & { rank: number }>(
      `SELECT ${ITEM_COLUMNS},
              similarity(coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', fields ->> 'goal', '') || ' ' || left(body, 500), $1) AS rank
       FROM items
       WHERE lifecycle = 'live'
         AND needs_review = false
         AND NOT (kind = 'memory' AND fields ->> 'supersededBy' IS NOT NULL)
         AND ($2::uuid IS NULL OR space_id IS NULL OR space_id = $2)
         AND similarity(coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', fields ->> 'goal', '') || ' ' || left(body, 500), $1) >= 0.12
       ORDER BY rank DESC, id
       LIMIT $3`,
      [query, spaceId, limit],
    );
  }
  if (itemRows.length > 0) {
    const lines = itemRows.map((r) => {
      const item = toItem(r);
      const headKey = Object.hasOwn(item.fields, 'topic')
        ? 'topic'
        : Object.hasOwn(item.fields, 'title')
          ? 'title'
          : Object.hasOwn(item.fields, 'name')
            ? 'name'
            : 'goal';
      const label = shown(item, headKey) || item.kind;
      const body = clip(shown(item, 'body'), 180);
      return `- [${item.kind}] ${label} (${item.id})${body ? `: ${body}` : ''}`;
    });
    sections.push(`## Items & Memories\n${lines.join('\n')}`);
  }

  // 2. Visible Decisions
  const stream: StreamRef = opts.stream ?? (spaceId ? { stream: 'space', spaceId } : { stream: 'companion' });
  const decs = words.length > 0 ? await decisionsFor(sql, stream, words, Math.min(limit, 6), query) : [];
  if (decs.length > 0) {
    sections.push(
      `## Decisions\n${decs.map((d) => `- [${clip(d.title, 80)}] (${d.at.slice(0, 10)}, ${d.streamKey}): ${clip(d.body, 180)}`).join('\n')}`,
    );
  }

  // 3. Clean Artifacts
  let artRows = tsQuery
    ? await sql.rows<{ id: string; kind: string; title: string; head_rev: number; excerpt: string }>(
        `SELECT id, kind, title, head_rev, left(search_text, 200) AS excerpt
         FROM artifacts
         WHERE lifecycle = 'live' AND needs_review = false AND label <> 'external'
           AND ($2::uuid IS NULL OR space_id IS NULL OR space_id = $2)
           AND to_tsvector('english', title || ' ' || search_text) @@ to_tsquery('english', $1)
         ORDER BY updated_at DESC, id
         LIMIT $3`,
        [tsQuery, spaceId, Math.min(limit, 6)],
      )
    : [];
  if (artRows.length === 0) {
    artRows = await sql.rows<{ id: string; kind: string; title: string; head_rev: number; excerpt: string }>(
      `SELECT id, kind, title, head_rev, left(search_text, 200) AS excerpt
       FROM artifacts
       WHERE lifecycle = 'live' AND needs_review = false AND label <> 'external'
         AND ($2::uuid IS NULL OR space_id IS NULL OR space_id = $2)
         AND similarity(title || ' ' || left(search_text, 500), $1) >= 0.14
       ORDER BY similarity(title || ' ' || left(search_text, 500), $1) DESC, id
       LIMIT $3`,
      [query, spaceId, Math.min(limit, 6)],
    );
  }
  if (artRows.length > 0) {
    sections.push(
      `## Artifacts\n${artRows.map((a) => `- [${a.kind}] ${clip(a.title, 80)} (${a.id}, rev ${String(a.head_rev)}): ${clip(a.excerpt, 140)}`).join('\n')}`,
    );
  }

  // 4. Clean History Messages
  if (tsQuery) {
    const ledgerRows = await sql.rows<{ id: string; stream_key: string; at: string; excerpt: string }>(
      `SELECT id, stream_key, at,
              ts_headline('english', content, to_tsquery('english', $1), 'MaxWords=24, MinWords=8, StartSel="", StopSel=""') AS excerpt
       FROM ledger_active
       WHERE label <> 'external' AND to_tsvector('english', content) @@ to_tsquery('english', $1)
       ORDER BY at DESC, id DESC
       LIMIT $2`,
      [tsQuery, Math.min(limit, 6)],
    );
    if (ledgerRows.length > 0) {
      sections.push(
        `## Past Conversations\n${ledgerRows.map((m) => `- (${m.at.slice(0, 10)}, ${m.stream_key}, ${m.id}): ${clip(m.excerpt, 180)}`).join('\n')}`,
      );
    }
  }

  return modelText(sections.length > 0 ? sections.join('\n\n') : '(no archive matches)');
}
