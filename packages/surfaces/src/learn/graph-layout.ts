import type { SkillGraph, SubskillId } from "@liberty/domain";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface LaidEdge {
  readonly from: SubskillId;
  readonly to: SubskillId;
  readonly encompass: number;
  /** An SVG cubic from the prerequisite's exit port to the dependent's entry port. */
  readonly path: string;
  /** The curve's midpoint, where its weight label sits. */
  readonly mid: { readonly x: number; readonly y: number };
  /** The entry port, where the arrowhead lands. */
  readonly end: { readonly x: number; readonly y: number };
}

export interface GraphLayout {
  readonly width: number;
  readonly height: number;
  readonly boxes: ReadonlyMap<SubskillId, Box>;
  readonly edges: readonly LaidEdge[];
}

/**
 * Wide enough that a long subskill name sits on two lines, and tall enough that two lines, the state row and the
 * recall bar fit inside the tile's padding with room to spare (they need 126px). Never let a title clip.
 */
export const NODE_W = 272;
export const NODE_H = 136;
/** Room between tiers for a curve and its weight label, tight enough that a deep graph still reads as one drawing. */
const COL_GAP = 100;
const ROW_GAP = 44;
/** Room around the drawing so a lit node's glow and a weight label never touch the canvas edge. */
export const PAD = 56;
/** Ports spread along a node's edge so two curves never share an end. */
const PORT_SPREAD = 14;
const SWEEPS = 3;

/** Longest-path depth: a subskill sits one tier past its deepest prerequisite, so every edge points forward. */
function depths(graph: SkillGraph): Map<SubskillId, number> {
  const depth = new Map<SubskillId, number>(graph.subskills.map((s) => [s.id, 0]));
  for (let pass = 0; pass < graph.subskills.length; pass++) {
    let moved = false;
    for (const e of graph.edges) {
      const next = (depth.get(e.from) ?? 0) + 1;
      if (next > (depth.get(e.to) ?? 0)) {
        depth.set(e.to, next);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return depth;
}

/**
 * Topological tiers, ordered to untangle: sweeps down (each node follows the mean place of its prerequisites) and
 * back up (each follows its dependents) until crossings settle. Places are centred, so tiers of different sizes
 * compare fairly.
 */
function tiersOf(graph: SkillGraph): SubskillId[][] {
  const depth = depths(graph);
  const count = Math.max(0, ...depth.values()) + 1;
  const tiers: SubskillId[][] = Array.from({ length: count }, () => []);
  for (const s of graph.subskills) tiers[depth.get(s.id) ?? 0]?.push(s.id);

  const place = new Map<SubskillId, number>();
  const settle = () => {
    for (const tier of tiers) tier.forEach((id, i) => place.set(id, i - (tier.length - 1) / 2));
  };
  settle();
  const mean = (ids: readonly SubskillId[], fallback: number) => {
    const known = ids.map((id) => place.get(id)).filter((p): p is number => p !== undefined);
    return known.length > 0 ? known.reduce((a, b) => a + b, 0) / known.length : fallback;
  };
  const parents = (id: SubskillId) => graph.edges.filter((e) => e.to === id).map((e) => e.from);
  const children = (id: SubskillId) => graph.edges.filter((e) => e.from === id).map((e) => e.to);

  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let t = 1; t < tiers.length; t++) {
      tiers[t] = (tiers[t] ?? []).toSorted((a, b) => mean(parents(a), place.get(a) ?? 0) - mean(parents(b), place.get(b) ?? 0));
      settle();
    }
    for (let t = tiers.length - 2; t >= 0; t--) {
      tiers[t] = (tiers[t] ?? []).toSorted((a, b) => mean(children(a), place.get(a) ?? 0) - mean(children(b), place.get(b) ?? 0));
      settle();
    }
  }
  return tiers;
}

/**
 * Lays an acyclic skill graph out left to right in topological tiers, at a fixed, generous geometry: the canvas
 * zooms and pans, so the drawing never squeezes to fit. Four nodes or forty, labels never overlap. Pure.
 */
export function layoutGraph(graph: SkillGraph): GraphLayout {
  const tiers = tiersOf(graph);
  const tallest = Math.max(1, ...tiers.map((tier) => tier.length));
  const columnHeight = tallest * NODE_H + (tallest - 1) * ROW_GAP;
  const boxes = new Map<SubskillId, Box>();
  tiers.forEach((tier, t) => {
    const height = tier.length * NODE_H + (tier.length - 1) * ROW_GAP;
    const top = PAD + (columnHeight - height) / 2;
    tier.forEach((id, i) => {
      boxes.set(id, { x: PAD + t * (NODE_W + COL_GAP), y: top + i * (NODE_H + ROW_GAP), w: NODE_W, h: NODE_H });
    });
  });

  const centreY = (id: SubskillId) => {
    const box = boxes.get(id);
    return box ? box.y + box.h / 2 : 0;
  };
  /** Where on a node's side each of its edges attaches, ordered by where the other end sits. */
  const ports = (id: SubskillId, others: readonly SubskillId[]) => {
    const order = others.toSorted((a, b) => centreY(a) - centreY(b));
    const at = new Map<SubskillId, number>();
    order.forEach((other, i) => at.set(other, centreY(id) + (i - (order.length - 1) / 2) * PORT_SPREAD));
    return at;
  };

  const edges: LaidEdge[] = [];
  for (const e of graph.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) continue;
    const exits = ports(
      e.from,
      graph.edges.filter((x) => x.from === e.from).map((x) => x.to),
    );
    const entries = ports(
      e.to,
      graph.edges.filter((x) => x.to === e.to).map((x) => x.from),
    );
    const x1 = a.x + a.w;
    const y1 = exits.get(e.to) ?? a.y + a.h / 2;
    const x2 = b.x;
    const y2 = entries.get(e.from) ?? b.y + b.h / 2;
    const bend = Math.max(56, (x2 - x1) * 0.5);
    const path = `M${String(x1)},${String(y1)} C${String(x1 + bend)},${String(y1)} ${String(x2 - bend)},${String(y2)} ${String(x2)},${String(y2)}`;
    edges.push({ from: e.from, to: e.to, encompass: e.encompass, path, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, end: { x: x2, y: y2 } });
  }

  const width = PAD * 2 + tiers.length * NODE_W + Math.max(0, tiers.length - 1) * COL_GAP;
  const height = PAD * 2 + columnHeight;
  return { width, height, boxes, edges };
}
