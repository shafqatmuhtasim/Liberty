import type { CardMeta, Delta, MetricName, MetricSeries, StateVersion, SyncEntity, IsoDate } from '@liberty/domain';
import type { ItemRow, KindRegistry } from './codec';
import { ITEM_COLUMNS, toItem } from './codec';
import { loadProposal, loadReceipt } from './commit';
import type { Sql } from './db/pool';
import { listThreads, loadThread } from './threads';

interface CardRow {
  id: string;
  source: string;
  space_id: string | null;
  urgency: CardMeta['urgency'];
  rule: string | null;
  event: CardMeta['event'];
}
const CARD_COLUMNS = 'id, source, space_id, urgency, rule, event';
const toCardMeta = (r: CardRow): CardMeta => ({ id: r.id, source: r.source, spaceId: r.space_id, urgency: r.urgency, rule: r.rule, event: r.event }) as unknown as CardMeta;

/** Everything a fresh replica needs. Receipts are history, so a reset carries none of them. */
async function snapshot(sql: Sql, device: string): Promise<SyncEntity[]> {
  const items = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items ORDER BY id`)).map((r) => ({ e: 'item', v: toItem(r) }) as const);
  const cards = (await sql.rows<CardRow>(`SELECT ${CARD_COLUMNS} FROM mirror_cards ORDER BY id`)).map((r) => ({ e: 'card', v: toCardMeta(r) }) as const);
  const proposals: SyncEntity[] = [];
  for (const { id } of await sql.rows<{ id: string }>("SELECT id FROM proposals WHERE status = 'pending' ORDER BY id")) {
    const p = await loadProposal(sql, id);
    if (p) proposals.push({ e: 'proposal', v: p });
  }
  const threads = (await listThreads(sql, device)).map((v) => ({ e: 'thread', v }) as const);
  return [...items, ...cards, ...proposals, ...threads];
}

/**
 * Feed rows after `since`, collapsed per entity, joined to CURRENT rows in one snapshot. The feed
 * holds no content, so a forgotten row can only come back as `purged`. A cursor the feed cannot
 * serve (pruned below feed_floor, or ahead of this database) gets a full reset.
 */
export async function changesSince(sql: Sql, kinds: KindRegistry, since: StateVersion, device: string): Promise<Delta> {
  const [clock] = await sql.rows<{ version: number; feed_floor: number }>('SELECT version, feed_floor FROM state_clock');
  const to = (clock?.version ?? 0) as StateVersion;
  if (since < (clock?.feed_floor ?? 0) || since > to) return { to, upserts: await snapshot(sql, device), purged: [], reset: true };

  const feed = await sql.rows<{ entity: SyncEntity['e'] | 'ledger'; entity_id: string; op: 'upsert' | 'purge' }>(
    `SELECT DISTINCT ON (entity, entity_id) entity, entity_id, op FROM change_feed WHERE version > $1
     ORDER BY entity, entity_id, version DESC`,
    [since],
  );
  const upserts: SyncEntity[] = [];
  const purged: { e: SyncEntity['e'] | 'ledger'; id: string }[] = [];
  const announced: string[] = [];
  for (const f of feed) {
    // Chat rows stay RAM-only on devices: the feed announces new ones but only ever ships their purge.
    if (f.entity === 'ledger') {
      if (f.op === 'purge') purged.push({ e: 'ledger', id: f.entity_id });
      else announced.push(f.entity_id);
      continue;
    }
    const current = await load(sql, kinds, f.entity, f.entity_id, device);
    if (current) upserts.push(current);
    else purged.push({ e: f.entity, id: f.entity_id });
  }
  const refresh = await streamsOf(sql, announced);
  return { to, upserts, purged, reset: false, ...(refresh.length > 0 ? { refresh } : {}) };
}

/** The conversations new messages landed in, so a device that has them open can reload them. */
async function streamsOf(sql: Sql, ledgerIds: readonly string[]): Promise<string[]> {
  if (ledgerIds.length === 0) return [];
  const rows = await sql.rows<{ stream_key: string }>('SELECT DISTINCT stream_key FROM ledger_active WHERE id = ANY($1::uuid[]) ORDER BY stream_key', [ledgerIds]);
  return rows.map((r) => r.stream_key);
}

async function load(sql: Sql, kinds: KindRegistry, entity: SyncEntity['e'], id: string, device: string): Promise<SyncEntity | null> {
  switch (entity) {
    case 'item': {
      const [r] = await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = $1`, [id]);
      return r ? { e: 'item', v: toItem(r) } : null;
    }
    case 'card': {
      const [r] = await sql.rows<CardRow>(`SELECT ${CARD_COLUMNS} FROM mirror_cards WHERE id = $1`, [id]);
      return r ? { e: 'card', v: toCardMeta(r) } : null;
    }
    case 'proposal': {
      const p = await loadProposal(sql, id);
      return p ? { e: 'proposal', v: p } : null;
    }
    case 'receipt': {
      const r = await loadReceipt(sql, kinds, id);
      return r ? { e: 'receipt', v: r } : null;
    }
    case 'thread': {
      const t = await loadThread(sql, id, device);
      return t ? { e: 'thread', v: t } : null;
    }
  }
}

const DISTRACTION = "coalesce((seconds ->> 'social')::float8, 0) + coalesce((seconds ->> 'gaming')::float8, 0) + coalesce((seconds ->> 'adult')::float8, 0)";

/** One value per UTC day, or null. Missing days are drawn as gaps, never interpolated. */
const METRIC_SQL: Readonly<Record<MetricName, string>> = {
  sleep_hours: `SELECT ((fields ->> 'to')::timestamptz AT TIME ZONE 'UTC')::date AS day,
      sum(extract(epoch FROM ((fields ->> 'to')::timestamptz - (fields ->> 'from')::timestamptz)) / 3600)::float8 AS value
    FROM items WHERE kind = 'observation' AND lifecycle = 'live' AND fields ->> 'category' = 'sleep'
      AND fields ->> 'from' IS NOT NULL AND fields ->> 'to' IS NOT NULL GROUP BY 1`,
  mood: `SELECT (fields ->> 'on')::date AS day, avg((fields ->> 'mood')::float8)::float8 AS value
    FROM items WHERE kind = 'check_in' AND lifecycle = 'live' AND fields ->> 'mood' IS NOT NULL GROUP BY 1`,
  coding_minutes: `SELECT day, sum(coalesce((seconds ->> 'coding')::float8, 0)) / 60 AS value FROM day_aggregates GROUP BY 1`,
  distraction_minutes: `SELECT day, sum(${DISTRACTION}) / 60 AS value FROM day_aggregates GROUP BY 1`,
  habit_hit_rate: `SELECT (fields ->> 'on')::date AS day, avg(CASE WHEN fields ->> 'result' = 'done' THEN 1 ELSE 0 END)::float8 AS value
    FROM items WHERE kind = 'habit_log' AND lifecycle = 'live' GROUP BY 1`,
  tasks_done: `SELECT (c.at AT TIME ZONE 'UTC')::date AS day, count(*)::float8 AS value
    FROM command_log c, jsonb_array_elements(c.entries) e
    WHERE e ->> 'kind' = 'task' AND NOT (e ->> 'undone')::boolean AND e -> 'after' -> 'values' ->> 'state' = 'done' GROUP BY 1`,
};

export async function metricSeries(sql: Sql, metric: MetricName, days: number): Promise<MetricSeries> {
  const span = Math.max(1, Math.min(366, Math.floor(days)));
  const rows = await sql.rows<{ day: IsoDate; value: number | null }>(
    `WITH m AS (${METRIC_SQL[metric]})
     SELECT to_char(d, 'YYYY-MM-DD') AS day, m.value
     FROM generate_series((now() AT TIME ZONE 'UTC')::date - ($1::int - 1), (now() AT TIME ZONE 'UTC')::date, interval '1 day') AS d
     LEFT JOIN m ON m.day = d::date ORDER BY d`,
    [span],
  );
  return { metric, points: rows, missingDays: rows.filter((r) => r.value === null).length };
}
