import type { Item } from "@liberty/domain";
import { localDay } from "../shell/time";

export type Block = Item<"event">;

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;

/** Midnight at the start of the day that holds `ms`, on this device's clock. */
export function dayStartMs(ms: number = Date.now()): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Minutes since midnight for a time written as 14:00, 14.00, 1400, 9:30 or 9. Null when it isn't a time of day. */
export function parseClock(text: string): number | null {
  const clean = text.trim().replace(/\s+/g, "");
  const parts = /^(\d{1,2})(?:[:.h]?(\d{2}))?$/.exec(clean);
  if (!parts) return null;
  const h = Number(parts[1]);
  const m = parts[2] === undefined ? 0 : Number(parts[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** 90 reads as "1h 30m", 45 as "45m", 120 as "2h". */
export function minutesWords(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${String(m)}m`;
  return m === 0 ? `${String(h)}h` : `${String(h)}h ${String(m)}m`;
}

export const startOf = (block: Block): number => Date.parse(block.fields.start);
export const endOf = (block: Block): number => startOf(block) + block.fields.minutes * MINUTE;

/** Today's time blocks, earliest first. */
export function blocksOn(events: readonly Block[], ms: number = Date.now()): readonly Block[] {
  const day = localDay(ms);
  return events.filter((event) => localDay(startOf(event)) === day).toSorted((a, b) => startOf(a) - startOf(b));
}

export const overlaps = (from: number, to: number, block: Block): boolean => from < endOf(block) && startOf(block) < to;

/** The next quarter hour from `ms`. */
export const nextQuarter = (ms: number): number => Math.ceil(ms / QUARTER) * QUARTER;

/**
 * The first gap of `minutes` from the next quarter hour on, stepping past whatever is already there, before
 * midnight. Null when the day is full.
 */
export function nextFreeSlot(blocks: readonly Block[], minutes: number, now: number = Date.now()): number | null {
  const midnight = dayStartMs(now) + 24 * 60 * MINUTE;
  let start = nextQuarter(now);
  while (start + minutes * MINUTE <= midnight) {
    const end = start + minutes * MINUTE;
    const clash = blocks.find((block) => overlaps(start, end, block));
    if (!clash) return start;
    start = nextQuarter(endOf(clash));
  }
  return null;
}

export interface Placed {
  readonly block: Block;
  /** Which column inside its cluster of overlapping blocks. */
  readonly lane: number;
  /** How many columns that cluster needs. */
  readonly lanes: number;
}

/** Side by side where blocks overlap: each cluster of overlapping blocks shares its width in lanes. */
export function placeBlocks(blocks: readonly Block[]): readonly Placed[] {
  const placed: Placed[] = [];
  let cluster: { block: Block; lane: number }[] = [];
  let clusterEnd = -Infinity;
  let laneEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    for (const each of cluster) placed.push({ block: each.block, lane: each.lane, lanes });
    cluster = [];
    laneEnds = [];
  };
  for (const block of blocks) {
    const start = startOf(block);
    if (start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(endOf(block));
    } else laneEnds[lane] = endOf(block);
    cluster.push({ block, lane });
    clusterEnd = Math.max(clusterEnd, endOf(block));
  }
  flush();
  return placed;
}
