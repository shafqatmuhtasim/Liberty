import type { Item, IsoDate, SpaceId } from "@liberty/domain";
import type { DayTrackEvent, DayTrackTone } from "@liberty/ds";
import { orbOf } from "../space-look";
import { hhmm, localDay } from "../time";

const MINUTE_MS = 60_000;
const START_HOUR = 8;
const END_HOUR = 20;
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export interface DayTimelineInput {
  readonly on: IsoDate;
  readonly events: readonly Item<"event">[];
  readonly spaces?: readonly Item<"space">[];
  readonly nowMs?: number;
}

export interface DayTimelineModel {
  readonly dayLabel: string;
  readonly freeLabel: string;
  readonly freeMinutes: number;
  readonly occupiedMinutes: number;
  readonly events: readonly DayTrackEvent[];
  readonly laneCount: number;
  readonly nowPct: number | null;
}

interface ClippedEvent {
  readonly event: Item<"event">;
  readonly startMs: number;
  readonly clippedStart: number;
  readonly clippedEnd: number;
}

function parseLocalDayBounds(on: IsoDate): { readonly windowStart: number; readonly windowEnd: number; readonly dayLabel: string } | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(on);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const date = Number(parts[3]);
  const start = new Date(year, month - 1, date, START_HOUR, 0, 0, 0);
  const end = new Date(year, month - 1, date, END_HOUR, 0, 0, 0);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const dayLabel = WEEKDAYS_LONG[start.getDay()] ?? on;
  return { windowStart: start.getTime(), windowEnd: end.getTime(), dayLabel };
}

function formatFreeDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${String(m)}m free`;
  return m === 0 ? `${String(h)}h free` : `${String(h)}h ${String(m)}m free`;
}

const ORB_TONE: Readonly<Record<string, DayTrackTone>> = { zitemaker: "blue", startup: "terra", life: "pink", minecraft: "blue" };

function toneForHue(value: number): DayTrackTone {
  const hue = ((value % 360) + 360) % 360;
  if (hue >= 20 && hue < 100) return "terra";
  if (hue >= 260 && hue < 310) return "violet";
  return hue >= 310 || hue < 20 ? "pink" : "blue";
}

/** Maps the orb a Space already wears (built-in identity or accent hue) onto the four DayTrack tones. */
export function toneForSpace(space: Item<"space"> | undefined): DayTrackTone {
  if (!space) return "blue";
  const orb = orbOf(space);
  return typeof orb === "number" ? toneForHue(orb) : (ORB_TONE[orb] ?? "blue");
}

function clipEvents(events: readonly Item<"event">[], windowStart: number, windowEnd: number): readonly ClippedEvent[] {
  const out: ClippedEvent[] = [];
  for (const event of events) {
    if (event.lifecycle !== "live") continue;
    const minutes = event.fields.minutes;
    if (!Number.isFinite(minutes) || minutes <= 0) continue;
    const startMs = Date.parse(event.fields.start);
    if (!Number.isFinite(startMs)) continue;
    const endMs = startMs + minutes * MINUTE_MS;
    const clippedStart = Math.max(startMs, windowStart);
    const clippedEnd = Math.min(endMs, windowEnd);
    if (clippedEnd <= clippedStart) continue;
    out.push({ event, startMs, clippedStart, clippedEnd });
  }
  return out.toSorted((a, b) => a.clippedStart - b.clippedStart || a.clippedEnd - b.clippedEnd || (a.event.id < b.event.id ? -1 : 1));
}

function computeOccupiedMs(sorted: readonly ClippedEvent[]): number {
  let occupied = 0;
  let curStart = -Infinity;
  let curEnd = -Infinity;
  for (const seg of sorted) {
    if (seg.clippedStart >= curEnd) {
      if (curEnd > curStart) occupied += curEnd - curStart;
      curStart = seg.clippedStart;
      curEnd = seg.clippedEnd;
    } else {
      curEnd = Math.max(curEnd, seg.clippedEnd);
    }
  }
  if (curEnd > curStart) occupied += curEnd - curStart;
  return occupied;
}

function placeInLanes(
  sorted: readonly ClippedEvent[],
  windowStart: number,
  spanMs: number,
  spaceMap: ReadonlyMap<SpaceId, Item<"space">>,
): { readonly events: readonly DayTrackEvent[]; readonly laneCount: number } {
  const laneEnds: number[] = [];
  const placed: DayTrackEvent[] = [];

  for (const seg of sorted) {
    let lane = laneEnds.findIndex((end) => end <= seg.clippedStart);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(seg.clippedEnd);
    } else {
      laneEnds[lane] = seg.clippedEnd;
    }
    const startPct = ((seg.clippedStart - windowStart) / spanMs) * 100;
    const widthPct = ((seg.clippedEnd - seg.clippedStart) / spanMs) * 100;
    const space = seg.event.spaceId ? spaceMap.get(seg.event.spaceId) : undefined;
    placed.push({
      id: seg.event.id,
      title: seg.event.fields.title,
      timeLabel: hhmm(seg.clippedStart),
      startPct,
      widthPct,
      lane,
      tone: toneForSpace(space),
    });
  }

  return { events: placed, laneCount: Math.max(1, laneEnds.length) };
}

/**
 * Pure day timeline model over 08:00-20:00 local time: rejects non-positive durations, clips cross-midnight
 * spans, merges overlapping intervals for exact occupied union & free hours, and assigns collision-free lanes.
 */
export function buildDayTimelineModel({ on, events, spaces = [], nowMs }: DayTimelineInput): DayTimelineModel {
  const bounds = parseLocalDayBounds(on);
  if (!bounds) {
    return { dayLabel: on, freeLabel: "12h free", freeMinutes: 720, occupiedMinutes: 0, events: [], laneCount: 1, nowPct: null };
  }
  const { windowStart, windowEnd, dayLabel } = bounds;
  const spanMs = windowEnd - windowStart;
  const totalMinutes = Math.round(spanMs / MINUTE_MS);
  const sorted = clipEvents(events, windowStart, windowEnd);
  const occupiedMinutes = Math.round(computeOccupiedMs(sorted) / MINUTE_MS);
  const freeMinutes = Math.max(0, totalMinutes - occupiedMinutes);
  const spaceMap = new Map<SpaceId, Item<"space">>(spaces.map((space) => [space.id, space]));
  const { events: trackEvents, laneCount } = placeInLanes(sorted, windowStart, spanMs, spaceMap);

  const nowPct =
    nowMs !== undefined && localDay(nowMs) === on && nowMs >= windowStart && nowMs <= windowEnd
      ? ((nowMs - windowStart) / spanMs) * 100
      : null;

  return {
    dayLabel,
    freeLabel: formatFreeDuration(freeMinutes),
    freeMinutes,
    occupiedMinutes,
    events: trackEvents,
    laneCount,
    nowPct,
  };
}
