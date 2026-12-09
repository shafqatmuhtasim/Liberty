import { Button, ChipButton, Dot, IconButton, Ring, Tile, cn } from "@liberty/ds";
import type { SubskillId } from "@liberty/domain";
import { encompassCredit, instantMs } from "@liberty/domain";
import {
  ArrowsInIcon,
  ChatCircleDotsIcon,
  CheckCircleIcon,
  LightningIcon,
  LockSimpleIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  NotePencilIcon,
  StudentIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { Tag } from "../shell/parts";
import { layoutGraph } from "./graph-layout";
import type { NodeState, TrackModel } from "./model";
import { GRADE_WORDS, HELP_WORDS, MODE_WORDS, STATE_LOOK, percent, plural, prereqsOf, weightWords } from "./model";
import { Count } from "./parts";

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2;
/** The canvas never opens smaller than this, so every name reads; Fit shows the whole graph when you want it. */
const READABLE_ZOOM = 0.82;
const STEP = 1.2;
/** How close to the canvas edge (under the toolbar and the legend) a node may sit before a jump to it recentres. */
const REVEAL_MARGIN = 64;

interface View {
  readonly x: number;
  readonly y: number;
  readonly k: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Which framing the canvas keeps while you have not moved it yourself: home (readable, on the node in focus) or the whole graph. */
type Frame = "home" | "fit";

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/**
 * One axis of a camera: a drawing narrower than the canvas sits in the middle; a wider one is placed where it is
 * wanted, but never so far that the canvas shows empty ground past the drawing's own margin.
 */
const settle = (canvas: number, drawing: number, wanted: number) => (drawing <= canvas ? (canvas - drawing) / 2 : Math.min(0, Math.max(canvas - drawing, wanted)));

const BAR: Readonly<Record<NodeState, string>> = {
  mastered: "bg-positive",
  fading: "bg-attention",
  progress: "bg-accent",
  frontier: "bg-accent",
  locked: "bg-ink-4",
};

function StateMark({ state }: { state: NodeState }) {
  if (state === "mastered") return <CheckCircleIcon size={14} weight="fill" aria-hidden="true" className="text-positive" />;
  if (state === "locked") return <LockSimpleIcon size={13} aria-hidden="true" className="text-ink-4" />;
  if (state === "fading") return <Dot variant="attention" />;
  return <Dot variant="accent" halo={state === "frontier"} />;
}

interface CanvasProps {
  readonly model: TrackModel;
  readonly selected: SubskillId | null;
  onSelect(id: SubskillId): void;
  onStudy(id: SubskillId): void;
}

/**
 * The prerequisite graph as a canvas you can move around: drag the empty ground to pan, scroll to pan, Ctrl and
 * scroll (or pinch) to zoom about the pointer, and the toolbar to step, fit or return to 100%. It opens at a zoom
 * where every name reads, on the node in focus; a node picked off-screen glides into view. Curves run from each
 * prerequisite to what it unlocks; their encompass weight shows where you look.
 */
function DagCanvas({ model, selected, onSelect, onStudy }: CanvasProps) {
  const layout = layoutGraph(model.graph);
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<SubskillId | null>(null);
  const [dragging, setDragging] = useState(false);
  // A hand on the canvas (a drag, a wheel, a resize) moves it exactly; the toolbar and a jump to a node glide.
  const [steering, setSteering] = useState(true);
  const drag = useRef<{ readonly px: number; readonly py: number; readonly x: number; readonly y: number } | null>(null);
  // Until you move the canvas yourself, it keeps its framing as the room resizes.
  const touched = useRef(false);
  const frame = useRef<Frame>("home");

  const box = selected ? layout.boxes.get(selected) : undefined;
  const focusX = box ? box.x + box.w / 2 : null;
  const focusY = box ? box.y + box.h / 2 : null;
  const anchor = useRef<Point | null>(focusX === null || focusY === null ? null : { x: focusX, y: focusY });
  useLayoutEffect(() => {
    anchor.current = focusX === null || focusY === null ? null : { x: focusX, y: focusY };
  }, [focusX, focusY]);

  /** A camera at zoom k with the point `at` of the drawing as near the middle of the canvas as the drawing allows. */
  const centredOn = useCallback(
    (el: HTMLElement, k: number, at: Point | null): View => {
      const target = at ?? { x: layout.width / 2, y: layout.height / 2 };
      return {
        k,
        x: settle(el.clientWidth, layout.width * k, el.clientWidth / 2 - target.x * k),
        y: settle(el.clientHeight, layout.height * k, el.clientHeight / 2 - target.y * k),
      };
    },
    [layout.width, layout.height],
  );

  const wholeZoom = useCallback((el: HTMLElement) => Math.min(el.clientWidth / layout.width, el.clientHeight / layout.height, 1), [layout.width, layout.height]);

  /** Home: the whole graph when it reads at that size, otherwise a readable zoom on the node in focus. */
  const home = useCallback(() => {
    const el = viewport.current;
    if (!el || el.clientWidth === 0) return;
    setView(centredOn(el, clampZoom(Math.max(READABLE_ZOOM, wholeZoom(el))), anchor.current));
  }, [centredOn, wholeZoom]);

  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el || el.clientWidth === 0) return;
    setView(centredOn(el, clampZoom(wholeZoom(el)), null));
  }, [centredOn, wholeZoom]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = viewport.current;
    if (!el) return;
    touched.current = true;
    const ox = cx ?? el.clientWidth / 2;
    const oy = cy ?? el.clientHeight / 2;
    setView((v) => {
      const k = clampZoom(v.k * factor);
      const ratio = k / v.k;
      return { k, x: ox - (ox - v.x) * ratio, y: oy - (oy - v.y) * ratio };
    });
  }, []);

  const step = (factor: number) => {
    setSteering(false);
    zoomAt(factor);
  };

  const actualSize = () => {
    const el = viewport.current;
    if (!el) return;
    touched.current = true;
    setSteering(false);
    setView(centredOn(el, 1, anchor.current));
  };

  useLayoutEffect(() => {
    touched.current = false;
    frame.current = "home";
    home();
  }, [home]);

  // A node picked from the inspector (a prerequisite, an unlock) that sits off-screen glides into the middle.
  const shown = useRef(selected);
  useEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    const el = viewport.current;
    if (!el || focusX === null || focusY === null || !box) return;
    const left = view.x + box.x * view.k;
    const top = view.y + box.y * view.k;
    const inView =
      left >= REVEAL_MARGIN &&
      top >= REVEAL_MARGIN &&
      left + box.w * view.k <= el.clientWidth - REVEAL_MARGIN &&
      top + box.h * view.k <= el.clientHeight - REVEAL_MARGIN;
    if (inView) return;
    touched.current = true;
    setSteering(false);
    setView(centredOn(el, view.k, { x: focusX, y: focusY }));
  }, [selected, box, focusX, focusY, view, centredOn]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (touched.current) return;
      setSteering(true);
      if (frame.current === "fit") fit();
      else home();
    });
    observer.observe(el);
    // A wheel over the canvas moves the canvas, never the room: it has to be a listener that may cancel.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setSteering(true);
      const rect = el.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        zoomAt(Math.exp(-event.deltaY * 0.0022), event.clientX - rect.left, event.clientY - rect.top);
        return;
      }
      touched.current = true;
      setView((v) => ({ ...v, x: v.x - event.deltaX, y: v.y - event.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [fit, home, zoomAt]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y };
    touched.current = true;
    setSteering(true);
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from) return;
    setView((v) => ({ ...v, x: from.x + event.clientX - from.px, y: from.y + event.clientY - from.py }));
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  const focus = selected ?? hover;
  const credit = selected ? encompassCredit(model.graph, selected) : new Map<SubskillId, number>();
  const lit = (from: SubskillId, to: SubskillId) => selected !== null && credit.has(from) && (to === selected || credit.has(to));
  const near = (from: SubskillId, to: SubskillId) => focus !== null && (from === focus || to === focus);
  const plane = { width: layout.width, height: layout.height, transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.k)})` } as CSSProperties;
  const ruling = { "--ruling-x": `${String(view.x)}px`, "--ruling-y": `${String(view.y)}px`, "--ruling-k": String(view.k) } as CSSProperties;

  return (
    <div
      className="relative min-h-0 min-w-0 overflow-hidden bg-sunken"
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select")) return;
        if (event.key === "+" || event.key === "=") step(STEP);
        else if (event.key === "-" || event.key === "_") step(1 / STEP);
        else if (event.key === "0") actualSize();
      }}
    >
      <div
        ref={viewport}
        role="group"
        aria-label={`Skill graph for ${model.track.fields.goal}. Drag to pan, Ctrl and scroll to zoom.`}
        data-dragging={dragging ? "" : undefined}
        data-steering={steering ? "" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={ruling}
        className="absolute inset-0 cursor-grab touch-none drafting-grid camera-glide select-none data-dragging:cursor-grabbing"
      >
        <div style={plane} data-steering={steering ? "" : undefined} className="absolute top-0 left-0 origin-top-left camera-glide">
          <svg aria-hidden="true" width={layout.width} height={layout.height} className="absolute inset-0 overflow-visible">
            {layout.edges.map((edge) => {
              const isLit = lit(edge.from, edge.to);
              const isNear = near(edge.from, edge.to);
              return (
                <g key={`${edge.from}>${edge.to}`}>
                  <path d={edge.path} strokeWidth={isNear ? 1.75 : 1.25} className={cn("fill-none transition-[stroke] duration-hover ease-out", isNear ? "stroke-ink-3" : "stroke-line-2-more")} />
                  <path d={edge.path} strokeWidth={2.25} className={cn("fill-none stroke-accent transition-opacity duration-swell ease-out", isLit ? "opacity-100" : "opacity-0")} />
                  <circle cx={edge.end.x} cy={edge.end.y} r={3} className={isLit ? "fill-accent" : isNear ? "fill-ink-3" : "fill-ink-4"} />
                </g>
              );
            })}
          </svg>

          {layout.edges.map((edge) => {
            const shown = lit(edge.from, edge.to) || near(edge.from, edge.to);
            const at = { left: edge.mid.x, top: edge.mid.y } as CSSProperties;
            return (
              <span
                key={`w:${edge.from}>${edge.to}`}
                aria-hidden="true"
                style={at}
                className={cn(
                  "pointer-events-none absolute -translate-1/2 rounded-full px-1.75 py-0.5 text-micro font-medium tabular-nums shadow-hairline transition-opacity duration-hover ease-out",
                  lit(edge.from, edge.to) ? "bg-accent-soft text-accent-text" : "bg-raised text-ink-2",
                  shown ? "opacity-100" : "opacity-0",
                )}
              >
                {weightWords(edge.encompass)}
              </span>
            );
          })}

          {model.graph.subskills.map((subskill) => {
            const box = layout.boxes.get(subskill.id);
            if (!box) return null;
            const state = model.stateOf(subskill.id);
            const level = model.levelOf(subskill.id);
            const recall = model.mastery.get(subskill.id)?.retrievability ?? null;
            const reps = model.attemptsOn(subskill.id).length;
            const refresh = credit.get(subskill.id);
            const chosen = selected === subskill.id;
            const place = { left: box.x, top: box.y, width: box.w, height: box.h } as CSSProperties;
            const fill = { width: `${String(level * 20)}%` } as CSSProperties;
            return (
              <div key={subskill.id} style={place} className="absolute">
                <Tile
                  selected={chosen}
                  aria-pressed={chosen}
                  aria-label={`${subskill.name}: ${STATE_LOOK[state].label}, level ${String(level)} of 5, recall ${percent(recall)}`}
                  onClick={() => {
                    onSelect(subskill.id);
                  }}
                  onDoubleClick={() => {
                    onStudy(subskill.id);
                  }}
                  onPointerEnter={() => {
                    setHover(subskill.id);
                  }}
                  onPointerLeave={() => {
                    setHover((last) => (last === subskill.id ? null : last));
                  }}
                  className="h-full"
                >
                  {state === "frontier" || state === "progress" ? (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] border border-accent shadow-halo" />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 rounded-[inherit] bg-accent-soft transition-opacity duration-hover ease-out",
                      refresh === undefined ? "opacity-0" : "opacity-70",
                    )}
                  />
                  <span className={cn("relative flex h-full flex-col", state === "locked" && refresh === undefined && !chosen && "opacity-55")}>
                    <span className="flex items-center gap-1.5 text-caption font-medium text-ink-3">
                      <StateMark state={state} />
                      <span className={cn(state === "frontier" || state === "progress" ? "text-accent-text" : state === "mastered" ? "text-positive-text" : state === "fading" ? "text-attention-text" : "")}>
                        {refresh === undefined ? STATE_LOOK[state].label : `Refresh ${weightWords(refresh)}`}
                      </span>
                      <span className="ms-auto tabular-nums">L{level}</span>
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-body-sm leading-snug font-medium text-pretty text-ink">{subskill.name}</span>
                    <span className="mt-auto flex flex-col gap-1.5">
                      <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-track">
                        <span style={fill} className={cn("block h-full rounded-full transition-[width] duration-ring ease-out", BAR[state])} />
                      </span>
                      <span className="flex items-center justify-between text-micro font-medium text-ink-3 tabular-nums">
                        <span>Recall {percent(recall)}</span>
                        <span>{plural(reps, "rep")}</span>
                      </span>
                    </span>
                  </span>
                </Tile>
              </div>
            );
          })}
        </div>
      </div>

      <div className="absolute start-4 top-4 flex items-center gap-0.5 rounded-full bg-raised p-1 shadow-raised">
        <IconButton label="Zoom out" icon={<MagnifyingGlassMinusIcon />} disabled={view.k <= MIN_ZOOM} onClick={() => step(1 / STEP)} />
        <span className="min-w-12 text-center text-label font-medium text-ink-2 tabular-nums" aria-live="polite">
          {Math.round(view.k * 100)}%
        </span>
        <IconButton label="Zoom in" icon={<MagnifyingGlassPlusIcon />} disabled={view.k >= MAX_ZOOM} onClick={() => step(STEP)} />
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-line-2" />
        <Button
          variant="ghost"
          size="xs"
          icon={<ArrowsInIcon />}
          onClick={() => {
            touched.current = false;
            frame.current = "fit";
            setSteering(false);
            fit();
          }}
        >
          Fit
        </Button>
        <Button variant="ghost" size="xs" onClick={actualSize}>
          Reset 100%
        </Button>
      </div>

      <ul aria-label="Legend" className="absolute start-4 bottom-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-full bg-raised px-3.5 py-2 text-caption text-ink-2 shadow-raised">
        {(["frontier", "progress", "fading", "mastered", "locked"] as const).map((state) => (
          <li key={state} className="flex items-center gap-1.5">
            <StateMark state={state} />
            {STATE_LOOK[state].label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function InspectorSection({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5 border-t border-line px-5 py-4.5">
      <h3 className="flex items-center gap-2 text-caption font-medium text-ink-3">
        {title}
        {count === undefined ? null : <Count>{count}</Count>}
      </h3>
      {children}
    </section>
  );
}

interface InspectorProps {
  readonly model: TrackModel;
  readonly selected: SubskillId | null;
  onSelect(id: SubskillId): void;
  onStudy(id: SubskillId): void;
  onFeynman(id: SubskillId): void;
  onGrill(id: SubskillId): void;
}

function Inspector({ model, selected, onSelect, onStudy, onFeynman, onGrill }: InspectorProps) {
  if (!selected) {
    const counts = (["frontier", "progress", "fading", "mastered", "locked"] as const).map((state) => ({
      state,
      count: model.graph.subskills.filter((s) => model.stateOf(s.id) === state).length,
    }));
    return (
      <div className="flex flex-col">
        <div className="flex flex-col gap-2 px-5 pt-5 pb-4.5">
          <TreeStructureIcon size={20} aria-hidden="true" className="text-ink-3" />
          <h2 className="text-body font-medium text-ink">Pick a subskill</h2>
          <p className="text-label text-pretty text-ink-3">
            Select a node to see what it needs, what it unlocks, and which prerequisites an unaided pass refreshes for free. Double-click to study it.
          </p>
        </div>
        <InspectorSection title="Across the graph" count={model.graph.subskills.length}>
          <ul className="flex flex-col gap-2">
            {counts.map(({ state, count }) => (
              <li key={state} className="flex items-center gap-2.5 text-body-sm text-ink-2">
                <StateMark state={state} />
                <span className="flex-1">{STATE_LOOK[state].label}</span>
                <span className="font-medium text-ink tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </InspectorSection>
        {model.next ? (
          <InspectorSection title="Next best rep">
            <ChipButton
              onClick={() => {
                if (model.next) onSelect(model.next.target);
              }}
              className="self-start"
            >
              {model.nameOf(model.next.target)}
            </ChipButton>
          </InspectorSection>
        ) : null}
      </div>
    );
  }

  const state = model.stateOf(selected);
  const level = model.levelOf(selected);
  const recall = model.mastery.get(selected)?.retrievability ?? null;
  const name = model.nameOf(selected);
  const prereqs = prereqsOf(model.graph, selected);
  const unlocks = model.dependentsOf(selected);
  const credit = [...encompassCredit(model.graph, selected)].toSorted((a, b) => b[1] - a[1]);
  const recent = model.attemptsOn(selected).slice(0, 6);

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 px-5 pt-5 pb-4.5">
        <div className="flex items-start gap-3.5">
          <Ring value={level * 20} size="lg" label={`${name}: level ${String(level)} of 5`} />
          <div className="min-w-0 flex-1">
            <h2 className="text-body font-medium text-pretty text-ink">{name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-label text-ink-2 tabular-nums">
              <Tag tone={STATE_LOOK[state].tone}>{STATE_LOOK[state].label}</Tag>
              <span>Level {level} of 5</span>
              <span className="text-ink-3">Recall {percent(recall)}</span>
            </p>
          </div>
        </div>
        <p className="text-caption text-ink-3">{STATE_LOOK[state].line}.</p>
        <div className="flex flex-col gap-2">
          <Button variant="primary" size="sm" icon={<StudentIcon />} onClick={() => onStudy(selected)}>
            Study in Socratic Studio
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" icon={<NotePencilIcon />} onClick={() => onFeynman(selected)}>
              Feynman note
            </Button>
            <Button variant="secondary" size="sm" icon={<ChatCircleDotsIcon />} onClick={() => onGrill(selected)}>
              Grill me
            </Button>
          </div>
        </div>
      </div>

      <InspectorSection title="Prerequisites" count={prereqs.length}>
        {prereqs.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {prereqs.map((id) => (
              <ChipButton key={id} onClick={() => onSelect(id)}>
                <span className="inline-flex items-center gap-1.5">
                  <StateMark state={model.stateOf(id)} />
                  {model.nameOf(id)}
                </span>
              </ChipButton>
            ))}
          </div>
        ) : (
          <p className="text-label text-ink-3">A root: nothing comes before it.</p>
        )}
      </InspectorSection>

      <InspectorSection title="Unlocks" count={unlocks.length}>
        {unlocks.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {unlocks.map((id) => (
              <ChipButton key={id} onClick={() => onSelect(id)}>
                <span className="inline-flex items-center gap-1.5">
                  <StateMark state={model.stateOf(id)} />
                  {model.nameOf(id)}
                </span>
              </ChipButton>
            ))}
          </div>
        ) : (
          <p className="text-label text-ink-3">The top of the graph: this is what the track builds to.</p>
        )}
      </InspectorSection>

      <InspectorSection title="Encompass refresh credit" count={credit.length}>
        {credit.length > 0 ? (
          <>
            <ul className="flex flex-col gap-2.5">
              {credit.map(([id, weight]) => {
                const fill = { width: `${String(Math.round(weight * 100))}%` } as CSSProperties;
                return (
                  <li key={id} className="flex flex-col gap-1">
                    <span className="flex items-center justify-between gap-3 text-label">
                      <span className="min-w-0 truncate text-ink-2">{model.nameOf(id)}</span>
                      <span className="shrink-0 font-medium text-accent-text tabular-nums">{weightWords(weight)}</span>
                    </span>
                    <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-track">
                      <span style={fill} className="block h-full rounded-full bg-accent" />
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="flex items-start gap-1.5 text-caption text-ink-3">
              <LightningIcon size={12} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-text" />
              An unaided pass here refreshes each ancestor by its weight: free review, no extra rep.
            </p>
          </>
        ) : (
          <p className="text-label text-ink-3">No ancestors to refresh.</p>
        )}
      </InspectorSection>

      <InspectorSection title="Recent attempts" count={model.attemptsOn(selected).length}>
        {recent.length > 0 ? (
          <ul className="flex flex-col">
            {recent.map((attempt) => (
              <li key={attempt.id} className="flex items-center gap-2.5 border-t border-line py-2 first:border-t-0">
                <Tag tone={attempt.fields.grade === "again" ? "attention" : attempt.fields.grade === "easy" || attempt.fields.grade === "good" ? "accent" : "plain"}>
                  {GRADE_WORDS[attempt.fields.grade]}
                </Tag>
                <span className="min-w-0 flex-1 truncate text-label text-ink-2">
                  {MODE_WORDS[attempt.fields.mode]} · {HELP_WORDS[attempt.fields.help]}
                  {attempt.fields.edgeCase ? " · edge case" : ""}
                </span>
                <time dateTime={attempt.fields.at} className="shrink-0 text-caption text-ink-3">
                  {new Date(instantMs(attempt.fields.at)).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-label text-ink-3">Not drilled yet. The first rep sets its memory.</p>
        )}
      </InspectorSection>
    </div>
  );
}

export type TreeTabProps = InspectorProps;

/** The skill tree: the whole prerequisite graph on a canvas, and an inspector for the node you pick. */
export function TreeTab(props: TreeTabProps) {
  const { model, selected, onSelect, onStudy } = props;
  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1fr)_22rem] @max-split/horizon:grid-cols-1 @max-split/horizon:grid-rows-[minmax(0,1fr)_minmax(0,40%)]">
      <DagCanvas model={model} selected={selected} onSelect={onSelect} onStudy={onStudy} />
      <aside aria-label="Inspector" className="min-h-0 overflow-y-auto border-s border-line bg-raised scrollbar-quiet @max-split/horizon:border-s-0 @max-split/horizon:border-t">
        <Inspector {...props} />
      </aside>
    </div>
  );
}
