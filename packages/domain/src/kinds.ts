import * as z from 'zod';
import type { DrillId, ItemId, ItemVersion, Schema, SpaceId, SubskillId } from './ids';
import type { Fields, Infer, Parsed } from './fields';
import { f, parseFields } from './fields';
import type { Label } from './trust';
import { layoutSchema } from './blocks';
import { skillGraphSchema } from './skill-graph';

export interface KindDef {
  readonly fields: Fields;
  readonly appendOnly: boolean;
  /** Checked on the MERGED post-state inside the commit transaction. */
  readonly invariant?: (fields: never) => string | null;
}
const mutable = <const F extends Fields>(fields: F, invariant?: (v: Infer<F>) => string | null) =>
  ({ fields, appendOnly: false as const, invariant });
const appendOnly = <const F extends Fields>(fields: F) => ({ fields, appendOnly: true as const });

export type Priorities =
  | readonly [ItemId<'task'>]
  | readonly [ItemId<'task'>, ItemId<'task'>]
  | readonly [ItemId<'task'>, ItemId<'task'>, ItemId<'task'>];

const id = <K extends string>() => z.string().min(1).transform((s) => s as ItemId<K>);
const prioritiesSchema: Schema<Priorities> = z
  .array(id<'task'>())
  .min(1)
  .max(3)
  .refine((xs) => new Set(xs).size === xs.length, 'a task appears twice')
  .transform((xs) => xs as unknown as Priorities);
const textList: Schema<readonly string[]> = z.array(z.string());

export const CORE_KINDS = {
  space: mutable({
    name: f.text,
    accentHue: f.number,
    texture: f.oneOf('plain', 'grain', 'dither', 'glass', 'gradient'),
    icon: f.opt(f.oneOf('code', 'cube', 'rocket', 'heart', 'globe', 'terminal', 'layers', 'star')),
    effect: f.opt(f.text),
    layout: f.doc(layoutSchema),
  }),
  task: mutable({
    title: f.text,
    state: f.oneOf('todo', 'doing', 'done', 'dropped'),
    /** `micro` feeds the While-You-Wait queue. */
    size: f.oneOf('micro', 'normal'),
    /** Past due renders as "carried"; there is no "overdue" state. */
    due: f.opt(f.date),
    parent: f.opt(f.ref('task')),
  }),
  decision: mutable({
    title: f.text,
    state: f.oneOf('open', 'decided', 'reversed'),
    choice: f.opt(f.text),
    rejected: f.doc(textList),
  }),
  event: mutable({ title: f.text, start: f.instant, minutes: f.number, flex: f.oneOf('fixed', 'movable') }),
  note: mutable({ title: f.text }),
  person: mutable({ name: f.text, role: f.opt(f.text) }),
  habit: mutable({ title: f.text, direction: f.oneOf('build', 'break'), perWeek: f.number }),
  habit_log: appendOnly({ habit: f.ref('habit'), on: f.date, result: f.oneOf('done', 'slipped', 'skipped') }),
  check_in: mutable({ on: f.date, energy: f.oneOf('full_send', 'normal', 'low_battery'), mood: f.opt(f.number) }),
  day_plan: mutable({ on: f.date, priorities: f.doc(prioritiesSchema) }),
  /** Self-reported behaviour. Reconciled with OS intervals at READ time; never merged into them. */
  observation: appendOnly({
    category: f.oneOf('gaming', 'social', 'sleep', 'work', 'other'),
    from: f.opt(f.instant),
    to: f.opt(f.instant),
    precision: f.oneOf('exact', 'approximate'),
  }),
  skill_track: mutable({
    goal: f.text,
    graph: f.doc(skillGraphSchema),
    phase: f.oneOf('diagnosing', 'learning', 'assessing', 'complete', 'parked'),
  }),
  /** Singleton. The 1–2 active-track cap is the SHAPE: there is no third slot to fill. */
  learn_slots: mutable(
    { first: f.opt(f.ref('skill_track')), second: f.opt(f.ref('skill_track')) },
    (v) => (v.first !== null && v.first === v.second ? 'same track in both slots' : null),
  ),
  /** The only Learn evidence. There is no `read` mode: reading counts for zero. */
  attempt: appendOnly({
    track: f.ref('skill_track'),
    subskill: f.doc(z.string().min(1).transform((s) => s as SubskillId)),
    drill: f.doc(z.string().min(1).transform((s) => s as DrillId)),
    mode: f.oneOf('diagnostic', 'teach_back_text', 'teach_back_voice', 'applied', 'integrative_final', 'real_world_rep'),
    grade: f.oneOf('again', 'hard', 'good', 'easy'),
    help: f.oneOf('unaided', 'hinted', 'after_reveal'),
    edgeCase: f.bool,
    at: f.instant,
  }),
  /** Parking lot. */
  curiosity: mutable({ title: f.text, url: f.opt(f.text) }),
  /** Typed long-term memory: pinned core identity/rules or 1-line Life Map entry, with supersession chain. */
  memory: mutable({
    topic: f.text,
    category: f.oneOf('core', 'person', 'project', 'preference', 'commitment', 'procedure', 'pattern'),
    pinned: f.bool,
    confidence: f.oneOf('stated', 'observed'),
    validFrom: f.date,
    supersededBy: f.opt(f.ref('memory')),
  }),
  /** Pre-written gauntlet material. An item, so `forget()` reaches it through lineage. */
  roast_kit: mutable({ lines: f.doc(textList) }),
} satisfies Record<string, KindDef>;

export type CoreKinds = typeof CORE_KINDS;
export type CoreKindName = keyof CoreKinds;
export type ModuleKindName = `${string}/${string}`;
export type KindName = CoreKindName | ModuleKindName;
export type MutableKind =
  | { [K in CoreKindName]: CoreKinds[K]['appendOnly'] extends true ? never : K }[CoreKindName]
  | ModuleKindName;
export type FieldsOf<K> = K extends CoreKindName ? Infer<CoreKinds[K]['fields']> : Readonly<Record<string, unknown>>;

export interface Item<K extends KindName = KindName> {
  readonly id: ItemId<K>;
  readonly kind: K;
  readonly spaceId: SpaceId | null;
  readonly version: ItemVersion;
  readonly lifecycle: 'live' | 'archived';
  readonly fields: FieldsOf<K>;
  readonly body: string;
  /** Per field, plus "body". */
  readonly labels: Readonly<Record<string, Label>>;
  /** A source was forgotten; default Keep. */
  readonly needsReview: boolean;
}
type ItemOf<K> = K extends KindName ? Item<K> : never;
export type AnyItem = ItemOf<KindName>;

export interface ItemReader {
  get<K extends KindName>(id: ItemId<K>): Item<K> | undefined;
  list<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[];
}

export const isCoreKind = (k: string): k is CoreKindName => Object.hasOwn(CORE_KINDS, k);

/** Field schemas, then the kind invariant, on a full post-state. The engine runs this inside commit. */
export function parseKindFields(def: KindDef, raw: unknown): Parsed<Readonly<Record<string, unknown>>> {
  const parsed = parseFields(def.fields, raw);
  if (!parsed.ok || !def.invariant) return parsed;
  const broken = (def.invariant as (v: unknown) => string | null)(parsed.value);
  return broken === null ? parsed : { ok: false, issues: [broken] };
}

