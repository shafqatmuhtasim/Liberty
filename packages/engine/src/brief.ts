import type { AnyItem, LockdownStatus, StreamRef } from '@liberty/domain';
import { MEMORY_MAX_CHARS } from '@liberty/domain';
import type { ItemRow } from './codec';
import { ITEM_COLUMNS, modelText, toItem, WITHHELD } from './codec';
import type { Sql } from './db/pool';
import { decisionVisible, spaceOfStream } from './recall';
import type { ModelText } from './ports';

/** A field as a model may see it inside the brief: external text never reaches it unpulled. */
export function shown(item: AnyItem, key: string): string {
  if (item.labels[key] === 'external') return WITHHELD;
  const value = key === 'body' ? item.body : (item.fields as Readonly<Record<string, unknown>>)[key];
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

const titleOf = (item: AnyItem): string => {
  for (const key of ['title', 'name', 'goal', 'topic']) if (Object.hasOwn(item.fields, key)) return shown(item, key);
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

export interface BriefOptions {
  /** Kept in signature for compatibility; intentionally ignored inside `compileBrief` so consecutive turns keep an identical KV prompt cache prefix. */
  readonly topic?: string;
  /** This turn is Plan mode: talk, read, propose. Change nothing. */
  readonly plan?: boolean;
  /** The session reading this brief. Decisions it shows are recorded as read, so forgetting their source cuts the session. */
  readonly session?: string;
}

const MAX_CORE_MEMORIES = 12;
const CORE_CHAR_BUDGET = 3_600;
const MAX_MAP_MEMORIES = 45;

/**
 * Deterministic, cache-frozen Life Map compiler: built purely from committed rows, sorted by stable keys,
 * zero clock or per-turn topic dependencies so consecutive turns on the same `state_version` yield byte-identical prompts.
 */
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

  const memoryItems = (
    await sql.rows<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM items
       WHERE kind = 'memory' AND lifecycle = 'live' AND needs_review = false
         AND (fields ->> 'supersededBy' IS NULL)
       ORDER BY fields ->> 'topic', id`,
    )
  ).map(toItem);

  const legacyNotes = (
    await sql.rows<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM items
       WHERE kind = 'note' AND lifecycle = 'live' AND needs_review = false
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

  // Tier 1: Executive Core (pinned / core memories rendered in full up to bounded character cap).
  const coreMemories = memoryItems.filter((m) => m.kind === 'memory' && (m.fields.pinned || m.fields.category === 'core'));
  const mapMemories = memoryItems.filter((m) => m.kind === 'memory' && !m.fields.pinned && m.fields.category !== 'core');

  if (coreMemories.length > 0) {
    const coreLines: string[] = [];
    let used = 0;
    for (const m of coreMemories.slice(0, MAX_CORE_MEMORIES)) {
      const cat = shown(m, 'category') || 'core';
      const topic = shown(m, 'topic') || 'Memory';
      const full = clipLine(shown(m, 'body'), MEMORY_MAX_CHARS) || '(empty)';
      const row = `- [${cat}] ${topic} (memory ${m.id}): ${full}`;
      if (coreLines.length > 0 && used + row.length > CORE_CHAR_BUDGET) break;
      used += row.length;
      coreLines.push(row);
    }
    if (coreLines.length > 0) {
      lines.push('## Executive Core (pinned memories)', ...coreLines);
    }
  }

  // Tier 2: Compact Life Map index (memories + stream-visible decisions + clean artifacts + named threads).
  const mapEntries: string[] = [];
  for (const m of mapMemories.slice(0, MAX_MAP_MEMORIES)) {
    const cat = shown(m, 'category') || 'preference';
    const topic = shown(m, 'topic') || 'Memory';
    const gist = clipLine(shown(m, 'body'), 90);
    mapEntries.push(`- [${cat}] ${topic} (memory ${m.id})${gist ? ` — ${gist}` : ''}`);
  }
  const noteRoom = Math.max(0, MAX_MAP_MEMORIES - mapEntries.length);
  for (const m of legacyNotes.slice(0, noteRoom)) {
    const topic = titleOf(m).replace(/^Memory\s*[·:]\s*/i, '') || 'Memory';
    const gist = clipLine(shown(m, 'body'), 90);
    mapEntries.push(`- [preference] ${topic} (note ${m.id})${gist ? ` — ${gist}` : ''}`);
  }

  const { space: streamSpace, main } = await spaceOfStream(sql, stream);
  const recentDecisions = await sql.rows<{ id: string; stream_key: string; title: string; body: string; at: string }>(
    `SELECT d.id, d.stream_key, d.title, d.body, d.at
     FROM thread_decisions d
     WHERE ${decisionVisible(1, 2)}
     ORDER BY d.at DESC, d.id DESC
     LIMIT 12`,
    [main, streamSpace],
  );
  if (recentDecisions.length > 0 && options.session) {
    await sql.rows(
      'INSERT INTO session_reads (session_id, ledger_id) SELECT $1, ledger_id FROM thread_decision_sources WHERE decision_id = ANY($2::uuid[]) ON CONFLICT DO NOTHING',
      [options.session, recentDecisions.map((d) => d.id)],
    );
  }
  for (const d of recentDecisions) {
    mapEntries.push(`- decision [${clipLine(d.title, 80)}] (${d.at.slice(0, 10)}, in ${d.stream_key}): ${clipLine(d.body, 240)}`);
  }

  const recentArtifacts = await sql.rows<{ id: string; kind: string; title: string; head_rev: number }>(
    `SELECT id, kind, title, head_rev
     FROM artifacts
     WHERE lifecycle = 'live' AND needs_review = false AND label <> 'external'
     ORDER BY updated_at DESC, id DESC
     LIMIT 12`,
  );
  for (const a of recentArtifacts) {
    mapEntries.push(`- artifact [${a.kind}] ${clipLine(a.title, 80)} (${a.id}, rev ${String(a.head_rev)})`);
  }

  const recentThreads = await sql.rows<{ stream_key: string; title: string }>(
    `SELECT stream_key, title
     FROM threads
     WHERE archived_at IS NULL AND title IS NOT NULL AND title <> ''
     ORDER BY created_at DESC, stream_key
     LIMIT 10`,
  );
  for (const t of recentThreads) {
    mapEntries.push(`- thread ${t.stream_key}: ${clipLine(t.title, 80)}`);
  }

  if (mapEntries.length > 0) {
    lines.push('## Life Map (index — use cat/rg/artifact read for full details)', ...mapEntries);
  }

  return modelText(lines.join('\n'));
}
