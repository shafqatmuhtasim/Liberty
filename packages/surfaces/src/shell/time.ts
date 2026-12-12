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

const DAY_MS = 86_400_000;

/** The calendar day `by` days from `day` (negative goes back). It is counted on the calendar, so a 23 or 25 hour day changes nothing. */
export function shiftDay(day: IsoDate, by: number): IsoDate {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const moved = new Date(Date.UTC(year, month - 1, date + by));
  return `${String(moved.getUTCFullYear())}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}` as IsoDate;
}

/** Whole calendar days from `from` to `to`: positive when `to` is later. Never a fraction, whatever the clocks did in between. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const at = (day: IsoDate) => {
    const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((at(to) - at(from)) / DAY_MS);
}

/** The days ending today, oldest first, as calendar days on this device (daylight saving never repeats or skips one). */
export function lastDays(count: number, ms: number = Date.now()): readonly IsoDate[] {
  const today = localDay(ms);
  return Array.from({ length: count }, (_, index) => shiftDay(today, index + 1 - count));
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type DueTone = "today" | "overdue" | "later";

export interface DueLabel {
  readonly words: string;
  /** today is the warm one, overdue the alert one, later is quiet. */
  readonly tone: DueTone;
}

/**
 * A due day in words, counted in local calendar days from `now`: Today, Tomorrow, a short weekday for the rest of the
 * week (two to six days ahead), then "12 Jan" (with the year once it is another year). Past days read Yesterday, then
 * the date, and are overdue. Never the ISO date.
 */
export function dueLabel(due: IsoDate, now: number = Date.now()): DueLabel {
  const today = localDay(now);
  const ahead = daysBetween(today, due);
  if (ahead === 0) return { words: "Today", tone: "today" };
  if (ahead === 1) return { words: "Tomorrow", tone: "later" };
  if (ahead === -1) return { words: "Yesterday", tone: "overdue" };
  const [year = 0, month = 1, date = 1] = due.split("-").map(Number);
  if (ahead > 1 && ahead <= 6) return { words: WEEKDAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()] ?? due, tone: "later" };
  const sameYear = year === Number(today.slice(0, 4));
  return { words: `${String(date)} ${MONTHS[month - 1] ?? ""}${sameYear ? "" : ` ${String(year)}`}`, tone: ahead < 0 ? "overdue" : "later" };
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
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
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
