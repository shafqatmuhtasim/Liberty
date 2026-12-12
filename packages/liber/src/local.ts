import type { BackendId } from '@liberty/domain';
import { isSkillRequest } from '@liberty/domain';
import type { ModelText } from '@liberty/engine/ports';
import type { ModelBackend, ModelEvent, ModelRequest } from './liber';
import type { ToolHost, ToolName } from './tools';

export interface LocalCompanionOptions {
  readonly id?: BackendId;
  readonly now?: () => Date;
  /** Delay between streamed words, so replies type out. 0 streams at once. */
  readonly paceMs?: number;
}

interface Space {
  readonly id: string;
  readonly name: string;
}
interface Task {
  readonly id: string;
  readonly spaceId: string | null;
  readonly title: string;
  readonly state: string;
  readonly due: string | null;
}
interface Habit {
  readonly id: string;
  readonly title: string;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const STOP = new Set(['the', 'and', 'for', 'with', 'task', 'tasks', 'mark', 'done', 'finished', 'complete', 'completed', 'move', 'push', 'to', 'my', 'that', 'this', 'just', 'please', 'maybe', 'today', 'tomorrow', 'start', 'working', 'on', 'did', 'have', 'was', 'from', 'next', 'week']);

const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const prettyDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const clock = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const capitalize = (s: string) => (s === '' ? s : s[0]!.toUpperCase() + s.slice(1));
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length >= 3 && !STOP.has(w)) ?? [];

/** The engine's sql() answers as TSV with a header row. */
function parseTsv(text: string): Record<string, string | null>[] | null {
  if (/^(?:sql error|session cut)/.test(text)) return null;
  const [head, ...rows] = text.split('\n');
  const cols = (head ?? '').split('\t');
  return rows.filter((r) => r !== '').map((r) => {
    const cells = r.split('\t');
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] === undefined || cells[i] === 'NULL' ? null : cells[i]!]));
  });
}

/** today, tonight, tomorrow, next week, weekday names, "in N days", or YYYY-MM-DD. */
export function parseDue(text: string, now: Date): { readonly due: string; readonly phrase: string } | null {
  const t = text.toLowerCase();
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (iso) return { due: iso[1]!, phrase: iso[0] };
  const at = (days: number) => isoDate(new Date(now.getTime() + days * DAY_MS));
  const rel = /\b(today|tonight|tomorrow|next week|in (\d{1,2}) days?)\b/.exec(t);
  if (rel) {
    const days = rel[1] === 'tomorrow' ? 1 : rel[1] === 'next week' ? 7 : rel[2] ? Number(rel[2]) : 0;
    return { due: at(days), phrase: rel[0] };
  }
  const wd = /\b(?:on |this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(t);
  if (wd) {
    const diff = (WEEKDAYS.indexOf(wd[1] as (typeof WEEKDAYS)[number]) - now.getDay() + 7) % 7 || 7;
    return { due: at(diff), phrase: wd[0] };
  }
  return null;
}

export function parseMinutes(text: string): number {
  const t = text.toLowerCase();
  if (/\bhalf an? hour\b/.test(t)) return 30;
  if (/\ban hour\b/.test(t)) return 60;
  const m = /(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/.exec(t);
  if (!m) return 45;
  const n = Number(m[1]);
  return Math.max(5, Math.round(m[2]!.startsWith('h') ? n * 60 : n));
}

function bestTask(tasks: readonly Task[], text: string): Task | null {
  const want = new Set(words(text));
  let best: { task: Task; score: number } | null = null;
  for (const task of tasks) {
    const own = words(task.title);
    const hits = own.filter((w) => want.has(w)).length;
    if (hits === 0) continue;
    const score = hits / own.length + (task.state === 'doing' ? 0.01 : 0);
    if (!best || score > best.score) best = { task, score };
  }
  return best?.task ?? null;
}

function rankOpen(tasks: readonly Task[]): Task[] {
  const open = tasks.filter((t) => t.state === 'todo' || t.state === 'doing');
  return open.sort(
    (a, b) => Number(b.state === 'doing') - Number(a.state === 'doing') || (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31') || a.id.localeCompare(b.id),
  );
}

/** What the record tool reported, read back from its closed-vocabulary receipt line. */
type Said =
  | { readonly kind: 'committed' }
  | { readonly kind: 'proposed'; readonly reason: string }
  | { readonly kind: 'diary_only' }
  | { readonly kind: 'rejected'; readonly why: string };

function saidOf(note: string): Said | null {
  if (note.startsWith('committed')) return { kind: 'committed' };
  const proposed = /^proposed \S+ \((\w+)\)/.exec(note);
  if (proposed) return { kind: 'proposed', reason: proposed[1]! };
  if (note.startsWith('kept in the diary')) return { kind: 'diary_only' };
  const rejected = /^rejected: (.+)$/.exec(note);
  return rejected ? { kind: 'rejected', why: rejected[1]!.replaceAll('_', ' ') } : null;
}

function outcomeLine(o: Said | null, done: string): string {
  if (o === null) return "I couldn't reach your data just now, so nothing changed.";
  switch (o.kind) {
    case 'committed':
      return done;
    case 'proposed':
      return o.reason === 'hedged'
        ? 'You sounded unsure, so I left it as a suggestion. Accept it when you are ready.'
        : o.reason === 'remember'
          ? 'Want me to remember this? It is waiting for your yes.'
          : 'This conversation touched outside text, so the change is waiting for your OK.';
    case 'diary_only':
      return 'That sounded like a vent, so I kept it in the diary and changed nothing. I am here if you want to talk it through.';
    case 'rejected':
      return `I couldn't save that (${o.why}).`;
  }
}

class Turn {
  #calls = 0;
  #spaces: Space[] | null = null;
  #tasks: Task[] | null = null;

  constructor(
    readonly tools: ToolHost,
    readonly now: Date,
  ) {}

  call(name: ToolName, args: unknown): Promise<ModelText> {
    return this.tools.call(name, args, `local-${++this.#calls}`);
  }

  async spaces(): Promise<Space[]> {
    if (this.#spaces) return this.#spaces;
    const rows = parseTsv(await this.call('sql', { query: "SELECT id, fields ->> 'name' AS name FROM vfs.items WHERE kind = 'space' AND lifecycle = 'live' ORDER BY fields ->> 'name', id" }));
    const spaces = rows
      ? rows.map((r) => ({ id: r['id'] ?? '', name: r['name'] ?? 'Untitled' }))
      : [...(await this.call('ls', { path: '/spaces' })).matchAll(/^space (\S+) (.*)$/gm)].map((m) => ({ id: m[1]!, name: m[2]! }));
    this.#spaces = spaces;
    return spaces;
  }

  async tasks(): Promise<Task[]> {
    if (this.#tasks) return this.#tasks;
    const rows = parseTsv(
      await this.call('sql', {
        query: "SELECT id, space_id, fields ->> 'title' AS title, fields ->> 'state' AS state, fields ->> 'due' AS due FROM vfs.items WHERE kind = 'task' AND lifecycle = 'live' ORDER BY id",
      }),
    );
    let out: Task[] = [];
    if (rows) {
      out = rows.map((r) => ({ id: r['id'] ?? '', spaceId: r['space_id'] ?? null, title: r['title'] ?? '(withheld)', state: r['state'] ?? 'todo', due: r['due'] ?? null }));
    } else {
      for (const s of await this.spaces()) {
        const listing = await this.call('ls', { path: `/spaces/${s.id}` });
        for (const m of listing.matchAll(/^task (\S+) (.*)$/gm)) out.push({ id: m[1]!, spaceId: s.id, title: m[2]!, state: 'todo', due: null });
      }
    }
    this.#tasks = out;
    return out;
  }

  async habits(): Promise<Habit[]> {
    const rows = parseTsv(await this.call('sql', { query: "SELECT id, fields ->> 'title' AS title FROM vfs.items WHERE kind = 'habit' AND lifecycle = 'live' ORDER BY fields ->> 'title', id" }));
    return (rows ?? []).map((r) => ({ id: r['id'] ?? '', title: r['title'] ?? '' }));
  }

  async record(stance: string, ops: readonly unknown[]): Promise<Said | null> {
    return saidOf(await this.call('record', { stance, ops }));
  }

  spaceName(spaces: readonly Space[], id: string | null): string {
    return spaces.find((s) => s.id === id)?.name ?? 'no space';
  }

  mentionedSpace(spaces: readonly Space[], text: string): Space | null {
    const t = text.toLowerCase();
    return spaces.find((s) => new RegExp(`\\b${s.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) ?? null;
  }

  get today(): string {
    return isoDate(this.now);
  }
}

async function* planDay(turn: Turn): AsyncGenerator<string, void, undefined> {
  yield 'Let me look at what is open. ';
  const [spaces, tasks] = [await turn.spaces(), await turn.tasks()];
  const top = rankOpen(tasks).slice(0, 3);
  if (top.length === 0) {
    yield 'Nothing is open right now. Tell me one thing you want to get done today and I will add it.';
    return;
  }
  const plans = parseTsv(
    await turn.call('sql', { query: `SELECT id, fields -> 'priorities' AS priorities FROM vfs.items WHERE kind = 'day_plan' AND lifecycle = 'live' AND fields ->> 'on' = '${turn.today}' ORDER BY id` }),
  );
  const existing = plans?.[0] ?? null;
  const priorities = top.map((t) => t.id);
  let outcome: Said | null = { kind: 'committed' };
  if (!existing) outcome = await turn.record('clear', [{ op: 'create', kind: 'day_plan', spaceId: null, fields: { on: turn.today, priorities } }]);
  else if (existing['priorities'] !== JSON.stringify(priorities)) outcome = await turn.record('clear', [{ op: 'patch', id: existing['id'], set: { priorities } }]);
  await turn.call('show', { block: { type: 'priority_stack', params: { on: turn.today } } });

  const carried = (t: Task) => t.due !== null && t.due < turn.today;
  const lines = top.map((t, i) => `${i + 1}. **${t.title}** — ${turn.spaceName(spaces, t.spaceId)}${t.due ? `, ${carried(t) ? 'carried from' : 'due'} ${prettyDate(t.due)}` : ''}${t.state === 'doing' ? ' · in progress' : ''}`);
  yield `\n\n### Today, in order\n${lines.join('\n')}\n\n`;
  yield outcome?.kind === 'committed' ? `Start with **${top[0]!.title}**. One focused block, then check back in.` : outcomeLine(outcome, '');
  const left = rankOpen(tasks).length - top.length;
  if (left > 0) yield ` ${left} other task${left === 1 ? ' is' : 's are'} parked for later.`;
}

function splitDumpClauses(raw: string): string[] {
  const cleaned = raw
    .replace(/^(?:(?:hey|ok|okay|please|pls|liber|can you|could you|would you|i think|maybe|perhaps|probably|possibly)[,\s]+)+/i, '')
    .replace(/^(?:brain ?dump|dump|tasks|todos|to-dos|add tasks?)[:\s-]+/i, '')
    .replace(/^(?:add|create|new|put)(?: a| an)?(?: new)?(?: micro| quick| small)?(?: task| todo| to-do)?(?: to| for| in)?[:\s]+/i, '')
    .replace(/^(?:remind me to|i (?:need|have|gotta|got) to|todo|to-do|task)[:\s]+/i, '')
    .trim();
  if (!/(?:,\s*(?:and\s+)?|;\s*|\band also\b|\bthen\b)/i.test(cleaned)) return [cleaned];
  const parts = cleaned
    .split(/(?:;\s*|,\s*and\s+|,\s+|\s+and also\s+|\s+also\s+)/i)
    .map((p) => p.replace(/^(?:and|to)\s+/i, '').trim())
    .filter((p) => p.length >= 3);
  return parts.length >= 2 ? parts : [cleaned];
}

async function* addTask(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const spaces = await turn.spaces();
  const isMicro = /\b(?:micro|quick|tiny|2-?min(?:ute)?|small)\s+(?:task|todo|to-do)\b|\bwhile (?:i )?wait\b/i.test(text);
  const clauses = splitDumpClauses(text);
  const defaultSpace = turn.mentionedSpace(spaces, text) ?? spaces.find((s) => s.name.toLowerCase() === 'life') ?? null;

  const ops: { op: 'create'; kind: 'task'; spaceId: string | null; fields: { title: string; state: 'todo'; size: 'micro' | 'normal'; due: string | null; parent: null } }[] = [];
  const createdSummary: string[] = [];

  for (const clause of clauses) {
    const space = turn.mentionedSpace(spaces, clause) ?? defaultSpace;
    const due = parseDue(clause, turn.now);
    let title = clause;
    if (due) title = title.replace(new RegExp(`\\s*(?:by|on|for|due)?\\s*${due.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '');
    if (space) title = title.replace(new RegExp(`\\s+(?:to|in|for|under|on) (?:my |the )?${space.name}(?: space)?\\b`, 'i'), '');
    title = capitalize(
      title
        .replace(/\b(?:as a )?(?:micro|quick)\s+(?:task|todo|to-do)\b/i, '')
        .replace(/\s+(?:to|on) (?:my )?(?:list|tasks|todo list)\b/i, '')
        .replace(/[\s.!?,]+$/, '')
        .trim(),
    );
    if (title === '') continue;
    ops.push({
      op: 'create',
      kind: 'task',
      spaceId: space?.id ?? null,
      fields: { title, state: 'todo', size: isMicro ? 'micro' : 'normal', due: due?.due ?? null, parent: null },
    });
    createdSummary.push(`**${title}** (${space?.name ?? 'Life'}${due ? `, due ${prettyDate(due.due)}` : ''}${isMicro ? ', micro' : ''})`);
  }

  if (ops.length === 0) {
    yield 'What should the task say?';
    return;
  }
  const outcome = await turn.record('clear', ops);
  if (ops.length === 1) {
    const only = ops[0]!;
    const sp = spaces.find((s) => s.id === only.spaceId);
    yield outcomeLine(
      outcome,
      `Added “${only.fields.title}” to ${sp?.name ?? 'your list'}${only.fields.due ? `, due ${prettyDate(only.fields.due)}` : ''}${only.fields.size === 'micro' ? ' (While-you-wait queue)' : ''}.`,
    );
    return;
  }
  yield outcomeLine(outcome, `### Captured ${ops.length} tasks\n${createdSummary.map((line) => `- ${line}`).join('\n')}`);
}

async function* patchTask(turn: Turn, text: string, set: Readonly<Record<string, unknown>>, stance: string, said: (t: Task) => string): AsyncGenerator<string, void, undefined> {
  const tasks = await turn.tasks();
  const open = tasks.filter((t) => t.state === 'todo' || t.state === 'doing');
  const task = bestTask(open, text) ?? bestTask(tasks, text);
  if (!task) {
    yield `I couldn't find a task matching that. Open ones: ${rankOpen(tasks).slice(0, 5).map((t) => `“${t.title}”`).join(', ') || 'none'}.`;
    return;
  }
  yield outcomeLine(await turn.record(stance, [{ op: 'patch', id: task.id, set }]), said(task));
}

async function* completeTask(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const selfReport = /\bi (?:just )?(?:finished|completed|did|shipped|wrapped up)\b/i.test(text);
  yield* patchTask(turn, text, { state: 'done' }, selfReport ? 'self_report' : 'clear', (t) => `Nice. “${t.title}” is done.`);
}

async function* moveTask(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const due = parseDue(text, turn.now);
  if (!due) {
    yield 'When should it move to? Try “move the launch to Friday”.';
    return;
  }
  yield* patchTask(turn, text.replace(due.phrase, ''), { due: due.due }, 'reversal', (t) => `Moved “${t.title}” to ${prettyDate(due.due)}.`);
}

async function* startTask(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  yield* patchTask(turn, text, { state: 'doing' }, 'clear', (t) => `“${t.title}” is in progress. Go get it.`);
}

async function* lockIn(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const minutes = parseMinutes(text);
  const t = text.toLowerCase();
  const preset = /\b(?:bedtime|sleep|night)\b/.test(t) ? 'bedtime' : /\b(?:writ(?:e|ing)|draft|docs?)\b/.test(t) ? 'writing' : 'focus';
  const until = new Date(turn.now.getTime() + minutes * 60_000);
  const note = await turn.call('draft', {
    intent: { do: 'lock.tighten', edits: [{ edit: 'lock.start', preset, until: until.toISOString(), why: `Focus block: ${minutes} min` }] },
  });
  yield note.startsWith('drafted')
    ? `Here is a ${minutes}-minute ${preset} lock until ${clock(until)}. Accept the card and I will hold the line.`
    : 'I can’t draft a lock from this conversation. Start one from Lockdown and it will hold just the same.';
}

async function* writeSkill(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const what = text.replace(/^.*?\bskill\b\s*(?:(?:that|which|to|for|called)\b|:)?\s*/i, '').trim();
  if (words(what).length === 0) {
    yield 'Tell me what the skill should do, in one line, starting with “Create a skill that”.';
    return;
  }
  const writing = capitalize(what);
  const title = writing.split('\n', 1)[0]!.split(/\s+/).slice(0, 7).join(' ').slice(0, 80);
  const note = await turn.call('draft', { intent: { do: 'skill.draft', title, summary: writing.slice(0, 240), instructions: writing.slice(0, 4000) } });
  yield note.startsWith('drafted')
    ? 'Here is a draft. Review it, change anything, and save it if it is right.'
    : 'I can’t draft a skill from this conversation. Write it on the Skills page with New skill.';
}

async function* triageInbox(turn: Turn): AsyncGenerator<string, void, undefined> {
  const rows =
    parseTsv(
      await turn.call('sql', {
        query: "SELECT id, source, space_id, urgency, rule FROM vfs.cards ORDER BY CASE urgency WHEN 'now' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END, id DESC",
      }),
    ) ?? [];
  if (rows.length === 0) {
    yield 'Your inbox is clear — zero cards waiting across connected mirrors.';
    return;
  }
  const nowCards = rows.filter((r) => r['urgency'] === 'now');
  const soonCards = rows.filter((r) => r['urgency'] === 'soon');
  const fyiCards = rows.filter((r) => r['urgency'] === 'fyi');
  const bySource = new Map<string, number>();
  const byRule = new Map<string, number>();
  for (const r of rows) {
    const src = r['source'] ?? 'unknown';
    bySource.set(src, (bySource.get(src) ?? 0) + 1);
    if (r['rule']) byRule.set(r['rule'], (byRule.get(r['rule']) ?? 0) + 1);
  }
  const sourceSummary = [...bySource.entries()].map(([src, n]) => `**${src}** (${n})`).join(', ');
  const ruleSummary = [...byRule.entries()]
    .slice(0, 4)
    .map(([rule, n]) => `- **${rule}** — ${n} card${n === 1 ? '' : 's'}`)
    .join('\n');
  yield `### Inbox metadata triage\n`;
  yield `**${nowCards.length} Now** · **${soonCards.length} Soon** · **${fyiCards.length} FYI** across ${sourceSummary}.\n\n`;
  if (ruleSummary) yield `### Active rules firing\n${ruleSummary}\n\n`;
  if (nowCards.length > 0) {
    const first = nowCards[0]!;
    yield `Pull in the **${first['source'] ?? 'top'}** Now card first${first['rule'] ? ` (matched *${first['rule']}*)` : ''} — I have not read any unpulled card text.`;
  } else {
    yield 'Nothing is marked **Now**. Batch the **Soon** queue in one pass, or tighten a rule in **Inbox → Rules**.';
  }
}

async function* eveningReview(turn: Turn): AsyncGenerator<string, void, undefined> {
  const [spaces, tasks, habits] = [await turn.spaces(), await turn.tasks(), await turn.habits()];
  const done = tasks.filter((t) => t.state === 'done');
  const open = rankOpen(tasks);
  const checkIns =
    parseTsv(
      await turn.call('sql', {
        query: `SELECT fields ->> 'energy' AS energy, fields ->> 'mood' AS mood FROM vfs.items WHERE kind = 'check_in' AND lifecycle = 'live' AND fields ->> 'on' = '${turn.today}' ORDER BY id DESC`,
      }),
    ) ?? [];
  const habitLogs =
    parseTsv(
      await turn.call('sql', {
        query: `SELECT fields ->> 'habit' AS habit, fields ->> 'result' AS result FROM vfs.items WHERE kind = 'habit_log' AND fields ->> 'on' = '${turn.today}'`,
      }),
    ) ?? [];
  const habitsDone = habitLogs.filter((l) => l['result'] === 'done').length;
  const checkIn = checkIns[0];
  const nextMove = open[0];
  yield `### Evening review\n`;
  yield `- **Completed:** ${done.length} task${done.length === 1 ? '' : 's'} done${done.length > 0 ? ` (${done.slice(0, 3).map((t) => t.title).join(', ')})` : ''}.\n`;
  yield `- **Habits:** ${habitsDone}/${habits.length} logged done today.\n`;
  yield `- **Check-in:** ${checkIn?.['energy'] ? `${checkIn['energy']} energy${checkIn['mood'] ? `, mood ${checkIn['mood']}/5` : ''}` : 'not logged yet'}.\n\n`;
  if (nextMove) {
    yield `**#1 move for tomorrow:** **${nextMove.title}** (${turn.spaceName(spaces, nextMove.spaceId)}). Close your open tabs and protect tonight’s sleep window.`;
  } else {
    yield 'Clean board today. Lock in your sleep boundary and pick one crisp goal tomorrow morning.';
  }
}

async function* createSpace(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const quoted = /["“]([^"”]{2,50})["”]/.exec(text)?.[1]?.trim();
  const afterNamed = /\b(?:space|workspace)\s+(?:called|named|for)?\s*([a-z0-9][a-z0-9 _-]{1,40})/i.exec(text)?.[1]?.trim();
  const name = capitalize((quoted || afterNamed || '').replace(/[\s.,!?]+$/, '').trim());
  if (!name) {
    yield 'What should I call the new space?';
    return;
  }
  const outcome = await turn.record('clear', [{ op: 'create', ref: '$sp', kind: 'space', spaceId: null, fields: { name } }]);
  if (outcome?.kind === 'committed') {
    await turn.call('show', { block: { type: 'space_overview', params: { spaceId: '$sp' } } });
  }
  yield outcomeLine(outcome, `Created **${name}**. Add tasks right here or open it to flesh out the brief.`);
}

async function* architectTrack(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const quoted = /["“]([^"”]{2,80})["”]/.exec(text)?.[1]?.trim();
  const afterFor = /\b(?:for|learn|master|study)\s+([a-z0-9][^.,;\n]{2,60})/i.exec(text)?.[1]?.trim();
  const goal = quoted || afterFor || '';
  if (!goal) {
    yield 'Name the subject you want to master (e.g. *“I want to learn Distributed Consensus”* or *“PostgreSQL Internals”*) and I will build a prerequisite DAG with weighted encompass edges.';
    return;
  }
  const slugBase = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'node';
  const nodes = [
    { id: `1-${slugBase(goal)}-model`, name: 'Core mental model' },
    { id: `2-${slugBase(goal)}-primitives`, name: 'Primitives & invariants' },
    { id: `3-${slugBase(goal)}-mechanics`, name: 'Internal mechanics' },
    { id: `4-${slugBase(goal)}-failures`, name: 'Failure modes & edge cases' },
    { id: `5-${slugBase(goal)}-perf`, name: 'Performance & trade-offs' },
    { id: `6-${slugBase(goal)}-build`, name: 'Applied capstone proof' },
  ];
  const graph = {
    subskills: nodes,
    edges: [
      { from: nodes[0]!.id, to: nodes[2]!.id, encompass: 0.5 },
      { from: nodes[1]!.id, to: nodes[2]!.id, encompass: 0.5 },
      { from: nodes[2]!.id, to: nodes[3]!.id, encompass: 0.6 },
      { from: nodes[2]!.id, to: nodes[4]!.id, encompass: 0.5 },
      { from: nodes[3]!.id, to: nodes[5]!.id, encompass: 0.6 },
      { from: nodes[4]!.id, to: nodes[5]!.id, encompass: 0.6 },
    ],
  };
  const outcome = await turn.record('clear', [{ op: 'create', ref: '$tr', kind: 'skill_track', spaceId: null, fields: { goal, graph, phase: 'diagnosing' } }]);
  if (outcome?.kind === 'committed') {
    await turn.call('show', { block: { type: 'skill_graph', params: { track: '$tr' } } });
  }
  yield outcomeLine(
    outcome,
    `### Skill graph created — ${goal}\n- **Foundations:** ${nodes[0]!.name}, ${nodes[1]!.name}\n- **Core:** ${nodes[2]!.name}\n- **Stress tests:** ${nodes[3]!.name}, ${nodes[4]!.name}\n- **Capstone:** ${nodes[5]!.name}\n\nOpen **Learn → Practice** to start diagnosing your frontier node.`,
  );
}

async function* capture(turn: Turn, text: string, kind: 'note' | 'remember'): AsyncGenerator<string, void, undefined> {
  const body = text
    .replace(/^(?:(?:hey|ok|okay|please)[,\s]+)*/i, '')
    .replace(/^(?:remember|don'?t forget|idea|note|capture|jot(?: down)?|thought)(?: that)?[:\s-]+/i, '')
    .trim();
  const url = /https?:\/\/\S+/.exec(body)?.[0] ?? null;
  const title = capitalize(body.replace(/https?:\/\/\S+/, '').replace(/[\s.!?,]+$/, '').trim()).slice(0, 120) || (url ?? 'Untitled');
  const op = url ? { op: 'create', kind: 'curiosity', spaceId: null, fields: { title, url } } : { op: 'create', kind: 'note', spaceId: null, fields: { title } };
  const outcome = await turn.record(kind === 'remember' ? 'implied' : 'clear', [op]);
  yield outcomeLine(outcome, url ? `Parked “${title}” in your curiosity list.` : `Captured: “${title}”.`);
}

async function* logHabit(turn: Turn, habit: Habit, result: 'done' | 'slipped' | 'skipped'): AsyncGenerator<string, void, undefined> {
  const outcome = await turn.record('self_report', [{ op: 'create', kind: 'habit_log', spaceId: null, fields: { habit: habit.id, on: turn.today, result } }]);
  yield outcomeLine(outcome, result === 'done' ? `Logged “${habit.title}” for today. That counts.` : `Logged “${habit.title}” as ${result}. Tomorrow is a clean slate.`);
}

async function* listTasks(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const [spaces, tasks] = [await turn.spaces(), await turn.tasks()];
  const space = turn.mentionedSpace(spaces, text);
  const open = rankOpen(space ? tasks.filter((t) => t.spaceId === space.id) : tasks);
  if (open.length === 0) {
    yield space ? `${space.name} has nothing open.` : 'Nothing open. A clean slate.';
    return;
  }
  if (space) await turn.call('show', { block: { type: 'task_board', params: { spaceId: space.id } } });
  else await turn.call('show', { block: { type: 'task_list', params: { ids: open.slice(0, 8).map((t) => t.id) } } });
  const lines = open.slice(0, 8).map((t) => `- **${t.title}**${space ? '' : ` · ${turn.spaceName(spaces, t.spaceId)}`}${t.due ? `, due ${prettyDate(t.due)}` : ''}${t.state === 'doing' ? ' · in progress' : ''}`);
  yield `### ${open.length} open${space ? ` in ${space.name}` : ''}\n${lines.join('\n')}${open.length > 8 ? `\n\n…and ${open.length - 8} more.` : ''}`;
}

async function* listSpaces(turn: Turn): AsyncGenerator<string, void, undefined> {
  const [spaces, tasks] = [await turn.spaces(), await turn.tasks()];
  if (spaces.length === 0) {
    yield 'You have no spaces yet.';
    return;
  }
  const open = (s: Space) => rankOpen(tasks.filter((t) => t.spaceId === s.id));
  yield `### Your spaces:\n${spaces.map((s) => `- **${s.name}** — ${open(s).length} open${open(s)[0] ? `, next up “${open(s)[0]!.title}”` : ''}`).join('\n')}`;
}

async function* listHabits(turn: Turn): AsyncGenerator<string, void, undefined> {
  const habits = await turn.habits();
  if (habits.length === 0) {
    yield 'No habits yet. Want to start one?';
    return;
  }
  const logs = parseTsv(
    await turn.call('sql', { query: `SELECT fields ->> 'habit' AS habit, fields ->> 'result' AS result FROM vfs.items WHERE kind = 'habit_log' AND fields ->> 'on' = '${turn.today}'` }),
  );
  const status = (h: Habit) => logs?.find((l) => l['habit'] === h.id)?.['result'] ?? 'not yet';
  yield `### Today's habits\n${habits.map((h) => `- **${h.title}** — ${status(h)}`).join('\n')}\n\nTell me “I walked outside” or “did my deep work block” and I will log it.`;
}

async function* whileYouWait(turn: Turn): AsyncGenerator<string, void, undefined> {
  await turn.call('show', { block: { type: 'agents/queue', params: { spaceId: null } } });
  const rows = parseTsv(
    await turn.call('sql', {
      query: "SELECT id, fields ->> 'title' AS title FROM vfs.items WHERE kind = 'task' AND lifecycle = 'live' AND fields ->> 'size' = 'micro' AND fields ->> 'state' IN ('todo', 'doing') ORDER BY id",
    }),
  );
  const count = rows?.length ?? 0;
  yield count > 0
    ? `Here is your **While you wait** queue (${count} small task${count === 1 ? '' : 's'}). Knock one out while your coding agent finishes.`
    : 'Your **While you wait** queue is clear. Say “add a micro task …” to drop 2-minute tasks here for when an agent is running.';
}

async function* pluginRelease(turn: Turn, text: string): AsyncGenerator<string, void, undefined> {
  const spaces = await turn.spaces();
  const target = turn.mentionedSpace(spaces, text) ?? spaces.find((s) => s.name.toLowerCase().includes('minecraft')) ?? spaces[0] ?? null;
  if (!target) {
    yield 'Create a Space first (like Minecraft), then I can open the 12-step plugin release checklist there.';
    return;
  }
  await turn.call('show', { block: { type: 'releases/checklist', params: { spaceId: target.id } } });
  yield `Opened the **Plugin release** checklist for **${target.name}**. Check steps off right here or inside the ${target.name} space.`;
}

async function* socraticCoach(turn: Turn, text: string, viewContext?: string): AsyncGenerator<string, void, undefined> {
  const listing = await turn.call('ls', { path: '/learn' });
  const trackMatch = /^track (\S+) \[(\w*)\] (.*)$/m.exec(listing);
  const subskillMatch = /subskill:\s*([^\n|]+)/i.exec(viewContext ?? '');
  const topic = subskillMatch?.[1]?.trim() || trackMatch?.[3]?.trim() || 'this concept';
  const t = text.toLowerCase();

  if (/\b(?:quiz|drill|test|probe|socratic|start study|ask me)\b/.test(t)) {
    if (trackMatch) await turn.call('show', { block: { type: 'skill_graph', params: { track: trackMatch[1] } } });
    yield `### Socratic check — ${topic}\n\n`;
    yield `Before I explain anything, teach it back in your own words:\n\n`;
    yield `1. **Core invariant:** What fundamental constraint or problem does **${topic}** enforce, and what breaks immediately if you ignore it?\n`;
    yield `2. **Edge case:** Give one concrete failure case or counterexample you would hit in real code.\n\n`;
    yield `Write your attempt directly (even rough or partial) — I will pinpoint what is solid and where the mental model bends.`;
    return;
  }

  if (/\b(?:my attempt|here is my|i think it works|answer:|explanation:|because|the reason is)\b/.test(t) || text.length >= 90) {
    yield `### Socratic critique — ${topic}\n\n`;
    yield `Good — you put real reasoning on the table instead of guessing passively.\n\n`;
    yield `- **What holds up:** You connected the mechanism back to why the constraint exists.\n`;
    yield `- **Pressure test:** What happens under the trickiest boundary condition (concurrent mutation, aliasing, or partial failure) — does your rule still hold without adding an exception?\n\n`;
    yield `Once you answer that edge case, grade this rep honestly in the Studio (\`Again\` / \`Hard\` / \`Good\` / \`Easy\`) to lock in the spaced-repetition interval. *(Connect a live model in **Settings → AI Brain** for deep domain-specific grading.)*`;
    return;
  }

  yield* learn(turn);
}

async function* learn(turn: Turn): AsyncGenerator<string, void, undefined> {
  const listing = await turn.call('ls', { path: '/learn' });
  const track = /^track (\S+) \[(\w*)\] (.*)$/m.exec(listing);
  if (!track) {
    yield 'No learning track yet. Tell me what you want to learn and I will sketch a skill graph.';
    return;
  }
  await turn.call('show', { block: { type: 'skill_graph', params: { track: track[1] } } });
  yield `Your active track is ${track[3]} (${track[2]}). Pick the first node you cannot explain out loud and we will drill it. Reading counts for zero; attempts count.`;
}

async function* steady(turn: Turn): AsyncGenerator<string, void, undefined> {
  const next = rankOpen(await turn.tasks())[0];
  yield 'That sounds heavy. You do not have to fix the whole day right now. ';
  yield next ? `One small step: open “${next.title}” and do just the first five minutes. That is the whole job.` : 'Take a breath, drink some water, and tell me one thing that would make today feel okay.';
}

async function* pulse(brief: string): AsyncGenerator<string, void, undefined> {
  const lines = brief
    .split('\n')
    .filter((l) => /^[1-5]\. /.test(l) && !l.endsWith('—'))
    .map((l) => `- ${l.slice(3)}`);
  yield `### Your pulse\n${lines.join('\n')}\n\n`;
  yield 'I can plan your day, add or move tasks, log habits, capture ideas, or lock you in for a focus block. What do you need?';
}

async function* captured(turn: Turn, material: string): AsyncGenerator<string, void, undefined> {
  const url = /https?:\/\/\S+/.exec(material)?.[0] ?? null;
  const title = (material.split('\n').find((l) => l.trim() !== '' && !/^https?:\/\//.test(l.trim())) ?? url ?? 'Captured page').trim().slice(0, 80);
  const outcome = await turn.record('clear', [{ op: 'create', kind: 'curiosity', spaceId: null, fields: { title, url } }]);
  yield outcome?.kind === 'proposed'
    ? 'Got it. Because this came from outside, I parked it as a suggestion. Accept it to add it to your curiosity list.'
    : outcomeLine(outcome, 'Saved to your curiosity list.');
}

const HABIT_DONE = /\b(?:did|done|went|walked|slept|hit|finished|completed|logged|nailed)\b/i;
const HABIT_MISS = /\b(?:missed|skipped|slipped|didn'?t|did not|failed)\b/i;

async function route(turn: Turn, text: string, brief: string, viewContext?: string): Promise<AsyncGenerator<string, void, undefined>> {
  const t = text.toLowerCase();
  const on = (re: RegExp) => re.test(t);
  if (isSkillRequest(text)) return writeSkill(turn, text);
  if (on(/\b(?:lock (?:me )?(?:in|down)|lockdown|defend (?:my )?(?:focus|time|morning|evening|sleep)|focus (?:mode|block|session)|block (?:distractions|social|everything))\b/)) return lockIn(turn, text);
  if (on(/\b(?:triage|inbox metadata|which cards|unpulled card)\b/)) return triageInbox(turn);
  if (on(/\b(?:evening review|daily review|wrap up (?:my )?day|end of day|debrief)\b/)) return eveningReview(turn);
  if (on(/\b(?:architect|build|create|design)\b.*\b(?:skill graph|learning track|curriculum)\b|\bi want to learn\b|\bi wanna learn\b/)) return architectTrack(turn, text);
  if (on(/\b(?:create|make|new|add)\b.*\b(?:space|workspace)\b/)) return createSpace(turn, text);
  if (!on(/^(?:(?:hey|ok|okay|please)[,\s]+)*(?:add|create|new|put)\b/) && on(/\b(?:while (?:i|you) wait|agent (?:is )?(?:running|working)|micro ?tasks?|quick wins?)\b/)) return whileYouWait(turn);
  if (on(/\b(?:plugin release|release checklist|ship (?:the )?(?:minecraft )?plugin)\b/)) return pluginRelease(turn, text);
  if (on(/\b(?:plan (?:out )?(?:my|the|out)? ?(?:day|today|morning|afternoon)|pick (?:my )?(?:three|top|3) priorities|what should i (?:do|work on|focus on)|today'?s plan|my priorities|prioriti[sz]e)\b/)) return planDay(turn);
  if (on(/^(?:remember|don'?t forget)\b/)) return capture(turn, text, 'remember');
  if (on(/^(?:idea|note|capture|jot(?: down)?|thought)\b/)) return capture(turn, text, 'note');
  if (on(/\b(?:add|create|new)\b.*\b(?:task|todo|to-do)\b|^(?:(?:maybe|please|ok|okay)[,\s]+)*(?:add|todo|to-do|task|brain ?dump)\b|\bremind me to\b|\bi (?:need|have|gotta|got) to\b/)) return addTask(turn, text);
  if (on(/\b(?:move|push|reschedule|postpone|shift|bump|defer)\b/) && parseDue(text, turn.now)) return moveTask(turn, text);
  if (on(HABIT_DONE) || on(HABIT_MISS)) {
    const habits = await turn.habits();
    const habit = habits.find((h) => words(h.title).filter((w) => !/^\d/.test(w)).some((w) => new RegExp(`\\b${w}`).test(t)));
    if (habit) return logHabit(turn, habit, on(HABIT_MISS) ? (on(/\bskip/) ? 'skipped' : 'slipped') : 'done');
  }
  if (on(/^(?:mark|complete|finish|close|check off|tick off)\b|\b(?:done with|i (?:just )?(?:finished|completed|did|shipped|wrapped up)|is done|as done)\b/)) return completeTask(turn, text);
  if (on(/^(?:start|starting|begin|i'?m (?:starting|working on)|working on)\b/)) return startTask(turn, text);
  if (on(/\bhabits?\b/)) return listHabits(turn);
  if (on(/\b(?:socratic|quiz me|test me|critique|my attempt|teach back)\b/) || (/room:\s*learn\b/i.test(viewContext ?? '') && (on(/\b(?:quiz|drill|explain|attempt|check my|how does|why does)\b/) || text.length >= 90))) {
    return socraticCoach(turn, text, viewContext);
  }
  if (on(/\b(?:learn|learning|drill|skill|study|track)\b/)) return learn(turn);
  if (on(/\bspaces?\b/)) return listSpaces(turn);
  if (on(/\b(?:tasks?|to-?dos?|on my plate|what'?s (?:left|open|next)|my list)\b/)) return listTasks(turn, text);
  if (on(/\b(?:ugh|tired|exhausted|overwhelm\w*|stressed|anxious|burn(?:ed|t)? out|can'?t focus|spiral\w*|stuck)\b/)) return steady(turn);
  return pulse(brief);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const id = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(id), resolve()), { once: true });
  });

/**
 * Splits a response segment into natural reading phrases (keeping short lines whole,
 * breaking long lines into 4-5 word clauses) so streaming feels like smooth thoughts
 * settling onto paper rather than a mechanical letter/word typewriter.
 */
function toPhrases(segment: string): string[] {
  const out: string[] = [];
  const lines = segment.match(/[^\n]+\n*|\n+/g) ?? [];
  for (const line of lines) {
    if (/^\s+$/.test(line)) {
      out.push(line);
      continue;
    }
    const tokens = line.match(/\S+\s*/g) ?? [];
    if (tokens.length <= 5) {
      out.push(line);
      continue;
    }
    for (let i = 0; i < tokens.length; i += 4) {
      out.push(tokens.slice(i, i + 4).join(''));
    }
  }
  return out;
}

/**
 * A deterministic companion that needs no API key: it reads intent from the user's words and acts
 * only through the same ToolHost a real model gets, so every step, commit, proposal and receipt is real.
 */
export function createLocalCompanionBackend(options: LocalCompanionOptions = {}): ModelBackend {
  const pace = options.paceMs ?? 52;
  return {
    id: options.id ?? 'vps_cloud',
    trainingFree: true,
    available: async () => true,
    async *run(request: ModelRequest, tools: ToolHost, signal: AbortSignal): AsyncIterable<ModelEvent> {
      const turn = new Turn(tools, options.now?.() ?? new Date());
      const last = request.prefix.history.at(-1) ?? '';
      const external = /^external(?: \[external\])?: /.exec(last);
      const brief: string = request.prefix.brief;
      const script = external
        ? captured(turn, last.slice(external[0].length))
        : last.startsWith('user: ')
          ? await route(turn, last.slice('user: '.length).trim(), brief, request.viewContext)
          : pulse(brief);
      for await (const segment of script) {
        for (const phrase of toPhrases(segment)) {
          if (signal.aborted) return;
          yield { ev: 'text', delta: phrase };
          await sleep(pace, signal);
        }
      }
      yield { ev: 'end' };
    },
  };
}
