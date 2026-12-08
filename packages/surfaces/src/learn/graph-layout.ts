import type { SkillGraph, SubskillId } from "@liberty/domain";

export type Orientation = "across" | "down";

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
  /** An SVG cubic from the prerequisite's exit to the dependent's entry. */
  readonly path: string;
  /** The midpoint of that curve, where the weight sits. */
  readonly mid: { readonly x: number; readonly y: number };
}

export interface GraphLayout {
  readonly orientation: Orientation;
  readonly width: number;
  readonly height: number;
  readonly boxes: ReadonlyMap<SubskillId, Box>;
  readonly edges: readonly LaidEdge[];
}

const NODE_W = 212;
const NODE_H = 78;
const MIN_GAP_ACROSS = 64;
const MAX_GAP_ACROSS = 148;
const ROW_GAP = 16;
const TIER_GAP_DOWN = 52;
const COL_GAP_DOWN = 12;

/** Longest-path depth: a subskill sits one tier past its deepest prerequisite, so every edge points forward. */
function tiersOf(graph: SkillGraph): readonly (readonly SubskillId[])[] {
  const depth = new Map<SubskillId, number>(graph.subskills.map((s) => [s.id, 0]));
  // The graph is acyclic, so relaxing every edge once per node settles every depth.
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
  const count = Math.max(0, ...depth.values()) + 1;
  const tiers: SubskillId[][] = Array.from({ length: count }, () => []);
  for (const s of graph.subskills) tiers[depth.get(s.id) ?? 0]?.push(s.id);
  // One barycentre pass: each tier follows the average place of its prerequisites, which untangles most crossings.
  for (let t = 1; t < tiers.length; t++) {
    const above = tiers[t - 1] ?? [];
    const place = (id: SubskillId) => {
      const parents = graph.edges.filter((e) => e.to === id).map((e) => above.indexOf(e.from)).filter((i) => i >= 0);
      return parents.length > 0 ? parents.reduce((a, b) => a + b, 0) / parents.length : Number.POSITIVE_INFINITY;
    };
    tiers[t] = (tiers[t] ?? []).toSorted((a, b) => place(a) - place(b));
  }
  return tiers;
}

/**
 * Lays an acyclic skill graph out in topological tiers: left to right when the room is wide enough, top to bottom
 * when it is not. Pure, so it is computed from the width and nothing else.
 */
export function layoutGraph(graph: SkillGraph, available: number): GraphLayout {
  const tiers = tiersOf(graph);
  const widest = Math.max(1, ...tiers.map((tier) => tier.length));
  const acrossWidth = tiers.length * NODE_W + (tiers.length - 1) * MIN_GAP_ACROSS;
  const orientation: Orientation = available >= acrossWidth || available === 0 ? "across" : "down";
  const boxes = new Map<SubskillId, Box>();
  let width: number;
  let height: number;

  if (orientation === "across") {
    const gap = tiers.length > 1 ? Math.min(MAX_GAP_ACROSS, Math.max(MIN_GAP_ACROSS, (available - tiers.length * NODE_W) / (tiers.length - 1))) : 0;
    width = tiers.length * NODE_W + (tiers.length - 1) * gap;
    height = widest * NODE_H + (widest - 1) * ROW_GAP;
    tiers.forEach((tier, t) => {
      const offset = ((widest - tier.length) * (NODE_H + ROW_GAP)) / 2;
      tier.forEach((id, i) => {
        boxes.set(id, { x: t * (NODE_W + gap), y: offset + i * (NODE_H + ROW_GAP), w: NODE_W, h: NODE_H });
      });
    });
  } else {
    const w = Math.min(NODE_W, (available - (widest - 1) * COL_GAP_DOWN) / widest);
    width = available;
    height = tiers.length * NODE_H + (tiers.length - 1) * TIER_GAP_DOWN;
    tiers.forEach((tier, t) => {
      const row = tier.length * w + (tier.length - 1) * COL_GAP_DOWN;
      const start = (available - row) / 2;
      tier.forEach((id, i) => {
        boxes.set(id, { x: start + i * (w + COL_GAP_DOWN), y: t * (NODE_H + TIER_GAP_DOWN), w, h: NODE_H });
      });
    });
  }

  const edges: LaidEdge[] = [];
  for (const e of graph.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) continue;
    const [x1, y1, x2, y2] = orientation === "across" ? [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
    const path =
      orientation === "across"
        ? `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`
        : `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}`;
    edges.push({ from: e.from, to: e.to, encompass: e.encompass, path, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 } });
  }
  return { orientation, width, height, boxes, edges };
}

/** “0.6×”: how much of a prerequisite a pass on the dependent exercises. */
export const weightWords = (encompass: number): string => `${String(Math.round(encompass * 100) / 100)}×`;
