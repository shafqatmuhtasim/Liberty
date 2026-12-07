import * as z from 'zod';
import type { Brand, NonEmpty, Schema, SubskillId } from './ids';
import { isNonEmpty } from './ids';
import { SchemaIssues } from './fields';

export interface Subskill {
  readonly id: SubskillId;
  readonly name: string;
}
/** `encompass` = fraction of `from` that is genuinely exercised when solving `to`. */
export interface PrereqEdge {
  readonly from: SubskillId;
  readonly to: SubskillId;
  readonly encompass: number;
}
export type SkillGraph = Brand<{ readonly subskills: readonly Subskill[]; readonly edges: readonly PrereqEdge[] }, 'AcyclicSkillGraph'>;

export const MIN_SUBSKILLS = 4;

const subskillId = z.string().min(1).transform((s) => s as SubskillId);
const shape = z.object({
  subskills: z.array(z.object({ id: subskillId, name: z.string().min(1) })),
  edges: z.array(z.object({ from: subskillId, to: subskillId, encompass: z.number() })),
});

/** Kahn's algorithm; returns null when a cycle leaves nodes unvisited. */
function topoOrder(ids: readonly SubskillId[], edges: readonly PrereqEdge[]): readonly SubskillId[] | null {
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const e of edges) indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
  const ready = ids.filter((id) => indegree.get(id) === 0);
  const order: SubskillId[] = [];
  while (ready.length > 0) {
    const id = ready.shift() as SubskillId;
    order.push(id);
    for (const e of edges) {
      if (e.from !== id) continue;
      const left = (indegree.get(e.to) ?? 0) - 1;
      indegree.set(e.to, left);
      if (left === 0) ready.push(e.to);
    }
  }
  return order.length === ids.length ? order : null;
}

/** ≥4 nodes, unique ids, known endpoints, 0 ≤ encompass ≤ 1, acyclic. Returns every issue found. */
export function parseSkillGraph(raw: unknown): SkillGraph | NonEmpty<string> {
  const parsed = shape.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'graph'}: ${i.message}`);
    return isNonEmpty(issues) ? issues : ['graph: invalid'];
  }
  const { subskills, edges } = parsed.data;
  const issues: string[] = [];
  if (subskills.length < MIN_SUBSKILLS) issues.push(`graph: needs at least ${MIN_SUBSKILLS} subskills, got ${subskills.length}`);
  const ids = new Set<SubskillId>();
  for (const s of subskills) {
    if (ids.has(s.id)) issues.push(`subskills: duplicate id ${s.id}`);
    ids.add(s.id);
  }
  const seen = new Set<string>();
  for (const e of edges) {
    if (!ids.has(e.from)) issues.push(`edges: unknown subskill ${e.from}`);
    if (!ids.has(e.to)) issues.push(`edges: unknown subskill ${e.to}`);
    if (e.from === e.to) issues.push(`edges: ${e.from} cannot be its own prerequisite`);
    if (!(e.encompass >= 0 && e.encompass <= 1)) issues.push(`edges: encompass ${e.from}→${e.to} must be within [0, 1]`);
    const key = JSON.stringify([e.from, e.to]);
    if (seen.has(key)) issues.push(`edges: duplicate edge ${e.from}→${e.to}`);
    seen.add(key);
  }
  if (issues.length === 0 && topoOrder([...ids], edges) === null) issues.push('edges: prerequisite cycle');
  return isNonEmpty(issues) ? issues : ({ subskills, edges } as unknown as SkillGraph);
}

export const isSkillGraph = (r: SkillGraph | NonEmpty<string>): r is SkillGraph => !Array.isArray(r);

export const skillGraphSchema: Schema<SkillGraph> = {
  parse(raw) {
    const r = parseSkillGraph(raw);
    if (!isSkillGraph(r)) throw new SchemaIssues(r);
    return r;
  },
};

export const prerequisitesOf = (graph: SkillGraph, id: SubskillId): readonly SubskillId[] =>
  graph.edges.filter((e) => e.to === id).map((e) => e.from);

/**
 * Best-path product of `encompass` to every ancestor of `from`. Max, not sum:
 * a diamond cannot pay twice. `from` itself is not in the result.
 */
export function encompassCredit(graph: SkillGraph, from: SubskillId): ReadonlyMap<SubskillId, number> {
  const order = topoOrder(graph.subskills.map((s) => s.id), graph.edges) ?? [];
  const best = new Map<SubskillId, number>([[from, 1]]);
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i] as SubskillId;
    const here = best.get(node);
    if (here === undefined) continue;
    for (const e of graph.edges) {
      if (e.to !== node) continue;
      const via = here * e.encompass;
      if (via > (best.get(e.from) ?? -1)) best.set(e.from, via);
    }
  }
  best.delete(from);
  return best;
}
