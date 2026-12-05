import type { PointerEvent as ReactPointerEvent } from "react";

export interface TrackEnd {
  /** Whether the pointer ever passed the start threshold. False means it was a tap. */
  moved: boolean;
  dx: number;
  dy: number;
  /** Release velocity in px per second, zero if the pointer had stopped before release. */
  vx: number;
  vy: number;
  event: PointerEvent;
  target: EventTarget | null;
}

export interface TrackOptions {
  /** Pixels the pointer must travel before it counts as a drag. */
  threshold?: number;
  onStart?: (event: PointerEvent) => void;
  onMove: (dx: number, dy: number, event: PointerEvent) => void;
  onEnd: (end: TrackEnd) => void;
}

const HISTORY = 5;
const STALE_MS = 80;

type Sample = readonly [x: number, y: number, time: number];

/**
 * Follows a pointer 1:1 from a pointerdown and keeps a short history, so the release velocity
 * can be handed to `spring()`. Listens on window, so the drag survives leaving the element.
 */
export function trackPointer(
  event: PointerEvent | ReactPointerEvent,
  { threshold = 6, onStart, onMove, onEnd }: TrackOptions,
): void {
  const target = event.currentTarget ?? event.target;
  const x0 = event.clientX;
  const y0 = event.clientY;
  const history: Sample[] = [[x0, y0, event.timeStamp]];
  let started = false;

  const move = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (!started) {
      if (Math.hypot(dx, dy) < threshold) return;
      started = true;
      onStart?.(e);
    }
    history.push([e.clientX, e.clientY, e.timeStamp]);
    if (history.length > HISTORY) history.shift();
    onMove(dx, dy, e);
  };

  const up = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    const first = history[0];
    const lastSample = history[history.length - 1];
    if (!first || !lastSample) return;
    const seconds = Math.max(lastSample[2] - first[2], 1) / 1000;
    const stale = e.timeStamp - lastSample[2] > STALE_MS;
    onEnd({
      moved: started,
      dx: e.clientX - x0,
      dy: e.clientY - y0,
      vx: stale ? 0 : (lastSample[0] - first[0]) / seconds,
      vy: stale ? 0 : (lastSample[1] - first[1]) / seconds,
      event: e,
      target,
    });
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
