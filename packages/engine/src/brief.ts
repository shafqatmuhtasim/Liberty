import type { AnyItem, LockdownStatus, StreamRef } from '@liberty/domain';
import type { ItemRow } from './codec';
import { ITEM_COLUMNS, modelText, toItem, WITHHELD } from './codec';
import type { Sql } from './db/pool';
import type { ModelText } from './ports';

/** A field as a model may see it inside the brief: external text never reaches it unpulled. */
export function shown(item: AnyItem, key: string): string {
  if (item.labels[key] === 'external') return WITHHELD;
  const value = key === 'body' ? item.body : (item.fields as Readonly<Record<string, unknown>>)[key];
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

const titleOf = (item: AnyItem): string => {
  for (const key of ['title', 'name', 'goal']) if (Object.hasOwn(item.fields, key)) return shown(item, key);
  return item.kind;
};

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const OPEN_TASK = "kind = 'task' AND lifecycle = 'live' AND fields ->> 'state' IN ('todo', 'doing')";

function topTask(tasks: readonly AnyItem[]): AnyItem | undefined {
  const due = (t: AnyItem) => shown(t, 'due') || '9999-12-31';
  return [...tasks].sort((a, b) => due(a).localeCompare(due(b)) || byId(a, b))[0];
}

/**
 * Deterministic: built only from committed rows, ordered by stable keys, no clock reads, so the same
 * state_version yields the same bytes. The 5-line Life Pulse comes first, then this stream's items.
 */
export async function compileBrief(sql: Sql, stream: StreamRef, at: number): Promise<ModelText> {
  const checkIns = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'check_in' AND lifecycle = 'live' ORDER BY fields ->> 'on' DESC, id DESC LIMIT 3`)).map(toItem);
  const [sleep] = await sql.rows<{ hours: number | null }>(
    `SELECT round(avg(extract(epoch FROM ((fields ->> 'to')::timestamptz - (fields ->> 'from')::timestamptz)) / 3600)::numeric, 1)::float8 AS hours
     FROM (SELECT fields FROM items WHERE kind = 'observation' AND fields ->> 'category' = 'sleep'
           AND fields ->> 'from' IS NOT NULL AND fields ->> 'to' IS NOT NULL ORDER BY fields ->> 'to' DESC, id DESC LIMIT 3) s`,
  );
  const [distraction] = await sql.rows<{ minutes: number | null; days: number }>(
    `SELECT round(avg(m))::float8 AS minutes, count(*)::int AS days FROM (
       SELECT day, sum(coalesce((seconds ->> 'social')::float8, 0) + coalesce((seconds ->> 'gaming')::float8, 0) + coalesce((seconds ->> 'adult')::float8, 0)) / 60 AS m
       FROM day_aggregates GROUP BY day ORDER BY day DESC LIMIT 7) d`,
  );
  const [lock] = await sql.rows<{ status: LockdownStatus }>('SELECT status FROM lockdown_replica');
  const spaces = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'space' AND lifecycle = 'live' ORDER BY id`)).map(toItem);
  const tasks = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE ${OPEN_TASK} ORDER BY id`)).map(toItem);

  const energy = checkIns.length === 0 ? 'no check-ins' : checkIns.map((c) => `${shown(c, 'on')} ${shown(c, 'energy')}`).join(', ');
  const pulse = [
    `Energy: ${energy} · sleep ${sleep?.hours == null ? 'no data' : `${sleep.hours}h avg of last 3`}`,
    `Focus: distraction ${distraction?.minutes == null ? 'no data' : `${distraction.minutes} min/day over ${distraction.days}d`} · lockdown ${lock ? lock.status.lock.state : 'unknown'}`,
    ...spaces
      .map((s) => ({ s, top: topTask(tasks.filter((t) => t.spaceId === s.id)) }))
      .sort((a, b) => titleOf(a.s).localeCompare(titleOf(b.s)) || byId(a.s, b.s))
      .slice(0, 3)
      .map(({ s, top }) => `${titleOf(s)}: #1 ${top ? titleOf(top) : 'nothing open'}`),
  ];
  while (pulse.length < 5) pulse.push('—');

  const spaceId = stream.stream === 'companion' ? null : stream.spaceId;
  const inStream = (spaceId === null ? tasks : tasks.filter((t) => t.spaceId === spaceId))
    .map((t) => `- task ${t.id} [${shown(t, 'state')}] ${titleOf(t)}${shown(t, 'due') ? ` (due ${shown(t, 'due')})` : ''}${t.needsReview ? ' (needs review)' : ''}`);

  return modelText([`# Brief @ v${at}`, '## Life Pulse', ...pulse.map((l, i) => `${i + 1}. ${l}`), '## Open in this stream', ...(inStream.length > 0 ? inStream : ['- nothing open'])].join('\n'));
}
