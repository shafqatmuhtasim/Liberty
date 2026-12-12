import type { IsoDate, Item, MetricName, MetricSeries } from "@liberty/domain";
import type { StatBarItem, StatBarsDetailTone } from "@liberty/ds";
import { lastDays, localDay, shiftDay } from "../time";

export interface HabitStatModel {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly detailTone: StatBarsDetailTone;
  readonly bars: readonly StatBarItem[];
  readonly summary: string;
  readonly doneToday: boolean;
  readonly verb: string;
  readonly streak: number;
  readonly hits: number;
}

export interface MetricStatModel {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly detailTone: StatBarsDetailTone;
  readonly bars: readonly StatBarItem[];
  readonly summary: string;
  readonly hasData: boolean;
}

type HabitResult = Item<"habit_log">["fields"]["result"];

function dayToUtcMiddayMs(day: IsoDate): number {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date, 12, 0, 0);
}

function indexLogsByDay(habitId: string, logs: readonly Item<"habit_log">[]): ReadonlyMap<IsoDate, HabitResult> {
  const byDay = new Map<IsoDate, HabitResult>();
  for (const log of logs) {
    if (log.lifecycle !== "live" || log.fields.habit !== habitId) continue;
    // Logs are append-only, so a day can hold several. A logged "done" stands.
    if (byDay.get(log.fields.on) !== "done") byDay.set(log.fields.on, log.fields.result);
  }
  return byDay;
}

function computeHabitStreak(byDay: ReadonlyMap<IsoDate, HabitResult>, today: IsoDate): number {
  const todayResult = byDay.get(today);
  if (todayResult !== undefined && todayResult !== "done") return 0;
  // An unlogged today is still open, so it neither extends nor breaks the run.
  let cursor: IsoDate = todayResult === "done" ? today : shiftDay(today, -1);
  let streak = 0;
  while (byDay.get(cursor) === "done") {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

function barForHabitDay(day: IsoDate, result: HabitResult | undefined): StatBarItem {
  if (result === "done") return { key: day, label: `${day}: done`, value: 100, active: true };
  if (result === "slipped") return { key: day, label: `${day}: slipped`, value: 0, active: false };
  if (result === "skipped") return { key: day, label: `${day}: skipped`, value: 35, active: false };
  return { key: day, label: `${day}: no log`, value: null };
}

/**
 * Pure habit rhythm model: distinguishes completed (`done`), `slipped`, `skipped`, and missing (`null`)
 * days without fabricating unobserved logs, and chooses streak vs window ratio for the headline figure.
 */
export function buildHabitStatModel(
  habit: Item<"habit">,
  logs: readonly Item<"habit_log">[],
  options: { readonly today?: IsoDate; readonly windowDays?: number } = {},
): HabitStatModel {
  const today = options.today ?? localDay();
  const count = Math.max(7, Math.min(14, Math.round(options.windowDays ?? 11)));
  const days = lastDays(count, dayToUtcMiddayMs(today));
  const byDay = indexLogsByDay(habit.id, logs);

  const bars = days.map((day) => barForHabitDay(day, byDay.get(day)));
  const hits = days.filter((day) => byDay.get(day) === "done").length;
  const slipped = days.filter((day) => byDay.get(day) === "slipped").length;
  const skipped = days.filter((day) => byDay.get(day) === "skipped").length;
  const missing = count - hits - slipped - skipped;

  const streak = computeHabitStreak(byDay, today);
  const useStreak = streak >= 3;
  const value = useStreak ? `${String(streak)} ${streak === 1 ? "day" : "days"}` : `${String(hits)} of ${String(count)}`;
  const detail = useStreak ? "in a row" : "days";
  const doneToday = byDay.get(today) === "done";
  const verb = habit.fields.direction === "build" ? "Done today" : "Held today";

  return {
    label: habit.fields.title,
    value,
    detail,
    detailTone: "neutral",
    bars,
    summary: `${habit.fields.title}: ${value} ${detail} (${String(hits)} done, ${String(slipped)} slipped, ${String(skipped)} skipped, ${String(missing)} missing)`,
    doneToday,
    verb,
    streak,
    hits,
  };
}

interface MetricFormat {
  readonly label: string;
  readonly lowerIsBetter: boolean;
  readonly formatValue: (value: number) => string;
  readonly formatDelta: (delta: number) => string;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatMinutesValue(minutes: number): string {
  const rounded = Math.round(minutes);
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const sign = rounded < 0 ? "-" : "";
  if (h === 0) return `${sign}${String(m)}m`;
  return m === 0 ? `${sign}${String(h)}h` : `${sign}${String(h)}h ${String(m)}m`;
}

function formatSignedMinutes(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return "0m";
  return `${rounded > 0 ? "+" : "-"}${formatMinutesValue(Math.abs(rounded))}`;
}

function formatSignedNumber(delta: number, unit: string): string {
  const rounded = round1(delta);
  if (rounded === 0) return `0${unit}`;
  const sign = rounded > 0 ? "+" : "-";
  return `${sign}${String(Math.abs(rounded))}${unit}`;
}

const METRIC_META: Readonly<Record<MetricName, MetricFormat>> = {
  sleep_hours: {
    label: "Sleep",
    lowerIsBetter: false,
    formatValue: (v) => `${String(round1(v))}h`,
    formatDelta: (d) => formatSignedNumber(d, "h"),
  },
  mood: {
    label: "Mood",
    lowerIsBetter: false,
    formatValue: (v) => `${String(round1(v))}/5`,
    formatDelta: (d) => formatSignedNumber(d, ""),
  },
  coding_minutes: {
    label: "Coding time",
    lowerIsBetter: false,
    formatValue: formatMinutesValue,
    formatDelta: formatSignedMinutes,
  },
  distraction_minutes: {
    label: "Distraction time",
    lowerIsBetter: true,
    formatValue: formatMinutesValue,
    formatDelta: formatSignedMinutes,
  },
  habit_hit_rate: {
    label: "Habit hit rate",
    lowerIsBetter: false,
    // The server reports the rate as a 0 to 1 fraction.
    formatValue: (v) => `${String(Math.round(v * 100))}%`,
    formatDelta: (d) => formatSignedNumber(Math.round(d * 100), "%"),
  },
  tasks_done: {
    label: "Tasks done",
    lowerIsBetter: false,
    formatValue: (v) => String(Math.round(v)),
    formatDelta: (d) => formatSignedNumber(Math.round(d), ""),
  },
};

function barForMetricPoint(
  point: { readonly day: IsoDate; readonly value: number | null },
  maxObserved: number,
  meta: MetricFormat,
): StatBarItem {
  if (point.value === null || !Number.isFinite(point.value)) {
    return { key: point.day, label: `${point.day}: no data`, value: null };
  }
  if (point.value <= 0) {
    return { key: point.day, label: `${point.day}: ${meta.formatValue(point.value)}`, value: 0, active: false };
  }
  const scaled = maxObserved > 0 ? Math.max(20, Math.round((point.value / maxObserved) * 100)) : 20;
  return { key: point.day, label: `${point.day}: ${meta.formatValue(point.value)}`, value: scaled, active: true };
}

/** How many days of bars fit a narrow card. The headline and delta still read the whole series. */
const MAX_BARS = 14;

function deltaTone(delta: number, lowerIsBetter: boolean, words: string): StatBarsDetailTone {
  if (delta === 0 || /^0\D*$/.test(words)) return "neutral";
  const improved = lowerIsBetter ? delta < 0 : delta > 0;
  return improved ? "positive" : "danger";
}

/**
 * Pure metric stat model: separates unobserved (`null`) days from observed `0`s, formats headline
 * readings by metric unit, and assigns semantic delta tone (`positive`/`danger`/`neutral`).
 */
export function buildMetricStatModel(metric: MetricName, series: MetricSeries | null): MetricStatModel {
  const meta = METRIC_META[metric];
  if (!series) {
    return {
      label: meta.label,
      value: "—",
      detail: "Loading",
      detailTone: "neutral",
      bars: [],
      summary: `${meta.label}: loading`,
      hasData: false,
    };
  }

  const observed = series.points.filter((point): point is { readonly day: IsoDate; readonly value: number } => point.value !== null && Number.isFinite(point.value));
  if (observed.length === 0) {
    const bars = series.points.slice(-MAX_BARS).map((point) => ({ key: point.day, label: `${point.day}: no data`, value: null }));
    const detail = series.missingDays > 0 ? `${String(series.missingDays)} missing` : "No readings";
    return {
      label: meta.label,
      value: "No data",
      detail,
      detailTone: "neutral",
      bars,
      summary: `${meta.label}: no observed readings (${detail})`,
      hasData: false,
    };
  }

  const maxObserved = Math.max(0, ...observed.map((point) => point.value));
  const bars = series.points.slice(-MAX_BARS).map((point) => barForMetricPoint(point, maxObserved, meta));
  const latest = observed[observed.length - 1]!.value;
  const previous = observed.length >= 2 ? observed[observed.length - 2]!.value : null;
  const value = meta.formatValue(latest);

  if (previous === null) {
    const detail = series.missingDays > 0 ? `${String(series.missingDays)} missing` : undefined;
    return {
      label: meta.label,
      value,
      ...(detail ? { detail } : {}),
      detailTone: "neutral",
      bars,
      summary: `${meta.label}: ${value}`,
      hasData: true,
    };
  }

  const delta = latest - previous;
  const detail = meta.formatDelta(delta);
  const tone = deltaTone(delta, meta.lowerIsBetter, detail);
  return {
    label: meta.label,
    value,
    detail,
    detailTone: tone,
    bars,
    summary: `${meta.label}: ${value} (${detail} vs previous reading)`,
    hasData: true,
  };
}
