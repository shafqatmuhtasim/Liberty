import { useSyncExternalStore } from "react";

/** Seconds as 09:41, or 1:02:03 from an hour up. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

let current = Date.now();
let timer = 0;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  if (listeners.size === 1) {
    current = Date.now();
    timer = window.setInterval(() => {
      current = Date.now();
      for (const listener of listeners) listener();
    }, 1000);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) window.clearInterval(timer);
  };
}

function snapshot(): number {
  return current;
}

/**
 * The time now, refreshed every second, for the counters that tick. There is one clock for the whole screen: every
 * counter changes in the same frame, so a second costs one layout and not one for each counter.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** A moment as 09:41 on the 24-hour clock. */
export function hhmm(ms: number): string {
  const date = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}
