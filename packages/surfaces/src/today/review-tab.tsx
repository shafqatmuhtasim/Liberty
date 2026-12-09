import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, ChipButton, Field, Meter, Segmented, Textarea, Tile, cn } from "@liberty/ds";
import type { IsoDate, MetricName, MetricSeries } from "@liberty/domain";
import { create, edit, instantFromMs } from "@liberty/domain";
import { ArrowsClockwiseIcon, BatteryMediumIcon, BedIcon, CheckCircleIcon, MoonStarsIcon, SmileyIcon, SparkleIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Tally } from "../shell/parts";
import { hhmm, localDay } from "../shell/time";
import { MetricGrid, MetricTile, WorkbenchSection } from "../shell/workbench";
import type { MetricTone } from "../shell/workbench";
import { dayStartMs, minutesWords, parseClock } from "./day";
import { ENERGY } from "./header";
import type { Energy } from "./header";

const WEEK = 7;
const SERIES: readonly MetricName[] = ["tasks_done", "habit_hit_rate", "sleep_hours", "mood"];
const SLEEP_TARGET_H = 8;
const EVENING_WRAP = "Run my evening review: summarize what I finished today, my check-in energy, and suggest my #1 move for tomorrow.";

type Series = Partial<Record<MetricName, MetricSeries>>;

/** The four week-long series from the server's SQL, asked again whenever `nonce` moves. A series that fails stays empty. */
function useWeekSeries(nonce: number): { readonly series: Series; readonly loading: boolean; readonly failed: boolean } {
  const store = useLiberty();
  const [state, setState] = useState<{ series: Series; loading: boolean; failed: boolean }>({ series: {}, loading: true, failed: false });
  useEffect(() => {
    let live = true;
    void Promise.allSettled(SERIES.map((name) => store.metric(name, WEEK))).then((results) => {
      if (!live) return;
      const series: Series = {};
      results.forEach((result, index) => {
        const name = SERIES[index];
        if (name && result.status === "fulfilled") series[name] = result.value;
      });
      setState({ series, loading: false, failed: results.every((result) => result.status === "rejected") });
    });
    return () => {
      live = false;
    };
  }, [store, nonce]);
  return state;
}

const values = (series: MetricSeries | undefined): readonly number[] =>
  (series?.points ?? []).map((point) => point.value).filter((value): value is number => value !== null);
const average = (series: MetricSeries | undefined): number | null => {
  const known = values(series);
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0) / known.length;
};
const total = (series: MetricSeries | undefined): number => values(series).reduce((sum, value) => sum + value, 0);
const latest = (series: MetricSeries | undefined): number | null => series?.points.at(-1)?.value ?? null;

const weekday = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
const weekdayLong = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

const MOOD_WORDS = ["Rough", "Low", "Okay", "Good", "Great"] as const;
const moodWord = (mood: number) => MOOD_WORDS[Math.min(5, Math.max(1, Math.round(mood))) - 1] ?? "";

/** The four readings across the top: energy and mood from today's check-in, then three week-long figures from the server. */
function Readings({ series, loading }: { series: Series; loading: boolean }) {
  const today = localDay();
  const checkIn = useItems("check_in").find((item) => item.fields.on === today);
  const energy = ENERGY.find((option) => option.value === checkIn?.fields.energy);
  const doneToday = latest(series.tasks_done);
  const hit = average(series.habit_hit_rate);
  const sleep = average(series.sleep_hours);
  const nights = values(series.sleep_hours).length;
  const pending = loading ? "…" : "—";
  const sleepTone: MetricTone = sleep === null ? "plain" : sleep >= 7 ? "positive" : sleep < 6 ? "attention" : "plain";
  return (
    <MetricGrid>
      <MetricTile
        label="Today’s energy"
        icon={<BatteryMediumIcon size={14} />}
        value={energy ? energy.label : "Not set"}
        caption={checkIn?.fields.mood ? `Mood ${String(checkIn.fields.mood)} of 5 · ${moodWord(checkIn.fields.mood)}` : checkIn ? "No mood logged" : "Check in below"}
        tone={energy ? "accent" : "plain"}
      />
      <MetricTile
        label="Tasks completed today"
        icon={<CheckCircleIcon size={14} />}
        value={doneToday === null ? (series.tasks_done ? "0" : pending) : String(Math.round(doneToday))}
        caption={series.tasks_done ? `${String(Math.round(total(series.tasks_done)))} this week` : "From the command log"}
        tone={doneToday ? "positive" : "plain"}
      />
      <MetricTile
        label="Habit hit rate"
        icon={<ArrowsClockwiseIcon size={14} />}
        value={hit === null ? pending : String(Math.round(hit * 100))}
        {...(hit === null ? {} : { unit: "%" })}
        caption={hit === null ? "No habit answers this week" : "Done of every answer, last 7 days"}
      />
      <MetricTile
        label="Avg sleep"
        icon={<MoonStarsIcon size={14} />}
        value={sleep === null ? pending : sleep.toFixed(1)}
        {...(sleep === null ? {} : { unit: "h" })}
        caption={`${String(nights)} of ${String(WEEK)} nights logged`}
        tone={sleepTone}
      />
    </MetricGrid>
  );
}

interface Draft {
  readonly energy: Energy | null;
  readonly mood: number | null;
  readonly note: string;
}

const MOOD_OPTIONS = [
  { value: "skip", label: "Skip", ariaLabel: "No mood" },
  ...MOOD_WORDS.map((word, index) => ({ value: String(index + 1), label: String(index + 1), ariaLabel: `${String(index + 1)}, ${word}` })),
];

/** Today's check-in: energy, mood and a line of reflection, written to the real check-in Liber's Life Pulse reads. */
function CheckIn({ onSaved }: { onSaved: () => void }) {
  const commit = useCommit();
  const today = localDay();
  const checkIn = useItems("check_in").find((item) => item.fields.on === today);
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown: Draft = draft ?? { energy: checkIn?.fields.energy ?? null, mood: checkIn?.fields.mood ?? null, note: checkIn?.body ?? "" };
  const head = useId();
  const change = (patch: Partial<Draft>) => {
    setDraft({ ...shown, ...patch });
  };
  const dirty = draft !== null;

  const save = () => {
    const { energy, mood, note } = shown;
    if (!energy) return;
    const op = checkIn ? edit(checkIn, { energy, mood }, note.trim()) : create("check_in", null, { on: today, energy, mood }, note.trim());
    void commit(checkIn ? "Check-in updated" : "Checked in for today", op).then(() => {
      onSaved();
    });
    setDraft(null);
  };

  return (
    <Card padding="none">
      <form
        aria-label="Daily check-in"
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="flex flex-col gap-3 px-5 pt-4.5 pb-5 max-sheet:px-3.5">
          <h3 id={head} className="text-label font-medium text-ink">
            Energy right now
          </h3>
          <div role="radiogroup" aria-labelledby={head} className="grid grid-cols-3 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
            {[...ENERGY].reverse().map((option) => {
              const chosen = shown.energy === option.value;
              return (
                <Tile
                  key={option.value}
                  role="radio"
                  selected={chosen}
                  aria-checked={chosen}
                  onClick={() => {
                    change({ energy: option.value });
                  }}
                  className="h-full"
                >
                  <span className="flex h-full flex-col gap-2.5">
                    <span className={cn("inline-grid size-8 place-items-center rounded-full shadow-hairline", chosen ? "bg-accent-soft text-accent-text" : "bg-sunken text-ink-3")}>
                      {option.icon}
                    </span>
                    <span className="text-body-sm font-medium text-ink">{option.label}</span>
                  </span>
                </Tile>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-line px-5 py-4 max-sheet:px-3.5">
          <span className="inline-flex items-center gap-1.5 text-label font-medium text-ink">
            <SmileyIcon size={15} aria-hidden="true" className="text-ink-3" />
            Mood
          </span>
          <Segmented
            label="Mood, 1 to 5"
            value={shown.mood === null ? "skip" : String(shown.mood)}
            options={MOOD_OPTIONS}
            onValueChange={(value) => {
              change({ mood: value === "skip" ? null : Number(value) });
            }}
          />
          <span className="text-label text-ink-3">{shown.mood === null ? "Optional" : moodWord(shown.mood)}</span>
        </div>

        <div className="border-t border-line px-5 py-4 max-sheet:px-3.5">
          <Textarea
            label="Reflection"
            hint="Optional. One honest line is plenty; Liber reads it in your Life Pulse."
            placeholder="What made today easier or harder?"
            rows={2}
            autoGrow
            maxLength={600}
            value={shown.note}
            onChange={(event) => {
              change({ note: event.target.value });
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-wash px-5 py-3.5 max-sheet:px-3.5">
          <p className="min-w-0 flex-1 text-label text-ink-3">
            {checkIn ? (dirty ? "Unsaved changes to today’s check-in." : "Checked in today. Change anything and save again.") : "Not checked in yet today."}
          </p>
          {dirty ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(null);
              }}
            >
              Reset
            </Button>
          ) : null}
          <Button type="submit" variant="primary" size="sm" disabled={!shown.energy || (checkIn !== undefined && !dirty)}>
            {checkIn ? "Update check-in" : "Save check-in"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

const HOURS = [6, 7, 7.5, 8, 9] as const;

const fromClock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Last night's sleep, as bedtime and wake time: written as an approximate sleep observation the server sums nightly. */
function SleepLogger({ onSaved }: { onSaved: () => void }) {
  const commit = useCommit();
  const id = useId();
  const [bed, setBed] = useState("23:30");
  const [wake, setWake] = useState("07:00");
  const nights = useItems("observation")
    .filter((item) => item.fields.category === "sleep" && item.fields.from !== null && item.fields.to !== null)
    .toSorted((a, b) => Date.parse(b.fields.to ?? "") - Date.parse(a.fields.to ?? ""))
    .slice(0, 3);

  const bedMinute = parseClock(bed);
  const wakeMinute = parseClock(wake);
  const wakeMs = wakeMinute === null ? null : dayStartMs() + wakeMinute * 60_000;
  const bedToday = bedMinute === null ? null : dayStartMs() + bedMinute * 60_000;
  const bedMs = bedToday === null || wakeMs === null ? null : bedToday >= wakeMs ? bedToday - 86_400_000 : bedToday;
  const slept = bedMs === null || wakeMs === null ? null : (wakeMs - bedMs) / 60_000;
  const ready = slept !== null && slept > 0 && slept <= 16 * 60;

  const log = () => {
    if (!ready || bedMs === null || wakeMs === null) return;
    void commit(
      `Logged ${minutesWords(slept)} of sleep`,
      create("observation", null, { category: "sleep", from: instantFromMs(bedMs), to: instantFromMs(wakeMs), precision: "approximate" }),
    ).then(() => {
      onSaved();
    });
  };

  return (
    <Card padding="none">
      <form
        aria-label="Log sleep"
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          log();
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3 px-5 pt-4.5 max-sheet:px-3.5 @max-room-narrow/horizon:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-bed`} className="text-caption font-medium text-ink-3">
              Bedtime
            </label>
            <Field
              id={`${id}-bed`}
              label="Bedtime"
              placeholder="23:30"
              inputMode="numeric"
              autoComplete="off"
              value={bed}
              onChange={(event) => {
                setBed(event.target.value.slice(0, 5));
              }}
              className="w-full"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-wake`} className="text-caption font-medium text-ink-3">
              Woke
            </label>
            <Field
              id={`${id}-wake`}
              label="Wake time"
              placeholder="07:00"
              inputMode="numeric"
              autoComplete="off"
              value={wake}
              onChange={(event) => {
                setWake(event.target.value.slice(0, 5));
              }}
              className="w-full"
            />
          </div>
          <p className="pb-2 text-end @max-room-narrow/horizon:col-span-2 @max-room-narrow/horizon:text-start">
            <span className="block text-title-sm font-medium tracking-tight text-ink tabular-nums">{ready ? minutesWords(slept) : "—"}</span>
            <span className="block text-caption text-ink-3">{ready ? "in bed" : "Write times as 23:30"}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 px-5 pt-3 max-sheet:px-3.5">
          <span className="me-1 text-caption text-ink-3">Or slept</span>
          {HOURS.map((hours) => (
            <ChipButton
              key={hours}
              onClick={() => {
                if (wakeMinute === null) return;
                setBed(fromClock((((wakeMinute - hours * 60) % 1440) + 1440) % 1440));
              }}
            >
              <span className="tabular-nums">{hours}h</span>
            </ChipButton>
          ))}
        </div>
        <div className="px-5 pt-4 pb-5 max-sheet:px-3.5">
          <Meter
            label="Time in bed against eight hours"
            value={ready ? Math.min(100, (slept / (SLEEP_TARGET_H * 60)) * 100) : 0}
            segments={24}
            size="sm"
            valueText={ready ? `${minutesWords(slept)} of ${String(SLEEP_TARGET_H)} hours` : "Not set"}
            labels={{ start: ready && bedMs !== null ? hhmm(bedMs) : "Bed", end: `${String(SLEEP_TARGET_H)}h` }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-wash px-5 py-3.5 max-sheet:px-3.5">
          <p className="min-w-0 flex-1 text-label text-ink-3 tabular-nums">
            {nights.length > 0
              ? `Last logged: ${nights
                  .map((night) => {
                    const to = Date.parse(night.fields.to ?? "");
                    const from = Date.parse(night.fields.from ?? "");
                    return `${new Date(to).toLocaleDateString(undefined, { weekday: "short" })} ${minutesWords((to - from) / 60_000)}`;
                  })
                  .join(" · ")}`
              : "Approximate is fine. Liber reads it next to how the day went."}
          </p>
          <Button type="submit" variant="secondary" size="sm" icon={<BedIcon />} disabled={!ready}>
            Log sleep
          </Button>
        </div>
      </form>
    </Card>
  );
}

interface TrendSpec {
  readonly name: MetricName;
  readonly title: string;
  readonly icon: ReactNode;
  /** The figure for the week, and its unit. */
  readonly readout: (series: MetricSeries) => { readonly value: string; readonly unit: string } | null;
  /** Where the week sits against its mark, 0 to 100, and that in words. */
  readonly gauge: (series: MetricSeries) => { readonly share: number; readonly words: string } | null;
  /** The ceiling a day's bar is drawn against. */
  readonly ceiling: (series: MetricSeries) => number;
  readonly day: (value: number) => string;
}

const TRENDS: readonly TrendSpec[] = [
  {
    name: "tasks_done",
    title: "Tasks done",
    icon: <CheckCircleIcon size={14} />,
    readout: (series) => ({ value: String(Math.round(total(series))), unit: "this week" }),
    gauge: (series) => {
      const active = values(series).filter((value) => value > 0).length;
      return { share: (active / WEEK) * 100, words: `${String(active)} of ${String(WEEK)} days with a finish` };
    },
    ceiling: (series) => Math.max(3, ...values(series)),
    day: (value) => `${String(Math.round(value))} done`,
  },
  {
    name: "habit_hit_rate",
    title: "Habit hit rate",
    icon: <ArrowsClockwiseIcon size={14} />,
    readout: (series) => {
      const hit = average(series);
      return hit === null ? null : { value: String(Math.round(hit * 100)), unit: "%" };
    },
    gauge: (series) => {
      const hit = average(series);
      return hit === null ? null : { share: hit * 100, words: `${String(Math.round(hit * 100))}% of answers were done` };
    },
    ceiling: () => 1,
    day: (value) => `${String(Math.round(value * 100))}%`,
  },
  {
    name: "sleep_hours",
    title: "Sleep",
    icon: <MoonStarsIcon size={14} />,
    readout: (series) => {
      const avg = average(series);
      return avg === null ? null : { value: avg.toFixed(1), unit: "h avg" };
    },
    gauge: (series) => {
      const avg = average(series);
      return avg === null ? null : { share: Math.min(100, (avg / SLEEP_TARGET_H) * 100), words: `${avg.toFixed(1)} of ${String(SLEEP_TARGET_H)} hours a night` };
    },
    ceiling: (series) => Math.max(9, ...values(series)),
    day: (value) => `${value.toFixed(1)}h`,
  },
  {
    name: "mood",
    title: "Mood",
    icon: <SmileyIcon size={14} />,
    readout: (series) => {
      const avg = average(series);
      return avg === null ? null : { value: avg.toFixed(1), unit: "of 5" };
    },
    gauge: (series) => {
      const avg = average(series);
      return avg === null ? null : { share: (avg / 5) * 100, words: `${avg.toFixed(1)} of 5, ${moodWord(avg)}` };
    },
    ceiling: () => 5,
    day: (value) => `${value.toFixed(1)} of 5`,
  },
];

/** One week of one measure: the figure, a bar a day (today in terracotta, a gap where nothing was logged) and a gauge. */
function Trend({ spec, series, loading }: { spec: TrendSpec; series: MetricSeries | undefined; loading: boolean }) {
  const readout = series ? spec.readout(series) : null;
  const gauge = series ? spec.gauge(series) : null;
  const ceiling = series ? spec.ceiling(series) : 1;
  const points = series?.points ?? [];
  const lastIndex = points.length - 1;
  return (
    <Card padding="none">
      <div className="flex flex-col gap-3.5 px-4.5 pt-4 pb-4.5">
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-1.5 text-caption font-medium text-ink-3">
            <span aria-hidden="true" className="inline-grid">
              {spec.icon}
            </span>
            {spec.title}
          </p>
          <p className="flex items-baseline gap-1">
            <span className="text-title-sm font-medium tracking-tight text-ink tabular-nums">{readout ? readout.value : loading ? "…" : "—"}</span>
            {readout ? <span className="text-caption text-ink-3">{readout.unit}</span> : null}
          </p>
        </div>
        {points.length > 0 ? (
          <ol aria-label={`${spec.title}, last ${String(WEEK)} days`} className="grid h-16 grid-cols-7 items-end gap-1.5">
            {points.map((point, index) => (
              <li key={point.day} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className="relative flex w-full flex-1 items-end">
                  {point.value === null ? (
                    <span aria-hidden="true" className="h-0.5 w-full rounded-full bg-track" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn("w-full rounded-xs", index === lastIndex ? "bg-accent" : "bg-ink-4")}
                      style={{ height: `${String(Math.max(6, Math.min(100, (point.value / Math.max(ceiling, 0.0001)) * 100)))}%` }}
                    />
                  )}
                </span>
                <span aria-hidden="true" className={cn("text-micro", index === lastIndex ? "font-medium text-ink" : "text-ink-3")}>
                  {weekday(point.day)}
                </span>
                <span className="sr-only">
                  {weekdayLong(point.day)}: {point.value === null ? "nothing logged" : spec.day(point.value)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="grid h-16 place-items-center rounded-sm bg-sunken text-caption text-ink-3 shadow-hairline">{loading ? "Reading the week…" : "The server didn’t answer"}</p>
        )}
        <div className="flex flex-col gap-1.5">
          <Meter label={`${spec.title}, this week`} value={gauge?.share ?? 0} segments={21} size="sm" valueText={gauge?.words ?? "Nothing logged"} />
          <p className="truncate text-caption text-ink-3 tabular-nums">{gauge?.words ?? "Nothing logged this week yet"}</p>
        </div>
      </div>
    </Card>
  );
}

/** The end of the day: check in and log sleep on the left; the week's four measures and the evening wrap on the right. */
export function ReviewTab() {
  const { ask } = useShell();
  const [nonce, setNonce] = useState(0);
  const { series, loading, failed } = useWeekSeries(nonce);
  const refresh = () => {
    setNonce((n) => n + 1);
  };
  return (
    <div className="flex flex-col gap-9">
      <Readings series={series} loading={loading} />
      <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-9">
          <WorkbenchSection title="Daily check-in" description="Feeds Liber’s Life Pulse the moment you save it.">
            <CheckIn onSaved={refresh} />
          </WorkbenchSection>
          <WorkbenchSection title="Last night’s sleep" description="Logged as an approximate observation, never as a judgement.">
            <SleepLogger onSaved={refresh} />
          </WorkbenchSection>
        </div>
        <div className="flex min-w-0 flex-col gap-9">
          <WorkbenchSection
            title="The last 7 days"
            description="Straight from the server’s ledger. Gaps are days nothing was logged."
            actions={failed ? <Tally>Offline</Tally> : null}
          >
            <div className="grid grid-cols-2 gap-3 @max-room-narrow/horizon:grid-cols-1">
              {TRENDS.map((spec) => (
                <Trend key={spec.name} spec={spec} series={series[spec.name]} loading={loading} />
              ))}
            </div>
          </WorkbenchSection>
          <Card padding="none">
            <div className="flex flex-col gap-3.5 px-5 py-4.5 max-sheet:px-3.5">
              <div>
                <h3 className="text-body font-medium text-ink">Evening wrap</h3>
                <p className="mt-0.5 text-label text-ink-3">What you finished, how the energy held, and the one move for tomorrow.</p>
              </div>
              <Button
                variant="primary"
                size="md"
                icon={<SparkleIcon />}
                onClick={() => {
                  ask(EVENING_WRAP);
                }}
                className="self-start"
              >
                Run Evening Wrap with Liber
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
