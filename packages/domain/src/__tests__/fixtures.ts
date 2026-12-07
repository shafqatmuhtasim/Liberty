import fc from 'fast-check';
import type { AnyItem, FieldsOf, Instant, Item, ItemId, ItemReader, ItemVersion, KindName, PrereqEdge, SkillGraph, SpaceId, SubskillId } from '../index';
import { DAY_MS, instantFromMs, isSkillGraph, parseSkillGraph } from '../index';

export const T0 = Date.parse('2026-12-01T00:00:00.000Z');
export const at = (ms: number): Instant => instantFromMs(T0 + ms);
export const sid = (s: string) => s as SubskillId;

let counter = 0;
export function item<K extends KindName>(
  kind: K,
  fields: FieldsOf<K>,
  over: { id?: string; spaceId?: SpaceId | null; version?: number; lifecycle?: 'live' | 'archived'; body?: string } = {},
): Item<K> {
  return {
    id: (over.id ?? `${kind}-${++counter}`) as ItemId<K>,
    kind,
    spaceId: over.spaceId ?? null,
    version: (over.version ?? 1) as ItemVersion,
    lifecycle: over.lifecycle ?? 'live',
    fields,
    body: over.body ?? '',
    labels: {},
    needsReview: false,
  };
}

export function reader(items: readonly AnyItem[]): ItemReader {
  return {
    get: (id) => items.find((i) => i.id === id) as never,
    list: (kind, spaceId) => items.filter((i) => i.kind === kind && (spaceId === undefined || i.spaceId === spaceId)) as never,
  };
}

export function graph(ids: readonly string[], edges: readonly (readonly [string, string, number])[]): SkillGraph {
  const g = parseSkillGraph({
    subskills: ids.map((id) => ({ id, name: id.toUpperCase() })),
    edges: edges.map(([from, to, encompass]) => ({ from, to, encompass })),
  });
  if (!isSkillGraph(g)) throw new Error(g.join('; '));
  return g;
}

type AttemptFields = FieldsOf<'attempt'>;
export function attempt(id: string, subskill: string, atMs: number, over: Partial<AttemptFields> = {}): Item<'attempt'> {
  return item(
    'attempt',
    {
      track: 'track-1' as ItemId<'skill_track'>,
      subskill: sid(subskill),
      drill: `drill-${subskill}` as AttemptFields['drill'],
      mode: 'teach_back_text',
      grade: 'good',
      help: 'unaided',
      edgeCase: false,
      at: at(atMs),
      ...over,
    },
    { id },
  );
}

/** Random DAGs: edges only run from a lower to a higher index, so acyclicity holds by construction. */
export const arbDag = (minNodes = 4, maxNodes = 7) =>
  fc
    .integer({ min: minNodes, max: maxNodes })
    .chain((n) =>
      fc.tuple(
        fc.constant(n),
        fc.uniqueArray(
          fc
            .tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 }))
            .filter(([a, b]) => a < b),
          { selector: ([a, b]) => `${a}-${b}`, maxLength: (n * (n - 1)) / 2 },
        ),
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: (n * (n - 1)) / 2, maxLength: (n * (n - 1)) / 2 }),
      ),
    )
    .map(([n, pairs, weights]) => {
      const ids = Array.from({ length: n }, (_, i) => `s${i}`);
      const edges = pairs.map(([a, b], i) => [`s${a}`, `s${b}`, weights[i] ?? 0.5] as const);
      return graph(ids, edges);
    });

const MODES = ['diagnostic', 'teach_back_text', 'teach_back_voice', 'applied', 'integrative_final', 'real_world_rep'] as const;
const GRADES = ['again', 'hard', 'good', 'easy'] as const;
const HELP = ['unaided', 'hinted', 'after_reveal'] as const;

/** Attempts on a coarse 6-hour grid over 60 days, so (at) ties are common and the id tiebreak is exercised. */
export const arbAttempts = (g: SkillGraph) =>
  fc
    .array(
      fc.record({
        node: fc.integer({ min: 0, max: g.subskills.length - 1 }),
        slot: fc.integer({ min: 0, max: 240 }),
        mode: fc.constantFrom(...MODES),
        grade: fc.constantFrom(...GRADES),
        help: fc.constantFrom(...HELP),
        edgeCase: fc.boolean(),
      }),
      { maxLength: 40 },
    )
    .map((rows) =>
      rows.map((r, i) =>
        attempt(`a${String(i).padStart(3, '0')}`, g.subskills[r.node]?.id ?? 's0', (r.slot * DAY_MS) / 4, {
          mode: r.mode,
          grade: r.grade,
          help: r.help,
          edgeCase: r.edgeCase,
        }),
      ),
    );

/** Every path's product, maximised: the definition `encompassCredit` must match without enumerating paths. */
export function bruteForceCredit(g: SkillGraph, from: SubskillId): Map<SubskillId, number> {
  const best = new Map<SubskillId, number>();
  const walk = (node: SubskillId, acc: number) => {
    for (const e of g.edges as readonly PrereqEdge[]) {
      if (e.to !== node) continue;
      const v = acc * e.encompass;
      best.set(e.from, Math.max(best.get(e.from) ?? -1, v));
      walk(e.from, v);
    }
  };
  walk(from, 1);
  return best;
}
