import type { AnyOp, BlockSpec, ItemId, KindName, LiberDraftable, MutableKind, Outcome, ReplyPart, SourceRef, Stance } from '@liberty/domain';
import { archive, edit, isMemoryTitle, isNonEmpty, MEMORY_MAX_CHARS, newItemId, parseBlock } from '@liberty/domain';
import type { LiberPort, ModelText, VfsPath } from '@liberty/engine/ports';
import { isSkillDraft, settleSkillDraft } from './skill-draft';

export const LIBER_TOOLS = Object.freeze(['cat', 'draft', 'learn_reveal', 'ls', 'record', 'rg', 'show', 'sql'] as const);
export type ToolName = (typeof LIBER_TOOLS)[number];
export const isToolName = (name: string): name is ToolName => (LIBER_TOOLS as readonly string[]).includes(name);

export interface ToolHost {
  call(name: ToolName, args: unknown, toolCallId: string): Promise<ModelText>;
}

export interface ExternalActionDraft {
  readonly provider?: string;
  readonly account?: string;
  readonly operation: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly reason?: string;
  readonly evidence?: readonly { readonly label: string; readonly url?: string | null; readonly note?: string | null }[];
  readonly targetRevision?: string | null;
}

export type ExternalActionOutcome =
  | { readonly kind: 'proposed'; readonly id: string; readonly replayed?: boolean; readonly summary?: string }
  | { readonly kind: 'refused'; readonly why: string };

export type ProposeExternalAction = (input: {
  readonly toolCallId: string;
  readonly draft: ExternalActionDraft;
  readonly cites: readonly SourceRef[];
}) => Promise<ExternalActionOutcome>;

/** What one tool may touch during one turn: the port, symbolic $ref bindings, and the two channels back to the UI. */
export interface TurnScope {
  readonly port: LiberPort;
  readonly mode?: 'chat' | 'plan';
  readonly canWriteMemory?: () => boolean;
  /** Per-turn `$ref` -> generated UUID map so atomic `record` + `show` calls wire newly created items seamlessly. */
  readonly refs?: Map<string, string>;
  readonly moduleBlocks?: Readonly<Record<string, BlockSpec>>;
  readonly proposeExternalAction?: ProposeExternalAction;
  emitPart(part: ReplyPart): void;
  outcome(outcome: Outcome): void;
}
export type ToolTable = { readonly [N in ToolName]: (scope: TurnScope, args: unknown, toolCallId: string) => Promise<ModelText> };

export class ToolArgsError extends Error {}

/**
 * Liber's own receipts: built from closed vocabulary (kinds, ids, outcome kinds, counts), never from
 * stored or external text, so they are safe to hand back to the model.
 */
const note = (text: string): ModelText => text as ModelText;

const STANCES: ReadonlySet<string> = new Set(['clear', 'reversal', 'self_report', 'hedged', 'implied', 'vent'] satisfies Stance[]);
const SOURCE_KINDS: ReadonlySet<string> = new Set(['ledger', 'card', 'item'] satisfies SourceRef['kind'][]);
const VFS_ROOTS = ['/spaces', '/diary', '/mirrors', '/learn'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KIND_SCHEMA_HINT: Readonly<Record<string, string>> = {
  space: '{ name, accentHue?: 0-360, texture?: "plain"|"grain"|"dither"|"glass"|"gradient", icon?: "code"|"cube"|"rocket"|"heart"|"globe"|"terminal"|"layers"|"star"|null, effect?: string|null, layout?: [...] }',
  task: '{ title, state: "todo"|"doing"|"done"|"dropped", size: "normal"|"micro", due: "YYYY-MM-DD"|null, parent: taskUuid|null }',
  day_plan: '{ on: "YYYY-MM-DD", priorities: [taskUuid, ...] (1-3 unique) }',
  event: '{ title, start: "ISO-8601", minutes: number, flex: "fixed"|"movable" }',
  habit: '{ title, direction: "build"|"break", perWeek: 1-7 }',
  habit_log: '{ habit: habitUuid, on: "YYYY-MM-DD", result: "done"|"slipped"|"skipped" }',
  check_in: '{ on: "YYYY-MM-DD", energy: "full_send"|"normal"|"low_battery", mood: 1-5|null }',
  note: '{ title } (+ markdown body)',
  decision: '{ title, state: "open"|"decided"|"reversed", choice: string|null, rejected: string[] }',
  person: '{ name, role: string|null }',
  curiosity: '{ title, url: string|null }',
  skill_track: '{ goal, phase: "diagnosing"|"learning"|"assessing"|"complete"|"parked", graph: { subskills: [{id, name}], edges: [{from, to, encompass}] } }',
  learn_slots: '{ first: trackUuid|null, second: trackUuid|null }',
  attempt: '{ track: trackUuid, subskill, drill, mode, grade, help, edgeCase: boolean, at: "ISO-8601" }',
  roast_kit: '{ lines: string[] }',
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function deterministicHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

function slug(raw: string, idx: number): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || `node-${idx + 1}`;
}

/** Ensures LLM-authored skill graphs always have >=4 unique subskills, valid [0,1] encompass weights, and zero cycles. */
function normalizeSkillGraph(raw: unknown, goal: string): unknown {
  if (!isObj(raw)) {
    const base = slug(goal, 0);
    return {
      subskills: [
        { id: `${base}-foundations`, name: 'Core mental model' },
        { id: `${base}-mechanics`, name: 'Key mechanics & invariants' },
        { id: `${base}-edge-cases`, name: 'Failure modes & edge cases' },
        { id: `${base}-applied`, name: 'Applied capstone proof' },
      ],
      edges: [
        { from: `${base}-foundations`, to: `${base}-mechanics`, encompass: 0.5 },
        { from: `${base}-mechanics`, to: `${base}-edge-cases`, encompass: 0.6 },
        { from: `${base}-edge-cases`, to: `${base}-applied`, encompass: 0.6 },
      ],
    };
  }

  const rawNodes = Array.isArray(raw['subskills']) ? raw['subskills'] : [];
  const used = new Set<string>();
  const subskills: { id: string; name: string }[] = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const entry = rawNodes[i];
    if (typeof entry === 'string' && entry.trim()) {
      let id = slug(entry, i);
      while (used.has(id)) id = `${id}-${i + 1}`;
      used.add(id);
      subskills.push({ id, name: entry.trim() });
      continue;
    }
    if (!isObj(entry)) continue;
    const name = typeof entry['name'] === 'string' && entry['name'].trim() ? entry['name'].trim() : typeof entry['title'] === 'string' && entry['title'].trim() ? entry['title'].trim() : '';
    const rawId = typeof entry['id'] === 'string' && entry['id'].trim() ? entry['id'].trim() : name ? slug(name, i) : '';
    if (!rawId && !name) continue;
    let id = rawId || slug(name, i);
    while (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    subskills.push({ id, name: name || id });
  }

  const fallbacks = ['Core mental model', 'Primitives & mechanics', 'Edge cases & failure modes', 'Applied synthesis'];
  while (subskills.length < 4) {
    const idx = subskills.length;
    let id = `${slug(goal, idx)}-step-${idx + 1}`;
    while (used.has(id)) id = `${id}-x`;
    used.add(id);
    subskills.push({ id, name: fallbacks[idx] ?? `Milestone ${idx + 1}` });
  }

  const rawEdges = Array.isArray(raw['edges']) ? raw['edges'] : [];
  const adj = new Map<string, Set<string>>();
  for (const s of subskills) adj.set(s.id, new Set());
  const reaches = (start: string, target: string): boolean => {
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const next of adj.get(cur) ?? []) {
        if (next === target) return true;
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };

  const seenEdge = new Set<string>();
  const edges: { from: string; to: string; encompass: number }[] = [];
  for (const e of rawEdges) {
    if (!isObj(e)) continue;
    const from = typeof e['from'] === 'string' ? e['from'].trim() : '';
    const to = typeof e['to'] === 'string' ? e['to'].trim() : '';
    if (!used.has(from) || !used.has(to) || from === to) continue;
    const key = `${from}->${to}`;
    if (seenEdge.has(key)) continue;
    if (reaches(to, from)) continue; // Drop cycle-forming edge cleanly.
    const rawEnc = typeof e['encompass'] === 'number' && Number.isFinite(e['encompass']) ? e['encompass'] : 0.5;
    const encompass = Math.min(1, Math.max(0.1, rawEnc));
    seenEdge.add(key);
    adj.get(from)!.add(to);
    edges.push({ from, to, encompass });
  }

  return { subskills, edges };
}

function normalizeEnergy(raw: unknown): 'full_send' | 'normal' | 'low_battery' {
  if (raw === 'full_send' || raw === 'normal' || raw === 'low_battery') return raw;
  const s = typeof raw === 'string' ? raw.toLowerCase().trim() : '';
  if (/full|high|great|peak|wired/.test(s)) return 'full_send';
  if (/low|tired|drain|exhaust|sleep|flat/.test(s)) return 'low_battery';
  return 'normal';
}

/** Deeply replaces `$ref` tokens anywhere in strings/arrays/objects using the turn's ref map. */
function substituteRefs(value: unknown, refs: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    return value.startsWith('$') && refs.has(value) ? refs.get(value)! : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteRefs(item, refs));
  }
  if (isObj(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = substituteRefs(v, refs);
    return out;
  }
  return value;
}

/** Fills ergonomic defaults on create so Liber never fails on omitted optional boilerplate. */
function normalizeCreateFields(kind: string, rawFields: Obj, generatedId?: string): Readonly<Record<string, unknown>> {
  const f: Record<string, unknown> = { ...rawFields };
  switch (kind) {
    case 'space': {
      const name = typeof f['name'] === 'string' ? f['name'] : 'Workspace';
      if (typeof f['accentHue'] !== 'number') f['accentHue'] = deterministicHue(name);
      if (typeof f['texture'] !== 'string') f['texture'] = 'plain';
      if (!('icon' in f)) f['icon'] = null;
      if (!('effect' in f)) f['effect'] = null;
      if (!Array.isArray(f['layout'])) {
        f['layout'] = [{ block: 'task_board', slot: 'main', order: 0, params: { spaceId: generatedId ?? '' } }];
      }
      return f;
    }
    case 'task':
      if (typeof f['state'] !== 'string') f['state'] = 'todo';
      if (typeof f['size'] !== 'string') f['size'] = 'normal';
      if (!('due' in f)) f['due'] = null;
      if (!('parent' in f)) f['parent'] = null;
      return f;
    case 'day_plan':
      if (typeof f['on'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f['on'])) f['on'] = todayIso();
      if (Array.isArray(f['priorities'])) {
        const deduped = [...new Set(f['priorities'].filter((id): id is string => typeof id === 'string' && id.trim() !== ''))].slice(0, 3);
        f['priorities'] = deduped;
      }
      return f;
    case 'event':
      if (typeof f['flex'] !== 'string') f['flex'] = 'movable';
      if (typeof f['minutes'] !== 'number' || !Number.isFinite(f['minutes'])) f['minutes'] = 45;
      return f;
    case 'habit':
      if (typeof f['direction'] !== 'string') f['direction'] = 'build';
      if (typeof f['perWeek'] !== 'number' || !Number.isFinite(f['perWeek'])) f['perWeek'] = 7;
      return f;
    case 'habit_log':
      if (typeof f['on'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f['on'])) f['on'] = todayIso();
      if (typeof f['result'] !== 'string') f['result'] = 'done';
      return f;
    case 'check_in':
      if (typeof f['on'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f['on'])) f['on'] = todayIso();
      f['energy'] = normalizeEnergy(f['energy']);
      if (!('mood' in f)) f['mood'] = null;
      return f;
    case 'decision':
      if (typeof f['state'] !== 'string') f['state'] = 'open';
      if (!('choice' in f)) f['choice'] = null;
      if (!Array.isArray(f['rejected'])) f['rejected'] = [];
      return f;
    case 'person':
      if (!('role' in f)) f['role'] = null;
      return f;
    case 'curiosity':
      if (!('url' in f)) f['url'] = null;
      return f;
    case 'skill_track': {
      const goal = typeof f['goal'] === 'string' && f['goal'].trim() ? f['goal'].trim() : 'Mastery Track';
      f['goal'] = goal;
      if (typeof f['phase'] !== 'string') f['phase'] = 'diagnosing';
      f['graph'] = normalizeSkillGraph(f['graph'], goal);
      return f;
    }
    case 'learn_slots':
      if (!('first' in f)) f['first'] = null;
      if (!('second' in f)) f['second'] = null;
      return f;
    case 'attempt':
      if (typeof f['drill'] !== 'string' || !f['drill'].trim()) f['drill'] = 'chat-drill';
      if (typeof f['mode'] !== 'string') f['mode'] = 'teach_back_text';
      if (typeof f['grade'] !== 'string') f['grade'] = 'good';
      if (typeof f['help'] !== 'string') f['help'] = 'unaided';
      if (typeof f['edgeCase'] !== 'boolean') f['edgeCase'] = false;
      if (typeof f['at'] !== 'string') f['at'] = new Date().toISOString();
      return f;
    default:
      return f;
  }
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
function obj(v: unknown, what: string): Obj {
  if (!isObj(v)) throw new ToolArgsError(`${what} must be an object`);
  return v;
}
function str(v: unknown, what: string): string {
  if (typeof v !== 'string' || v === '') throw new ToolArgsError(`${what} must be a non-empty string`);
  return v;
}
function vfsPath(v: unknown): VfsPath {
  const path = str(v, 'path');
  if (!VFS_ROOTS.some((root) => path === root || path.startsWith(`${root}/`))) throw new ToolArgsError(`path must start with one of ${VFS_ROOTS.join(', ')}`);
  return path as VfsPath;
}
function cites(v: unknown): SourceRef[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new ToolArgsError('cites must be an array');
  return v.map((c, i) => {
    const ref = obj(c, `cites[${i}]`);
    if (typeof ref['kind'] !== 'string' || !SOURCE_KINDS.has(ref['kind'])) throw new ToolArgsError(`cites[${i}].kind must be ledger, card or item`);
    return { kind: ref['kind'], id: str(ref['id'], `cites[${i}].id`) } as SourceRef;
  });
}

/** Looks up live Spaces by case-insensitive name if an LLM passes a Space's name instead of its UUID. */
async function resolveSpaceId(port: LiberPort, raw: string, refs: ReadonlyMap<string, string>, spaceCache: Map<string, string> | null): Promise<{ readonly id: ItemId<'space'>; readonly cache: Map<string, string> | null }> {
  const mapped = raw.startsWith('$') && refs.has(raw) ? refs.get(raw)! : raw;
  if (UUID_RE.test(mapped)) return { id: mapped as ItemId<'space'>, cache: spaceCache };
  let cache = spaceCache;
  if (!cache) {
    cache = new Map<string, string>();
    const tsv = await port.vfs.sql("SELECT id, fields ->> 'name' AS name FROM vfs.items WHERE kind = 'space' AND lifecycle = 'live'").catch(() => '');
    const [, ...rows] = tsv.split('\n');
    for (const row of rows) {
      const [id, name] = row.split('\t');
      if (id && name) cache.set(name.trim().toLowerCase(), id.trim());
    }
  }
  const byName = cache.get(mapped.trim().toLowerCase());
  return { id: (byName ?? mapped) as ItemId<'space'>, cache };
}

/** Normalizes common LLM param aliases before strict `parseBlock` validation so real models never hit needless `unverified` blocks. */
async function normalizeShowBlock(raw: unknown, port: LiberPort, refs: ReadonlyMap<string, string>): Promise<unknown> {
  if (!isObj(raw)) return raw;
  const type = raw['type'];
  if (typeof type !== 'string') return raw;
  const rawParams = isObj(raw['params']) ? (substituteRefs(raw['params'], refs) as Record<string, unknown>) : {};
  const p: Record<string, unknown> = { ...rawParams };

  if (typeof p['spaceId'] === 'string' && p['spaceId'].trim() !== '') {
    const resolved = await resolveSpaceId(port, p['spaceId'], refs, null);
    p['spaceId'] = resolved.id;
  }

  switch (type) {
    case 'priority_stack':
    case 'day_timeline':
    case 'check_in_card':
    case 'day_brief':
      if (typeof p['on'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p['on'])) p['on'] = todayIso();
      return { type, params: { on: p['on'] } };

    case 'space_overview':
    case 'task_board':
      return { type, params: { spaceId: p['spaceId'] } };

    case 'habit_rhythm':
      if (typeof p['days'] !== 'number' || !Number.isFinite(p['days'])) p['days'] = 7;
      return { type, params: { habit: p['habit'], days: p['days'] } };

    case 'metric_chart':
      if (typeof p['days'] !== 'number' || !Number.isFinite(p['days'])) p['days'] = 7;
      return { type, params: { metric: p['metric'], days: p['days'] } };

    case 'first_step': {
      const goal = typeof p['goal'] === 'string' && p['goal'].trim() ? p['goal'] : typeof p['task'] === 'string' && p['task'].trim() ? p['task'] : 'Start here';
      const step = typeof p['step'] === 'string' && p['step'].trim() ? p['step'] : goal;
      const minutes = typeof p['minutes'] === 'number' && Number.isFinite(p['minutes']) ? Math.max(1, Math.round(p['minutes'])) : 5;
      return { type, params: { goal, step, minutes } };
    }

    case 'draft_reply': {
      const card = typeof p['card'] === 'string' ? p['card'] : '';
      const text = typeof p['text'] === 'string' ? p['text'] : typeof p['body'] === 'string' ? p['body'] : '';
      return { type, params: { card, text } };
    }

    case 'comparison': {
      const title = typeof p['title'] === 'string' && p['title'].trim() ? p['title'] : 'Comparison';
      let options = p['options'];
      if (!Array.isArray(options) && Array.isArray(p['columns']) && Array.isArray(p['rows'])) {
        const cols = (p['columns'] as unknown[]).map(String);
        const rows = p['rows'] as unknown[];
        options = cols.slice(1).map((name, ci) => ({
          name,
          points: rows
            .filter(Array.isArray)
            .map((r) => {
              const row = r as unknown[];
              const label = String(row[0] ?? '').trim();
              const val = String(row[ci + 1] ?? '').trim();
              return label && val ? `${label}: ${val}` : val || label;
            })
            .filter(Boolean),
        }));
      }
      if (Array.isArray(options)) {
        options = options
          .filter(isObj)
          .map((o) => ({
            name: String(o['name'] ?? o['title'] ?? 'Option').trim() || 'Option',
            points: Array.isArray(o['points']) ? o['points'].map(String) : Array.isArray(o['pros']) ? o['pros'].map(String) : [],
          }));
      }
      return { type, params: { title, options: options ?? [] } };
    }

    case 'concept_diagram': {
      const title = typeof p['title'] === 'string' && p['title'].trim() ? p['title'].trim() : null;
      const nodes = Array.isArray(p['nodes'])
        ? p['nodes']
            .filter(isObj)
            .map((n, i) => ({
              id: String(n['id'] ?? `n${i + 1}`).trim() || `n${i + 1}`,
              label: String(n['label'] ?? n['name'] ?? n['id'] ?? `Node ${i + 1}`).trim(),
            }))
        : [];
      const rawLinks = Array.isArray(p['links']) ? p['links'] : Array.isArray(p['edges']) ? p['edges'] : [];
      const links: [string, string][] = [];
      for (const l of rawLinks) {
        if (Array.isArray(l) && l.length >= 2) {
          const a = String(l[0] ?? '').trim();
          const b = String(l[1] ?? '').trim();
          if (a && b) links.push([a, b]);
        } else if (isObj(l)) {
          const a = String(l['from'] ?? l['source'] ?? '').trim();
          const b = String(l['to'] ?? l['target'] ?? '').trim();
          if (a && b) links.push([a, b]);
        }
      }
      return { type, params: { title, nodes, links } };
    }

    case 'action_choices': {
      const prompt = typeof p['prompt'] === 'string' && p['prompt'].trim() ? p['prompt'].trim() : typeof p['title'] === 'string' && p['title'].trim() ? p['title'].trim() : 'Choose next step';
      const rawList = Array.isArray(p['choices']) ? p['choices'] : Array.isArray(p['options']) ? p['options'] : [];
      const choices = rawList
        .slice(0, 6)
        .map((c) => {
          if (typeof c === 'string' && c.trim()) return { label: c.trim(), reply: c.trim() };
          if (!isObj(c)) return null;
          const label = String(c['label'] ?? c['title'] ?? '').trim();
          if (!label) return null;
          const reply = String(c['reply'] ?? c['prompt'] ?? label).trim() || label;
          const detail = typeof c['detail'] === 'string' && c['detail'].trim() ? c['detail'].trim() : undefined;
          return detail ? { label, detail, reply } : { label, reply };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      return { type, params: { prompt, choices } };
    }

    case 'lockdown_card': {
      const preset = p['preset'] === 'writing' || p['preset'] === 'bedtime' ? p['preset'] : 'focus';
      const minutes = typeof p['minutes'] === 'number' && Number.isFinite(p['minutes']) ? Math.min(720, Math.max(5, Math.round(p['minutes']))) : 60;
      const why = typeof p['why'] === 'string' && p['why'].trim() ? p['why'].trim() : 'Deep focus block';
      return { type, params: { preset, minutes, why } };
    }

    case 'socratic_drill': {
      const drill = typeof p['drill'] === 'string' && p['drill'].trim() ? p['drill'].trim() : 'chat-drill';
      return { type, params: { track: p['track'], subskill: p['subskill'], drill, question: p['question'] } };
    }

    default:
      return { ...raw, params: p };
  }
}

/** The model names what it wants; CAS evidence is captured here from the item as stored, never written by the model. */
/** Liber writes each memory to fit, so every one reaches it whole. A longer one comes back to be tightened or split. */
function checkMemorySize(title: unknown, body: string | undefined, where: string): void {
  if (body === undefined || !isMemoryTitle(title)) return;
  const size = body.trim().length;
  if (size > MEMORY_MAX_CHARS) {
    throw new ToolArgsError(
      `${where}: this memory is ${String(size)} characters, over the ${String(MEMORY_MAX_CHARS)} limit. Rewrite it tighter (keep the facts, drop the wording), or split it into separate "Memory · <topic>" notes, then record again.`,
    );
  }
}

function checkNote(scope: TurnScope, title: unknown, previous?: unknown): void {
  if ((isMemoryTitle(title) || isMemoryTitle(previous)) && scope.canWriteMemory?.() === false) {
    throw new ToolArgsError('Auto-save is off. The owner can explicitly ask to save a memory or edit it in Settings.');
  }
}

async function toOp(
  scope: TurnScope,
  raw: unknown,
  i: number,
  refs: Map<string, string>,
  spaceCache: { value: Map<string, string> | null },
): Promise<AnyOp> {
  const port = scope.port;
  const op = obj(raw, `ops[${i}]`);
  const body = op['body'] === undefined ? undefined : typeof op['body'] === 'string' ? op['body'] : undefined;
  switch (op['op']) {
    case 'create': {
      const kind = str(op['kind'], `ops[${i}].kind`) as KindName;
      let spaceId: ItemId<'space'> | null = null;
      if (op['spaceId'] !== undefined && op['spaceId'] !== null && op['spaceId'] !== '') {
        const res = await resolveSpaceId(port, str(op['spaceId'], `ops[${i}].spaceId`), refs, spaceCache.value);
        spaceId = res.id;
        spaceCache.value = res.cache;
      }
      const rawFields = substituteRefs(obj(op['fields'], `ops[${i}].fields`), refs) as Obj;
      const id = newItemId();
      const rawRef = typeof op['ref'] === 'string' ? op['ref'].trim() : typeof op['id'] === 'string' && op['id'].startsWith('$') ? op['id'].trim() : '';
      if (rawRef) {
        refs.set(rawRef.startsWith('$') ? rawRef : `$${rawRef}`, id);
      }
      const fields = normalizeCreateFields(kind, rawFields, id);
      if (kind === 'note') {
        checkNote(scope, (fields as Obj)['title']);
        checkMemorySize((fields as Obj)['title'], body, `ops[${String(i)}]`);
      }
      return {
        op: 'create',
        kind,
        id,
        spaceId: kind === 'space' ? null : spaceId,
        fields,
        ...(body !== undefined ? { body } : {}),
      } as AnyOp;
    }
    case 'patch': {
      const rawId = str(op['id'], `ops[${i}].id`);
      const resolvedId = rawId.startsWith('$') && refs.has(rawId) ? refs.get(rawId)! : rawId;
      const item = await port.item(resolvedId as ItemId<MutableKind>);
      const set = substituteRefs(obj(op['set'], `ops[${i}].set`), refs) as never;
      if (item.kind === 'note') {
        const title = (set as Obj)['title'] ?? (item.fields as Obj)['title'];
        checkNote(scope, title, (item.fields as Obj)['title']);
        checkMemorySize(title, body, `ops[${String(i)}]`);
      }
      return edit(item, set, body);
    }
    case 'archive': {
      const rawId = str(op['id'], `ops[${i}].id`);
      const resolvedId = rawId.startsWith('$') && refs.has(rawId) ? refs.get(rawId)! : rawId;
      const item = await port.item(resolvedId as ItemId<MutableKind>);
      if (item.kind === 'note') checkNote(scope, (item.fields as Obj)['title']);
      return archive(item);
    }
    default:
      throw new ToolArgsError(`ops[${i}].op must be create, patch or archive`);
  }
}

function describeOutcome(o: Outcome, ops: readonly AnyOp[]): string {
  switch (o.kind) {
    case 'committed':
      return `committed ${o.receipt.commandId}: ${o.receipt.changes.map((c) => `${c.op} ${c.kind} ${c.itemId}`).join(', ')}`;
    case 'proposed':
      return `proposed ${o.proposal.id} (${o.proposal.reason}): waiting for the user to accept or reject; nothing changed yet`;
    case 'diary_only':
      return 'kept in the diary only; nothing changed';
    case 'rejected': {
      const detail = o.rejection.why === 'invalid' ? ` (${o.rejection.issues.join('; ')})` : '';
      const kinds = [...new Set(ops.map((op) => (op.op === 'create' ? op.kind : '')))].filter((k) => k && KIND_SCHEMA_HINT[k]);
      const hints = kinds.length > 0 ? ` | expected fields: ${kinds.map((k) => `${k}=${KIND_SCHEMA_HINT[k]}`).join(' ; ')}` : '';
      return `rejected: ${o.rejection.why}${detail}${hints}`;
    }
  }
}

const FORBIDDEN_DRAFT_KEYS: ReadonlySet<string> = new Set([
  'auth',
  'token',
  'credentials',
  'credential',
  'secret',
  'approval',
  'approved',
  'approvedAt',
  'decidedAt',
  'grant',
  'grantId',
  'receipt',
  'status',
  'effect',
  'origin',
  'taint',
  'device',
]);

function parseExternalEvidence(raw: unknown): ExternalActionDraft['evidence'] {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new ToolArgsError('evidence must be an array');
  return raw.slice(0, 10).map((entry, i) => {
    const e = obj(entry, `evidence[${i}]`);
    const label = str(e['label'], `evidence[${i}].label`);
    const url = e['url'] === undefined || e['url'] === null ? null : str(e['url'], `evidence[${i}].url`);
    const noteText = e['note'] === undefined || e['note'] === null ? null : str(e['note'], `evidence[${i}].note`);
    return { label, url, note: noteText };
  });
}

function parseExternalActionDraft(raw: Obj): ExternalActionDraft {
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_DRAFT_KEYS.has(key)) {
      throw new ToolArgsError(`external_action cannot set "${key}": account auth, origins, grants, and approvals are server-owned`);
    }
  }
  const operation = str(raw['operation'], 'operation');
  const rawPayload = obj(raw['payload'], 'payload');
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawPayload)) {
    if (FORBIDDEN_DRAFT_KEYS.has(k)) {
      throw new ToolArgsError(`external_action payload cannot set "${k}"`);
    }
    payload[k] = v;
  }
  const provider = typeof raw['provider'] === 'string' && raw['provider'].trim() !== '' ? raw['provider'].trim() : undefined;
  const account = typeof raw['account'] === 'string' && raw['account'].trim() !== '' ? raw['account'].trim() : undefined;
  const reason = typeof raw['reason'] === 'string' && raw['reason'].trim() !== '' ? raw['reason'].trim() : undefined;
  const evidence = parseExternalEvidence(raw['evidence']);
  const targetRevision = typeof raw['targetRevision'] === 'string' && raw['targetRevision'].trim() !== '' ? raw['targetRevision'].trim() : undefined;
  return {
    ...(provider === undefined ? {} : { provider }),
    ...(account === undefined ? {} : { account }),
    operation,
    payload,
    ...(reason === undefined ? {} : { reason }),
    ...(evidence === undefined ? {} : { evidence }),
    ...(targetRevision === undefined ? {} : { targetRevision }),
  };
}

export const TOOL_TABLE: ToolTable = {
  ls: (s, args) => s.port.vfs.ls(vfsPath(obj(args, 'args')['path'])),

  cat: (s, args) => {
    const a = obj(args, 'args');
    const from = a['from'];
    const to = a['to'];
    const range = typeof from === 'number' && typeof to === 'number' ? { from, to } : undefined;
    return s.port.vfs.cat(vfsPath(a['path']), range);
  },

  rg: (s, args) => {
    const a = obj(args, 'args');
    return s.port.vfs.rg(str(a['pattern'], 'pattern'), vfsPath(a['path'] ?? '/diary'));
  },

  sql: (s, args) => s.port.vfs.sql(str(obj(args, 'args')['query'], 'query')),

  record: async (s, args, toolCallId) => {
    const a = obj(args, 'args');
    const stance = a['stance'];
    if (typeof stance !== 'string' || !STANCES.has(stance)) throw new ToolArgsError(`stance must be one of ${[...STANCES].join(', ')}`);
    if (!Array.isArray(a['ops'])) throw new ToolArgsError('ops must be an array');
    const refs = s.refs ?? new Map<string, string>();
    const spaceCache = { value: null as Map<string, string> | null };
    const ops: AnyOp[] = [];
    for (const [i, raw] of a['ops'].entries()) ops.push(await toOp(s, raw, i, refs, spaceCache));
    if (!isNonEmpty(ops)) throw new ToolArgsError('ops must hold at least one op');
    const outcome = await s.port.submit({ toolCallId, stance: stance as Stance, cites: cites(a['cites']), ops });
    s.outcome(outcome);
    return note(describeOutcome(outcome, ops));
  },

  draft: async (s, args, toolCallId) => {
    const a = obj(args, 'args');
    const rawIntent = isObj(a['intent']) ? a['intent'] : null;
    const externalRaw = a['kind'] === 'external_action' ? a : rawIntent?.['kind'] === 'external_action' ? rawIntent : null;
    if (externalRaw !== null) {
      if (s.mode === 'plan') return note('draft refused: Plan mode cannot propose external actions');
      if (!s.proposeExternalAction) return note('draft refused: external actions are not available on this turn');
      const parsed = parseExternalActionDraft(externalRaw);
      const outcome = await s.proposeExternalAction({ toolCallId, draft: parsed, cites: cites(a['cites']) });
      if (outcome.kind === 'refused') return note(`draft refused: ${outcome.why}`);
      s.emitPart({ part: 'external_decision', id: outcome.id });
      const detail = outcome.summary ? ` (${outcome.summary})` : '';
      return note(`drafted external approval card ${outcome.id}${detail}: wait for the owner to Allow, Edit, or Skip; nothing has been sent`);
    }
    const result = await s.port.draft(obj(a['intent'], 'intent') as LiberDraftable, cites(a['cites']));
    if (isSkillDraft(a['intent'])) return settleSkillDraft(result, (part) => s.emitPart(part));
    if ('why' in result) return note(`draft refused: ${result.why}`);
    s.emitPart(result);
    return note('drafted: a confirm card is in front of the user; nothing happens until they accept it');
  },

  show: async (s, args) => {
    const refs = s.refs ?? new Map<string, string>();
    const normalized = await normalizeShowBlock(obj(args, 'args')['block'], s.port, refs);
    const part: ReplyPart = { part: 'block', block: parseBlock(normalized, s.moduleBlocks ?? {}) };
    s.emitPart(part);
    return note(part.block.type === 'unverified' ? `shown as unverified: ${part.block.reason}` : `shown: ${part.block.type}`);
  },

  /** After the user has tried a drill, put the drill block back in front of them with its question. */
  learn_reveal: async (s, args) => {
    const a = obj(args, 'args');
    const refs = s.refs ?? new Map<string, string>();
    const rawTrack = typeof a['track'] === 'string' && a['track'].startsWith('$') && refs.has(a['track']) ? refs.get(a['track'])! : a['track'];
    const block = parseBlock({ type: 'socratic_drill', params: { track: rawTrack, subskill: a['subskill'], drill: a['drill'] ?? 'chat-drill', question: a['question'] } }, {});
    s.emitPart({ part: 'block', block });
    return note(block.type === 'unverified' ? `reveal shown as unverified: ${block.reason}` : 'revealed: the drill and its worked answer are on screen');
  },
};
