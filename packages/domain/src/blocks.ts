import * as z from 'zod';
import type { CardId, DrillId, Instant, IsoDate, ItemId, LedgerId, NonEmpty, Schema, SpaceId, SubskillId, ThreadId } from './ids';
import { compareInstantThenId, DAY_MS, dayOf } from './ids';
import type { Fields, Infer } from './fields';
import { f, parseFields } from './fields';
import type { ExternalText, Label, Principal } from './trust';
import type { AnyItem, Item, ItemReader, KindName, ModuleKindName } from './kinds';
import type { SourceRef } from './commands';
import type { LiberDraftable } from './lockdown';
import type { ChatMentionData } from './chat-mentions';
import type { ImageAttachmentMime } from './policy';
import type { ArtifactKind } from './artifacts/kinds';

export type StreamRef =
  | { readonly stream: 'companion' }
  | { readonly stream: 'space'; readonly spaceId: SpaceId }
  | { readonly stream: 'thread'; readonly threadId: ThreadId; readonly spaceId: SpaceId | null };

export const METRICS = ['sleep_hours', 'mood', 'coding_minutes', 'distraction_minutes', 'habit_hit_rate', 'tasks_done'] as const;
export type MetricName = (typeof METRICS)[number];
export interface MetricSeries {
  readonly metric: MetricName;
  readonly points: readonly { readonly day: IsoDate; readonly value: number | null }[];
  readonly missingDays: number;
}

export interface BlockSpec {
  /** bound: facts come from items. measured: numbers come from server SQL. authored: inline model text, stored in (and forgotten with) the ledger row. */
  readonly data: 'bound' | 'measured' | 'authored';
  readonly params: Fields;
  readonly select?: (params: never, read: ItemReader) => readonly AnyItem[];
}
export const bound = <const F extends Fields>(params: F, select: (p: Infer<F>, r: ItemReader) => readonly AnyItem[]) =>
  ({ data: 'bound' as const, params, select });
export const measured = <const F extends Fields>(params: F) => ({ data: 'measured' as const, params });
export const authored = <const F extends Fields>(params: F) => ({ data: 'authored' as const, params });

const nonEmptyText = z.string().min(1);
const subskillSchema: Schema<SubskillId> = nonEmptyText.transform((s) => s as SubskillId);
const drillSchema: Schema<DrillId> = nonEmptyText.transform((s) => s as DrillId);
const cardSchema: Schema<CardId> = nonEmptyText.transform((s) => s as CardId);
const taskIdsSchema: Schema<readonly ItemId<'task'>[]> = z.array(nonEmptyText.transform((s) => s as ItemId<'task'>));
const questionsSchema: Schema<NonEmpty<string>> = z.tuple([nonEmptyText], nonEmptyText);
const optionsSchema: Schema<readonly { name: string; points: readonly string[] }[]> = z.array(
  z.object({ name: nonEmptyText, points: z.array(z.string()) }).strict(),
);
const nodesSchema: Schema<readonly { id: string; label: string }[]> = z.array(z.object({ id: nonEmptyText, label: z.string() }).strict());
const linksSchema: Schema<readonly [string, string][]> = z.array(z.tuple([nonEmptyText, nonEmptyText]));
const choicesSchema: Schema<readonly { readonly label: string; readonly detail?: string; readonly reply: string }[]> = z
  .array(z.object({ label: nonEmptyText, detail: z.string().optional(), reply: nonEmptyText }).strict())
  .min(1)
  .max(6);

const live = <T extends AnyItem>(items: readonly (T | undefined)[]): T[] =>
  items.filter((i): i is T => i !== undefined && i.lifecycle === 'live');

const byAt = (a: Item<'attempt'>, b: Item<'attempt'>) =>
  compareInstantThenId({ at: a.fields.at, id: a.id }, { at: b.fields.at, id: b.id });

function selectDayTimeline(p: { readonly on: IsoDate }, r: ItemReader): readonly AnyItem[] {
  return live(r.list('event'))
    .filter((e) => dayOf(e.fields.start) === p.on)
    .sort((a, b) => compareInstantThenId({ at: a.fields.start, id: a.id }, { at: b.fields.start, id: b.id }));
}

function selectPriorityStack(p: { readonly on: IsoDate }, r: ItemReader): readonly AnyItem[] {
  const plan = live(r.list('day_plan')).find((d) => d.fields.on === p.on);
  return plan ? live(plan.fields.priorities.map((id) => r.get(id))) : [];
}

function selectTaskBoard(p: { readonly spaceId: SpaceId }, r: ItemReader): readonly AnyItem[] {
  return live(r.list('task', p.spaceId));
}

function selectTaskList(p: { readonly ids: readonly ItemId<'task'>[] }, r: ItemReader): readonly AnyItem[] {
  return live(p.ids.map((id) => r.get(id)));
}

/** Root first, then descendants breadth-first. A corrupt parent cycle cannot loop forever. */
function selectRoadmap(p: { readonly root: ItemId<'task'> }, r: ItemReader): readonly AnyItem[] {
  const root = r.get(p.root);
  if (!root || root.lifecycle !== 'live') return [];
  const tasks = live(r.list('task'));
  const out: Item<'task'>[] = [root];
  const seen = new Set<string>([root.id]);
  for (let i = 0; i < out.length; i++) {
    const parent = out[i] as Item<'task'>;
    for (const t of tasks) {
      if (t.fields.parent === parent.id && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out;
}

function selectOne<K extends KindName>(id: ItemId<K>, r: ItemReader): readonly AnyItem[] {
  return live([r.get(id) as AnyItem | undefined]);
}

function selectPeopleNotes(p: { readonly spaceId: SpaceId }, r: ItemReader): readonly AnyItem[] {
  return [...live(r.list('person', p.spaceId)), ...live(r.list('note', p.spaceId))];
}

/** The habit, then its logs (newest first) inside a `days`-long window ending at the newest log. */
function selectHabitRhythm(p: { readonly habit: ItemId<'habit'>; readonly days: number }, r: ItemReader): readonly AnyItem[] {
  const habit = r.get(p.habit);
  if (!habit || habit.lifecycle !== 'live') return [];
  const logs = live(r.list('habit_log'))
    .filter((l) => l.fields.habit === p.habit)
    .sort((a, b) => (a.fields.on < b.fields.on ? 1 : a.fields.on > b.fields.on ? -1 : 0));
  const newest = logs[0];
  if (!newest || p.days < 1) return [habit];
  const cutoff = Date.parse(newest.fields.on) - (Math.floor(p.days) - 1) * DAY_MS;
  return [habit, ...logs.filter((l) => Date.parse(l.fields.on) >= cutoff)];
}

function selectTrackAttempts(track: ItemId<'skill_track'>, r: ItemReader, keep: (a: Item<'attempt'>) => boolean): readonly AnyItem[] {
  const t = r.get(track);
  if (!t || t.lifecycle !== 'live') return [];
  return [t, ...live(r.list('attempt')).filter((a) => a.fields.track === track && keep(a)).sort(byAt)];
}

function selectMirrorFeed(p: { readonly spaceId: SpaceId | null }, r: ItemReader): readonly AnyItem[] {
  return p.spaceId === null ? [] : selectOne(p.spaceId, r);
}

/** The Space itself, followed by its live tasks, decisions, and notes for an inline Grok-Bot workspace card. */
function selectSpaceOverview(p: { readonly spaceId: SpaceId }, r: ItemReader): readonly AnyItem[] {
  const space = r.get(p.spaceId);
  if (!space || space.lifecycle !== 'live') return [];
  return [space, ...live(r.list('task', p.spaceId)), ...live(r.list('decision', p.spaceId)), ...live(r.list('note', p.spaceId))];
}

/** Today's check-in row (if already logged on `on`). */
function selectCheckIn(p: { readonly on: IsoDate }, r: ItemReader): readonly AnyItem[] {
  const found = live(r.list('check_in')).find((c) => c.fields.on === p.on);
  return found ? [found] : [];
}

/** Everything a live Daily Brief widget needs: day_plan + priorities + open tasks + habits + today's logs + active tracks. */
function selectDayBrief(p: { readonly on: IsoDate }, r: ItemReader): readonly AnyItem[] {
  const plan = live(r.list('day_plan')).find((d) => d.fields.on === p.on);
  const checkIn = live(r.list('check_in')).find((c) => c.fields.on === p.on);
  const tasks = live(r.list('task'));
  const habits = live(r.list('habit'));
  const logs = live(r.list('habit_log')).filter((l) => l.fields.on === p.on);
  const tracks = live(r.list('skill_track'));
  const slots = live(r.list('learn_slots'));
  const spaces = live(r.list('space'));
  return [
    ...(plan ? [plan] : []),
    ...(checkIn ? [checkIn] : []),
    ...slots,
    ...spaces,
    ...tasks,
    ...habits,
    ...logs,
    ...tracks,
  ];
}

export const CORE_BLOCKS = {
  day_timeline: bound({ on: f.date }, selectDayTimeline),
  priority_stack: bound({ on: f.date }, selectPriorityStack),
  task_board: bound({ spaceId: f.ref('space') }, selectTaskBoard),
  task_list: bound({ ids: f.doc(taskIdsSchema) }, selectTaskList),
  space_overview: bound({ spaceId: f.ref('space') }, selectSpaceOverview),
  check_in_card: bound({ on: f.date }, selectCheckIn),
  day_brief: bound({ on: f.date }, selectDayBrief),
  roadmap: bound({ root: f.ref('task') }, selectRoadmap),
  decision: bound({ id: f.ref('decision') }, (p, r) => selectOne(p.id, r)),
  people_notes: bound({ spaceId: f.ref('space') }, selectPeopleNotes),
  habit_rhythm: bound({ habit: f.ref('habit'), days: f.number }, selectHabitRhythm),
  skill_graph: bound({ track: f.ref('skill_track') }, (p, r) => selectTrackAttempts(p.track, r, () => true)),
  socratic_drill: bound(
    { track: f.ref('skill_track'), subskill: f.doc(subskillSchema), drill: f.doc(drillSchema), question: f.text },
    (p, r) => selectTrackAttempts(p.track, r, (a) => a.fields.drill === p.drill),
  ),
  micro_task: bound({ id: f.ref('task') }, (p, r) => selectOne(p.id, r)),
  mirror_feed: bound({ spaceId: f.opt(f.ref('space')) }, selectMirrorFeed),
  metric_chart: measured({ metric: f.oneOf(...METRICS), days: f.number }),
  weekly_review: measured({ weekOf: f.date }),
  diagnostic: authored({ track: f.ref('skill_track'), questions: f.doc(questionsSchema) }),
  comparison: authored({ title: f.text, options: f.doc(optionsSchema) }),
  concept_diagram: authored({ title: f.opt(f.text), nodes: f.doc(nodesSchema), links: f.doc(linksSchema) }),
  first_step: authored({ goal: f.text, step: f.text, minutes: f.number }),
  action_choices: authored({ prompt: f.text, choices: f.doc(choicesSchema) }),
  lockdown_card: authored({ preset: f.oneOf('focus', 'writing', 'bedtime'), minutes: f.number, why: f.text }),
  /** Id only; prose hydrates in the UI, never via the model. */
  mirror_ref: authored({ card: f.doc(cardSchema) }),
  /** The user moves it to the composer; nothing sends it. */
  draft_reply: authored({ card: f.doc(cardSchema), text: f.text }),
} satisfies Record<string, BlockSpec>;

export type CoreBlockName = keyof typeof CORE_BLOCKS;
export type ParamsOf<N extends CoreBlockName> = Infer<(typeof CORE_BLOCKS)[N]['params']>;
export type CoreBlock = { [N in CoreBlockName]: { readonly type: N; readonly params: ParamsOf<N> } }[CoreBlockName];
export type AnyBlock =
  | CoreBlock
  | { readonly type: ModuleKindName; readonly params: Readonly<Record<string, unknown>> }
  /** Renders inert. */
  | { readonly type: 'unverified'; readonly reason: string; readonly raw: string };
export type Hydrated<N extends CoreBlockName> = { readonly params: ParamsOf<N> } & ((typeof CORE_BLOCKS)[N]['data'] extends 'bound'
  ? { readonly items: readonly AnyItem[]; readonly missing: number }
  : (typeof CORE_BLOCKS)[N]['data'] extends 'measured'
    ? { readonly series: readonly MetricSeries[] | null }
    : unknown);

const MODULE_NAME = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9_]*$/;
export const isModuleName = (s: string): s is ModuleKindName => MODULE_NAME.test(s);
export const isCoreBlockName = (s: string): s is CoreBlockName => Object.hasOwn(CORE_BLOCKS, s);

function rawText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw) ?? '';
  } catch {
    return '';
  }
}

/** Never throws: anything malformed comes back as an inert `unverified` block. */
export function parseBlock(raw: unknown, moduleBlocks: Readonly<Record<string, BlockSpec>>): AnyBlock {
  const text = rawText(raw);
  const unverified = (reason: string): AnyBlock => ({ type: 'unverified', reason, raw: text });
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return unverified('not JSON');
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return unverified('expected { type, params }');
  const { type, params, ...extra } = value as Record<string, unknown>;
  if (typeof type !== 'string') return unverified('expected { type, params }');
  if (Object.keys(extra).length > 0) return unverified(`unexpected keys: ${Object.keys(extra).join(', ')}`);
  const spec: BlockSpec | undefined = isCoreBlockName(type)
    ? CORE_BLOCKS[type]
    : isModuleName(type) && Object.hasOwn(moduleBlocks, type)
      ? moduleBlocks[type]
      : undefined;
  if (!spec) return unverified(`unknown block ${type}`);
  const parsed = parseFields(spec.params, params ?? {});
  if (!parsed.ok) return unverified(parsed.issues.join('; '));
  return { type, params: parsed.value } as AnyBlock;
}

/** Unified placement: Space canvases place the exact same Block registry used in chat. */
export interface BlockPlacement {
  readonly block: CoreBlockName | ModuleKindName;
  readonly slot: 'main' | 'side';
  readonly order: number;
  readonly params: Readonly<Record<string, unknown>>;
}
export const layoutSchema: Schema<readonly BlockPlacement[]> = z.array(
  z
    .object({
      block: z.string().refine((s) => isCoreBlockName(s) || isModuleName(s), 'unknown block'),
      slot: z.enum(['main', 'side']),
      order: z.number().finite(),
      params: z.record(z.string(), z.unknown()),
    })
    .strict(),
) as Schema<readonly BlockPlacement[]>;

export type ConfirmDisposition = 'confirmed' | 'skipped';

export interface ConfirmRef {
  readonly ledgerId: LedgerId;
  readonly partIndex: number;
}

export interface SkillDraftPayload {
  readonly title: string;
  readonly summary: string;
  readonly instructions: string;
  readonly topics?: readonly string[];
  readonly spaceId?: SpaceId | null;
}

export type EvidenceRef = SourceRef | { readonly kind: 'metric'; readonly metric: MetricName };
export type ReplyPart =
  | { readonly part: 'text'; readonly text: string; readonly inline?: ChatMentionData }
  | { readonly part: 'block'; readonly block: AnyBlock }
  /** Only LiberPort.draft mints these. */
  | {
      readonly part: 'confirm';
      readonly intent: LiberDraftable;
      readonly confirmId?: string;
      readonly status?: ConfirmDisposition;
      readonly summary?: string | null;
      readonly resolvedAt?: Instant;
    }
  | { readonly part: 'quoted'; readonly card: CardId; readonly text: ExternalText }
  | { readonly part: 'external_decision'; readonly id: string }
  | { readonly part: 'skill_draft'; readonly draft: SkillDraftPayload }
  | {
      readonly part: 'image';
      readonly name: string;
      readonly mime: ImageAttachmentMime;
      readonly data: string;
      readonly size: number;
      readonly caption?: string;
    }
  | {
      readonly part: 'artifact';
      readonly artifactId: string;
      readonly title: string;
      readonly kind: ArtifactKind;
      readonly rev: number;
      readonly action: 'created' | 'updated';
      readonly summary?: string;
    };
export interface LedgerMessage {
  readonly id: LedgerId;
  readonly principal: Principal;
  /** An assistant reply from a tainted session is labelled `external`. */
  readonly label: Label;
  readonly at: Instant;
  readonly parts: readonly ReplyPart[];
  readonly evidence: readonly { readonly ref: EvidenceRef; readonly verified: boolean }[];
  readonly interrupted: boolean;
  /** Set on a reply written in Plan mode: `open` until the owner presses Start, `started` after, from any device. */
  readonly plan?: 'open' | 'started';
}
