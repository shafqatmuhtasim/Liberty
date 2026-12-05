/**
 * Physics helpers for anything the pointer can grab. Springs and projection for gestures.
 * Animate with these only where CSS cannot (drag release, sheets); everything else is a
 * transform/opacity transition on the tokens in tokens.css.
 */

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** True when the user asked for less motion. Safe to call where there is no window. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia(REDUCED_MOTION_QUERY).matches;
}

export interface SpringOptions {
  from: number;
  to: number;
  /** Starting speed in units per second, such as the pointer velocity at release. */
  velocity?: number;
  /** Seconds the spring takes to settle. Smaller is snappier. */
  response?: number;
  /** 1 settles without overshoot, below 1 overshoots. */
  damping?: number;
  onUpdate: (value: number) => void;
  onDone?: () => void;
}

export interface SpringHandle {
  stop: () => void;
  /** The latest value, so a grab can hand it back to the pointer. */
  readonly value: number;
}

const SUBSTEPS = 4;
const MAX_FRAME_SECONDS = 0.032;
const REST_SPEED = 4;
const REST_DISTANCE = 0.4;

/** Critically damped by default, velocity-aware, and instant under reduced motion. */
export function spring(options: SpringOptions): SpringHandle {
  const { from, to, velocity = 0, response = 0.35, damping = 1, onUpdate, onDone } = options;
  if (prefersReducedMotion()) {
    onUpdate(to);
    onDone?.();
    return { stop: () => undefined, value: to };
  }

  const stiffness = (2 * Math.PI / response) ** 2;
  const friction = (4 * Math.PI * damping) / response;
  let x = from;
  let v = velocity;
  let last = performance.now();
  let frame = 0;

  const step = (now: number): void => {
    const h = Math.min((now - last) / 1000, MAX_FRAME_SECONDS) / SUBSTEPS;
    last = now;
    for (let i = 0; i < SUBSTEPS; i++) {
      v += (-stiffness * (x - to) - friction * v) * h;
      x += v * h;
    }
    if (Math.abs(v) < REST_SPEED && Math.abs(x - to) < REST_DISTANCE) {
      x = to;
      onUpdate(to);
      onDone?.();
      return;
    }
    onUpdate(x);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  return {
    stop: () => cancelAnimationFrame(frame),
    get value() {
      return x;
    },
  };
}

/**
 * Where a release at `velocity` (units per second) would come to rest under friction `rate`.
 * Decide a dismiss or snap from this, not from the release position alone.
 */
export function project(velocity: number, rate = 0.99): number {
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** Resistance past an edge: `over` is the distance beyond it, `dim` the size of the container. */
export function rubberband(over: number, dim: number, constant = 0.55): number {
  return (over * dim * constant) / (dim + constant * Math.abs(over));
}
