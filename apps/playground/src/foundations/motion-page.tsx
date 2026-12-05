import { useReducedMotion } from "@liberty/ds";
import { useEffect, useRef } from "react";
import { DocSection } from "../shell/doc-section";
import { bezier, durationMs, durationTokens, easeTokens } from "./tokens";

const EASE_USE: Readonly<Record<string, string>> = {
  out: "Entrances, press release, popovers.",
  "in-out": "Things that move on screen, like the segmented thumb.",
  drawer: "The Liber drawer and sheets.",
  standard: "Quiet state changes.",
  settle: "The check's tick: fast start, soft landing, no overshoot.",
};

const DURATION_USE: Readonly<Record<string, string>> = {
  press: "Press shrink to 0.96.",
  hover: "Hover wash and colour.",
  "popover-in": "A popover opens.",
  "popover-out": "A popover closes, shorter than it opened.",
  "toast-in": "A toast arrives.",
  "toast-out": "A toast leaves.",
  drawer: "The drawer slides 24px and fades.",
  thumb: "The segmented thumb.",
  reduced: "The fade used instead of motion.",
  enter: "The staged page entrance, the one slow thing.",
  check: "The check's tick.",
  tip: "A tooltip arrives.",
  "tip-out": "A tooltip leaves.",
  tick: "A counter digit changes.",
  ring: "A progress ring fills.",
  dots: "One loop of the loading dots.",
  lift: "The command bar, when a click opened it.",
  "lift-out": "The command bar leaves.",
  copy: "The copy icon swaps to a tick.",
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
    let animation: Animation | undefined;
    const start = () => {
      animation?.cancel();
      const distance = trackEl.clientWidth - dotEl.offsetWidth - dotEl.offsetLeft * 2;
      animation = dotEl.animate(
        [
          { transform: "translateX(0)", easing, offset: 0 },
          { transform: `translateX(${distance}px)`, offset: 1 },
        ],
        { duration, endDelay: HOLD_MS, iterations: Infinity, direction: "alternate" },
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
    <div ref={track} className="flex rounded-full bg-sunken p-1" role="img" aria-label={label}>
      <div ref={dot} className="size-5 rounded-full bg-ink" />
    </div>
  );
}

const OUT = easeTokens.find((token) => token.name === "out")?.value ?? "ease-out";

export function MotionPage() {
  const reduced = useReducedMotion();
  return (
    <>
      <DocSection title="Principles" description="Transform and opacity, never everything at once. Exits are quicker than entrances, and every motion has a still fallback.">
        <ul className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
          <li className="flex flex-col gap-1">
            <h3 className="text-body font-bold text-ink">Press shrinks to 0.96</h3>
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

      <DocSection title="Easing" description="Each dot travels out and back on its own curve.">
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

      <DocSection title="Durations" description="Under 300ms, except the staged page entrance. Each dot below moves for exactly its duration, on ease-out.">
        <ul className="divide-y divide-line rounded-xl border border-line">
          {durationTokens.map(({ name, value }) => (
            <li key={name} className="grid items-center gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-12">
              <span className="text-label font-medium text-ink md:col-span-3">duration-{name}</span>
              <span className="text-label text-ink-2 tabular-nums md:col-span-2">{value}</span>
              <span className="text-label text-ink-3 md:col-span-4">{DURATION_USE[name] ?? ""}</span>
              <div className="md:col-span-3">
                <Track label={`duration-${name} demo`} easing={OUT} duration={durationMs(value)} />
              </div>
            </li>
          ))}
        </ul>
      </DocSection>
    </>
  );
}
