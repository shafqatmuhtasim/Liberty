import { Dot, Ring, Tile, cn } from "@liberty/ds";
import type { Mastery, SkillGraph, SubskillId } from "@liberty/domain";
import { DESIRED_RETENTION, FIRE_MIN_CREDIT, encompassCredit } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { layoutGraph, weightWords } from "./graph-layout";

export type NodeState = "frontier" | "fading" | "held" | "ahead";

const STATE_WORDS: Readonly<Record<NodeState, string>> = {
  frontier: "Frontier",
  fading: "Fading",
  held: "Held",
  ahead: "Locked",
};

/** Where a subskill stands: on the frontier, held but fading, held, or waiting on its prerequisites. */
export function nodeState(id: SubskillId, mastery: Mastery, frontier: ReadonlySet<SubskillId>): NodeState {
  if (frontier.has(id)) return "frontier";
  const m = mastery.get(id);
  if ((m?.level ?? 0) < 3) return "ahead";
  return (m?.retrievability ?? 1) < DESIRED_RETENTION ? "fading" : "held";
}

/** The ancestors a pass on `id` implicitly refreshes, with the credit each one gets: FIRe. */
export function refreshCredit(graph: SkillGraph, id: SubskillId): ReadonlyMap<SubskillId, number> {
  return new Map([...encompassCredit(graph, id)].filter(([, credit]) => credit >= FIRE_MIN_CREDIT));
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setWidth(Math.round(box.width));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, width];
}

export interface SkillGraphViewProps {
  readonly graph: SkillGraph;
  readonly mastery: Mastery;
  readonly frontier: ReadonlySet<SubskillId>;
  readonly selected: SubskillId | null;
  onSelect(id: SubskillId): void;
}

/**
 * The skill graph as an instrument: subskills in topological tiers, prerequisites drawn as hairline curves with
 * their encompass weight. Pick a node and the paths its implicit refresh travels light up, ember to the root.
 */
export function SkillGraphView({ graph, mastery, frontier, selected, onSelect }: SkillGraphViewProps) {
  const [ref, available] = useWidth<HTMLDivElement>();
  const layout = layoutGraph(graph, available);
  const credit = selected ? refreshCredit(graph, selected) : new Map<SubskillId, number>();
  const reached = (id: SubskillId) => id === selected || credit.has(id);
  const canvas = { width: layout.width, height: layout.height } as CSSProperties;

  return (
    <div ref={ref} className="w-full">
      <div role="group" aria-label="Skill graph" style={canvas} className="relative mx-auto">
        <svg aria-hidden="true" width={layout.width} height={layout.height} className="absolute inset-0 overflow-visible">
          {layout.edges.map((edge) => {
            const lit = selected !== null && reached(edge.to) && credit.has(edge.from);
            const end = layout.boxes.get(edge.to);
            const [ex, ey] = end ? (layout.orientation === "across" ? [end.x, end.y + end.h / 2] : [end.x + end.w / 2, end.y]) : [0, 0];
            return (
              <g key={`${edge.from}>${edge.to}`}>
                <path d={edge.path} strokeWidth={1.25} className="fill-none stroke-line-2" />
                <path
                  d={edge.path}
                  strokeWidth={2}
                  className={cn("fill-none stroke-accent transition-opacity duration-swell ease-out", lit ? "opacity-100" : "opacity-0")}
                />
                <circle cx={ex} cy={ey} r={2.5} className={lit ? "fill-accent" : "fill-ink-4"} />
              </g>
            );
          })}
        </svg>

        {layout.edges.map((edge) => {
          const lit = selected !== null && reached(edge.to) && credit.has(edge.from);
          const at = { left: edge.mid.x, top: edge.mid.y } as CSSProperties;
          return (
            <span
              key={`w:${edge.from}>${edge.to}`}
              aria-hidden="true"
              style={at}
              className={cn(
                "absolute -translate-1/2 rounded-full px-1.5 py-px text-micro font-medium tabular-nums shadow-hairline",
                lit ? "bg-accent-soft text-accent-text" : "bg-raised text-ink-3",
              )}
            >
              {weightWords(edge.encompass)}
            </span>
          );
        })}

        {graph.subskills.map((subskill) => {
          const box = layout.boxes.get(subskill.id);
          if (!box) return null;
          const m = mastery.get(subskill.id);
          const level = m?.level ?? 0;
          const recall = m?.retrievability;
          const state = nodeState(subskill.id, mastery, frontier);
          const refresh = credit.get(subskill.id);
          const place = { left: box.x, top: box.y, width: box.w, height: box.h } as CSSProperties;
          const recallWords = recall === null || recall === undefined ? "not drilled yet" : `recall ${String(Math.round(recall * 100))}%`;
          return (
            <div key={subskill.id} style={place} className="absolute">
              <Tile
                aria-pressed={selected === subskill.id}
                aria-label={`${subskill.name}: level ${String(level)} of 5, ${STATE_WORDS[state].toLowerCase()}, ${recallWords}`}
                onClick={() => {
                  onSelect(subskill.id);
                }}
                className="h-full"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-[inherit] bg-accent-soft transition-opacity duration-hover ease-out",
                    refresh === undefined ? "opacity-0" : "opacity-100",
                  )}
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-[inherit] shadow-chosen transition-opacity duration-hover ease-out",
                    selected === subskill.id ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className={cn("relative flex h-full items-center gap-2.5", state === "ahead" && refresh === undefined && "opacity-60")}>
                  <Ring value={level * 20} size="lg" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-label leading-tight font-medium text-ink">{subskill.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden text-caption whitespace-nowrap text-ink-3 tabular-nums">
                      {refresh === undefined ? (
                        <span className={cn(state === "frontier" && "font-medium text-accent-text", state === "fading" && "font-medium text-attention-text")}>
                          {STATE_WORDS[state]}
                        </span>
                      ) : (
                        <span className="font-medium text-accent-text">Refresh {weightWords(refresh)}</span>
                      )}
                      {refresh === undefined ? <span>L{level}</span> : null}
                      {recall === null || recall === undefined || refresh !== undefined ? null : <span>{Math.round(recall * 100)}%</span>}
                    </span>
                  </span>
                </span>
                {state === "frontier" ? <Dot variant="accent" halo className="absolute end-2.5 top-2.5" /> : null}
              </Tile>
            </div>
          );
        })}
      </div>
    </div>
  );
}
