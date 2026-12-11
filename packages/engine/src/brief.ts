import type { AnyItem, LockdownStatus, StreamRef } from '@liberty/domain';
import { MEMORY_MAX_CHARS } from '@liberty/domain';
import type { ItemRow } from './codec';
import { ITEM_COLUMNS, modelText, toItem, WITHHELD } from './codec';
import type { Sql } from './db/pool';
import { decisionsFor, topicWords } from './recall';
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
const clipLine = (raw: string, max = 160): string => {
  const first = raw.replace(/\s+/g, ' ').trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
};

function topTask(tasks: readonly AnyItem[]): AnyItem | undefined {
  const due = (t: AnyItem) => shown(t, 'due') || '9999-12-31';
  return [...tasks].sort((a, b) => due(a).localeCompare(due(b)) || byId(a, b))[0];
}

/**
 * Deterministic: built only from committed rows, ordered by stable keys, no clock reads, so the same
 * state_version yields the same bytes. Gives Liber full situational awareness upfront (Life Pulse,
 * Spaces with exact IDs, latest Day Plan priorities, Habits, Schedule, Learn tracks, Long-Term Memories,
 * and open stream tasks) so it never wastes tool calls discovering basic workspace structure.
 */
export interface BriefOptions {
  /** The words of the turn, to recall decisions the owner saved earlier on the same subject. */
  readonly topic?: string;
  /** This turn is Plan mode: talk, read, propose. Change nothing. */
  readonly plan?: boolean;
  /** The session reading this brief. Decisions it shows are recorded as read, so forgetting their source cuts the session. */
  readonly session?: string;
}

export async function compileBrief(sql: Sql, stream: StreamRef, at: number, options: BriefOptions = {}): Promise<ModelText> {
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
  const [latestPlan] = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'day_plan' AND lifecycle = 'live' ORDER BY fields ->> 'on' DESC, id DESC LIMIT 1`)).map(toItem);
  const habits = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'habit' AND lifecycle = 'live' ORDER BY id LIMIT 12`)).map(toItem);
  const events = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'event' AND lifecycle = 'live' ORDER BY fields ->> 'start' DESC, id DESC LIMIT 8`)).map(toItem);
  const tracks = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'skill_track' AND lifecycle = 'live' ORDER BY id LIMIT 6`)).map(toItem);
  const [learnSlots] = (await sql.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE kind = 'learn_slots' AND lifecycle = 'live' ORDER BY id LIMIT 1`)).map(toItem);
  // Every memory, oldest first: none ever silently drops out, and the lines already sent keep their place.
  const memories = (
    await sql.rows<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM items
       WHERE kind = 'note' AND lifecycle = 'live'
         AND (fields ->> 'title' LIKE 'Memory ·%' OR fields ->> 'title' LIKE 'Memory:%')
       ORDER BY id`,
    )
  ).map(toItem);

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

  const lines: string[] = [`# Brief @ v${at}`];
  if (options.plan) {
    lines.push(
      '## Mode: Plan',
      '- The owner asked to talk this through first. Read what you need and lay out a short, editable plan. Make no changes, draft nothing and start nothing: every change is refused until they press Start. Say what you would do and end by asking for Start.',
    );
  }
  lines.push('## Life Pulse', ...pulse.map((l, i) => `${i + 1}. ${l}`));

  if (spaces.length === 0 && tasks.length === 0 && tracks.length === 0) {
    lines.push(
      '## Workspace State',
      '- Fresh empty workspace (0 spaces, 0 tasks). If the user is getting started, guide a crisp 60-second setup to create their real Spaces and today’s 1–3 priorities.',
    );
  } else {
    lines.push('## Spaces');
    if (spaces.length === 0) {
      lines.push('- none yet');
    } else {
      for (const s of [...spaces].sort((a, b) => titleOf(a).localeCompare(titleOf(b)) || byId(a, b))) {
        const openCount = tasks.filter((t) => t.spaceId === s.id).length;
        const bodyNote = clipLine(shown(s, 'body'), 100);
        lines.push(`- ${titleOf(s)} (id: ${s.id} · ${openCount} open${bodyNote ? ` · ${bodyNote}` : ''})`);
      }
    }
  }

  if (latestPlan && latestPlan.kind === 'day_plan') {
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const pinned = latestPlan.fields.priorities.map((pid, idx) => {
      const t = taskMap.get(pid);
      return `${idx + 1}. ${t ? `${titleOf(t)} [${shown(t, 'state')}]` : pid} (id: ${pid})`;
    });
    lines.push(`## Latest Day Plan (${shown(latestPlan, 'on')})`, ...pinned);
  }

  const spaceId = stream.stream === 'companion' ? null : stream.spaceId;
  const inStream = (spaceId === null ? tasks : tasks.filter((t) => t.spaceId === spaceId))
    .slice(0, 40)
    .map((t) => `- task ${t.id} [${shown(t, 'state')}${shown(t, 'size') === 'micro' ? ', micro' : ''}] ${titleOf(t)}${shown(t, 'due') ? ` (due ${shown(t, 'due')})` : ''}${t.needsReview ? ' (needs review)' : ''}`);
  lines.push('## Open in this stream', ...(inStream.length > 0 ? inStream : ['- nothing open']));

  if (habits.length > 0) {
    lines.push(
      '## Habits',
      ...habits.map((h) => `- habit ${h.id} [${shown(h, 'direction')} · ${shown(h, 'perWeek')}/wk] ${titleOf(h)}`),
    );
  }

  if (events.length > 0) {
    lines.push(
      '## Scheduled Blocks',
      ...events.map((e) => `- event ${e.id} ${shown(e, 'start')} (${shown(e, 'minutes')}m, ${shown(e, 'flex')}) ${titleOf(e)}`),
    );
  }

  if (tracks.length > 0 || learnSlots) {
    lines.push('## Learn Tracks');
    if (learnSlots && learnSlots.kind === 'learn_slots') {
      lines.push(`- learn_slots (id: ${learnSlots.id}) first=${learnSlots.fields.first ?? 'null'} second=${learnSlots.fields.second ?? 'null'}`);
    } else {
      lines.push('- learn_slots: none yet (create one when adding a track)');
    }
    for (const tr of tracks) {
      if (tr.kind !== 'skill_track') continue;
      const subs = tr.fields.graph.subskills.map((s) => `${s.id}:${s.name}`).join(', ');
      lines.push(`- track ${tr.id} [${shown(tr, 'phase')}] ${titleOf(tr)} — subskills: ${subs}`);
    }
  }

  if (memories.length > 0) {
    lines.push('## Long-Term Memory (durable facts & patterns)');
    for (const m of memories) {
      const topic = titleOf(m).replace(/^Memory\s*[·:]\s*/i, '');
      const full = shown(m, 'body').replace(/\s+/g, ' ').trim();
      if (full.length <= MEMORY_MAX_CHARS) {
        lines.push(`- [${topic}] (note ${m.id}): ${full || '(empty)'}`);
      } else {
        // Written longer than a memory holds, by hand or before the limit: Liber sees the start and is asked to rewrite it.
        lines.push(`- [${topic}] (note ${m.id}) [too long: ${String(full.length)} characters, rewrite it under ${String(MEMORY_MAX_CHARS)}; cat the note for all of it]: ${clipLine(full, MEMORY_MAX_CHARS)}`);
      }
    }
  }

  const recalled = await decisionsFor(sql, stream, topicWords(options.topic ?? ''), 4);
  if (recalled.length > 0) {
    lines.push('## Decisions you saved earlier on this subject (the owner’s own words, from past conversations)');
    for (const d of recalled) lines.push(`- [${clipLine(d.title, 80)}] (${d.at.slice(0, 10)}, in ${d.streamKey}): ${clipLine(d.body, 400)}`);
    if (options.session) {
      await sql.rows(
        'INSERT INTO session_reads (session_id, ledger_id) SELECT $1, ledger_id FROM thread_decision_sources WHERE decision_id = ANY($2::uuid[]) ON CONFLICT DO NOTHING',
        [options.session, recalled.map((d) => d.id)],
      );
    }
  }

  return modelText(lines.join('\n'));
}
