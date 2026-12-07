import type { Instant, IsoDate } from "@liberty/domain";
import { instantFromMs } from "@liberty/domain";
import { useEffect, useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day on this device, as written on items. */
export function localDay(ms: number = Date.now()): IsoDate {
  const d = new Date(ms);
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` as IsoDate;
}

export const nowInstant = (): Instant => instantFromMs(Date.now());

/** The days ending today, oldest first. */
export function lastDays(count: number, ms: number = Date.now()): readonly IsoDate[] {
  return Array.from({ length: count }, (_, index) => localDay(ms - (count - 1 - index) * 86_400_000));
}

/** Seconds as m:ss, or h:mm:ss once there is an hour in it. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = pad(s % 60);
  return h > 0 ? `${String(h)}:${pad(m)}:${rest}` : `${String(m)}:${rest}`;
}

export function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function greeting(ms: number): string {
  const hour = new Date(ms).getHours();
  if (hour < 5) return "Still up.";
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}

export function dateLine(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

/** The time now, ticking every `everyMs`. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = window.setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      window.clearInterval(handle);
    };
  }, [everyMs]);
  return now;
}
