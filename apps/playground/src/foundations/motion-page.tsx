import { useReducedMotion } from "@liberty/ds";
import { useEffect, useRef } from "react";
import { DocSection } from "../shell/doc-section";
import { bezier, durationMs, durationTokens, easeTokens } from "./tokens";

const EASE_USE: Readonly<Record<string, string>> = {
  out: "Entrances, press release, popovers.",
  detent: "Anything the user caused: a fast start, a soft landing, no overshoot.",
  "in-out": "Things that move on screen, like the curtain.",
  drawer: "The Liber drawer and sheets.",
  standard: "Quiet state changes and the scene fading in.",
  settle: "The check's tick and the switch: a critically damped spring.",
};

/** The four materials of the motion grammar, each with the duration tokens that belong to it. */
const MATERIALS = [
  {
    title: "1 · Tactile detent",
    note: "A press, a hover, a tick: crisp, critically damped, 140ms at most, never a bounce. The more often you see it, the less it moves.",
    names: ["press", "hover", "tick", "check", "copy", "lift", "lift-out"],
  },
  {
    title: "2 · Weighted hardware",
    note: "Things with mass. The meter fills one cell after the next, the knob has weight and follows your hand, the hold is a clock, and Lockdown arrives as a curtain.",
    names: ["meter", "switch", "hold", "hold-release", "curtain"],
  },
  {
    title: "3 · Interruptible spatial transitions",
    note: "A panel arrives from where it lives, on transitions that retarget from wherever they are, so changing your mind halfway is smooth. A command bar is the exception: from a key it is instant.",
    names: ["popover-in", "popover-out", "popover-exit", "toast-in", "toast-out", "drawer", "drawer-out", "thumb", "receipt", "arrive", "tip", "tip-out", "bar", "swell", "ring", "reduced", "enter"],
  },
  {
    title: "4 · Quiet ambient presence",
    note: "The few things that are always on: a live ping, Liber breathing, a scene fading in. Slow and small, only a scale, a rotate, an opacity or the light on a line, and still under reduced motion.",
    names: ["fade", "breathe", "orbit", "orbit-think", "watch", "ping", "dots", "wave", "pulse", "matrix", "bloom", "shimmer-calm", "shimmer-steady"],
  },
] as const;

const DURATION_USE: Readonly<Record<string, string>> = {
  press: "A press squeezes to 0.97.",
  hover: "Hover wash and colour.",
  tick: "A counter digit changes.",
  check: "The check's tick materialises.",
  copy: "The copy icon swaps to a tick.",
  lift: "A card lifts on hover.",
  "lift-out": "It settles back.",
  meter: "One meter cell fades up, nine milliseconds after the last.",
  switch: "The breaker's knob travels.",
  hold: "The hold-to-unlock fill sweeps, like a clock.",
  "hold-release": "It snaps back when you let go.",
  curtain: "Lockdown's curtain.",
  "popover-in": "A popover opens.",
  "popover-out": "A popover closes, shorter than it opened.",
  "popover-exit": "A card leaves a list.",
  "toast-in": "A toast arrives.",
  "toast-out": "A toast leaves.",
  drawer: "The drawer slides 24px and fades.",
  "drawer-out": "It leaves faster.",
  thumb: "The segmented thumb.",
  receipt: "A proposal folds into a receipt.",
  arrive: "A new line arrives 6px below its place.",
  tip: "A tooltip arrives.",
  "tip-out": "A tooltip leaves.",
  bar: "A command bar opened by a click: as near instant as a pointer can tell.",
  swell: "Liber's avatar swells.",
  ring: "A progress ring fills.",
  reduced: "The fade used instead of motion.",
  enter: "The staged page entrance, the one slow thing.",
  fade: "A new scene fades in over the old.",
  breathe: "Liber listening takes a breath.",
  orbit: "Petals turning while it listens.",
  "orbit-think": "Petals turning while it thinks.",
  watch: "Liber watching with you: one turn in forty seconds.",
  ping: "The live dot's ping.",
  dots: "One loop of the loading dots.",
  wave: "One loop of the waveform.",
  pulse: "Done: a ring that fades out.",
  matrix: "The dot matrix advances one column.",
  bloom: "Liber thinking: each petal swells in turn.",
  "shimmer-calm": "The light crosses a line you are reading.",
  "shimmer-steady": "The light crosses a short wait.",
};

const CYCLE_MS = 3200;
const HOLD_MS = 700;

function Curve({ value }: { value: string }) {
  const points = bezier(value);
  if (!points) return <span className="size-16 shrink-0 rounded-md bg-sunken" aria-hidden="true" />;
  const [x1, y1, x2, y2] = points.map((n) => n * 100) as [number, number, number, number];
  return (
    <svg viewBox="-6 -6 112 112" className="size-16 shrink-0 text-ink" aria-hidden="true">
      <rect x="0" y="0" width="100" height="100" rx="6" fill="none" className="stroke-line-2" strokeWidth="1" />
      <path d={`M0 100 L${x1} ${100 - y1} M100 0 L${x2} ${100 - y2}`} fill="none" className="stroke-ink-4" strokeWidth="1" />
      <path d={`M0 100 C${x1} ${100 - y1} ${x2} ${100 - y2} 100 0`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Slides a dot along its track and back on a curve, forever. Holds still under reduced motion. */
function useSlide(easing: string, duration: number) {
  const reduced = useReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trackEl = track.current;
    const dotEl = dot.current;
    if (!trackEl || !dotEl || reduced) return;
    const ms = Math.max(duration, 16);
    let animation: Animation | undefined;
    const start = () => {
      animation?.cancel();
      const pad = parseFloat(getComputedStyle(trackEl).paddingLeft) || 4;
      const distance = Math.max(0, trackEl.clientWidth - dotEl.offsetWidth - pad * 2);
      animation = dotEl.animate(
        [
          { transform: "translateX(0)", easing, offset: 0 },
          { transform: `translateX(${distance}px)`, offset: 1 },
        ],
        { duration: ms, endDelay: HOLD_MS, iterations: Infinity, direction: "alternate" },
      );
    };
    start();
    const observer = new ResizeObserver(start);
    observer.observe(trackEl);
    return () => {
      observer.disconnect();
      animation?.cancel();
    };
  }, [reduced, easing, duration]);
  return { track, dot };
}

function Track({ label, easing, duration }: { label: string; easing: string; duration: number }) {
  const { track, dot } = useSlide(easing, duration);
  return (
    <div ref={track} className="relative flex overflow-hidden rounded-full bg-sunken p-1" role="img" aria-label={label}>
      <div ref={dot} className="size-5 shrink-0 rounded-full bg-ink" />
    </div>
  );
}

const OUT = easeTokens.find((token) => token.name === "detent")?.value ?? "ease-out";

export function MotionPage() {
  const reduced = useReducedMotion();
  return (
    <>
      <DocSection title="Principles" description="Four materials of motion. Transform and opacity, never everything at once. Exits are quicker than entrances, and every motion has a still fallback.">
        <ul className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
          <li className="flex flex-col gap-1">
            <h3 className="text-body font-bold text-ink">Press squeezes to 0.97</h3>
            <p className="text-body text-ink-3">Feedback lands on press, never on release.</p>
          </li>
          <li className="flex flex-col gap-1">
            <h3 className="text-body font-bold text-ink">A key arrives at once</h3>
            <p className="text-body text-ink-3">Anything opened from the keyboard, like Ctrl K, appears with no motion at all.</p>
          </li>
          <li className="flex flex-col gap-1">
            <h3 className="text-body font-bold text-ink">Navigation stays still</h3>
            <p className="text-body text-ink-3">Moving between pages and rooms is frequent, so it never animates.</p>
          </li>
          <li className="flex flex-col gap-1">
            <h3 className="text-body font-bold text-ink">Reduced motion</h3>
            <p className="text-body text-ink-3">
              Animation is removed and a short fade stays.{" "}
              <span role="status">{reduced ? "Reduced motion is on, so the demos below hold still." : "The demos below move."}</span>
            </p>
          </li>
        </ul>
      </DocSection>

      <DocSection title="Easing" description="Each dot travels out and back on its own curve. detent is the strong ease-out of anything the user caused.">
        <ul className="grid gap-4 md:grid-cols-2">
          {easeTokens.map(({ name, value }) => (
            <li key={name} className="flex flex-col gap-4 rounded-xl border border-line p-5">
              <div className="flex items-center gap-4">
                <Curve value={value} />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-label font-medium text-ink">ease-{name}</span>
                  <span className="text-caption text-ink-3 tabular-nums">{value.startsWith("linear") ? "linear(...)" : value}</span>
                  <span className="text-caption text-ink-3">{EASE_USE[name] ?? ""}</span>
                </div>
              </div>
              <Track label={`ease-${name} demo`} easing={value.startsWith("linear") ? "linear" : value} duration={CYCLE_MS / 2} />
            </li>
          ))}
        </ul>
      </DocSection>

      {MATERIALS.map((material) => (
        <DocSection key={material.title} title={material.title} description={material.note}>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {material.names.map((name) => {
              const value = durationTokens.find((token) => token.name === name)?.value ?? "0ms";
              return (
                <li key={name} className="grid items-center gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-12">
                  <span className="text-label font-medium text-ink md:col-span-3">duration-{name}</span>
                  <span className="text-label text-ink-2 tabular-nums md:col-span-2">{value}</span>
                  <span className="text-label text-ink-3 md:col-span-4">{DURATION_USE[name] ?? ""}</span>
                  <div className="md:col-span-3">
                    <Track label={`duration-${name} demo`} easing={OUT} duration={Math.min(durationMs(value), 3000)} />
                  </div>
                </li>
              );
            })}
          </ul>
        </DocSection>
      ))}
    </>
  );
}
