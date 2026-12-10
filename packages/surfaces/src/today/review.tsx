import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, ChipButton, Field, Segmented, Textarea, cn } from "@liberty/ds";
import type { IsoDate, MetricName, MetricSeries } from "@liberty/domain";
import { create, edit, instantFromMs } from "@liberty/domain";
import { ArrowLeftIcon, ArrowsClockwiseIcon, BatteryMediumIcon, BedIcon, CheckCircleIcon, MoonStarsIcon, SmileyIcon, SparkleIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { SectionHead, Sep, Tally } from "../shell/parts";
import { useDailyBrief } from "../shell/settings-api";
import type { DailyBrief } from "../shell/settings-api";
import { localDay } from "../shell/time";
import { dayStartMs, minutesWords, parseClock } from "./day";
import { ENERGY, isEnergy } from "./header";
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

const weekday = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
const weekdayLong = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

const MOOD_WORDS = ["Rough", "Low", "Okay", "Good", "Great"] as const;
const moodWord = (mood: number) => MOOD_WORDS[Math.min(5, Math.max(1, Math.round(mood))) - 1] ?? "";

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
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 px-5 py-4 max-sheet:px-3.5">
          <span className="inline-flex items-center gap-1.5 text-label font-medium text-ink">
            <BatteryMediumIcon size={15} aria-hidden="true" className="text-ink-3" />
            Energy
          </span>
          <Segmented
            label="Energy today"
            value={shown.energy ?? ""}
            options={ENERGY.map((option) => ({ value: option.value, label: option.short, ariaLabel: option.label }))}
            onValueChange={(value) => {
              if (isEnergy(value)) change({ energy: value });
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 border-t border-line px-5 py-4 max-sheet:px-3.5">
          <span className="inline-flex items-center gap-1.5 text-label font-medium text-ink">
            <SmileyIcon size={15} aria-hidden="true" className="text-ink-3" />
            Mood
            <span className="font-regular text-ink-3">{shown.mood === null ? "· optional" : `· ${moodWord(shown.mood)}`}</span>
          </span>
          <Segmented
            label="Mood, 1 to 5"
            value={shown.mood === null ? "skip" : String(shown.mood)}
            options={MOOD_OPTIONS}
            onValueChange={(value) => {
              change({ mood: value === "skip" ? null : Number(value) });
            }}
          />
        </div>

        <div className="border-t border-line px-5 py-4 max-sheet:px-3.5">
          <Textarea
            label="Notes"
            placeholder="Optional reflection"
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
            {checkIn ? (dirty ? "Unsaved changes" : "Saved for today") : "Not logged today"}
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
            {checkIn ? "Update" : "Check in"}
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
            <span className="block text-caption text-ink-3">{ready ? "slept" : "Use HH:MM"}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 px-5 pt-3 pb-4.5 max-sheet:px-3.5">
          <span className="me-1 text-caption text-ink-3">Quick set</span>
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
              : "No recent logs"}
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
      return { share: (active / WEEK) * 100, words: `${String(active)}/${String(WEEK)} active days` };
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
      return hit === null ? null : { share: hit * 100, words: `${String(Math.round(hit * 100))}% completed` };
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
      return avg === null ? null : { share: Math.min(100, (avg / SLEEP_TARGET_H) * 100), words: `${avg.toFixed(1)}h / ${String(SLEEP_TARGET_H)}h target` };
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

/** One week of one measure on one line: its name and figure, how it sits against its mark, and a bar a day. */
function Trend({ spec, series, loading }: { spec: TrendSpec; series: MetricSeries | undefined; loading: boolean }) {
  const readout = series ? spec.readout(series) : null;
  const gauge = series ? spec.gauge(series) : null;
  const ceiling = series ? spec.ceiling(series) : 1;
  const points = series?.points ?? [];
  const lastIndex = points.length - 1;
  return (
    <li className="flex items-center gap-5 border-t border-line px-5 py-4 first:border-t-0 max-sheet:px-3.5">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-caption font-medium text-ink-3">
          <span aria-hidden="true" className="inline-grid">
            {spec.icon}
          </span>
          {spec.title}
        </p>
        <p className="mt-1 flex items-baseline gap-1">
          <span className="text-title-sm font-medium tracking-tight text-ink tabular-nums">{readout ? readout.value : loading ? "…" : "—"}</span>
          {readout ? <span className="text-caption text-ink-3">{readout.unit}</span> : null}
        </p>
        <p className="mt-0.5 truncate text-caption text-ink-3 tabular-nums">{gauge?.words ?? (loading ? "Loading" : "No data yet")}</p>
      </div>
      {points.length > 0 ? (
        <ol aria-label={`${spec.title}, last ${String(WEEK)} days`} className="grid h-14 w-36 shrink-0 grid-cols-7 items-end gap-1.25">
          {points.map((point, index) => (
            <li key={point.day} className="flex h-full flex-col items-center justify-end gap-1">
              <span className="relative flex w-full flex-1 items-end">
                {point.value === null ? (
                  <span aria-hidden="true" className="h-0.5 w-full rounded-full bg-track" />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn("w-full rounded-2xs", index === lastIndex ? "bg-accent" : "bg-ink-4")}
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
      ) : null}
    </li>
  );
}

type BriefSide = "morning" | "evening";

const BRIEF_SIDES = [
  { value: "morning", label: "Morning" },
  { value: "evening", label: "Evening" },
] as const;

const isBriefSide = (value: string): value is BriefSide => value === "morning" || value === "evening";

/** One figure on the strip: the number set in ink, its words quiet after it. */
function Figure({ value, words }: { value: string; words: string }) {
  return (
    <span>
      <b className="font-medium text-ink">{value}</b> {words}
    </span>
  );
}

/** The brief's live counts on one hairline strip: what to do, what is waiting, what is due, and how the week held. */
function BriefStrip({ brief }: { brief: DailyBrief }) {
  const { lockdown } = brief;
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line bg-wash px-5 py-3 text-label text-ink-3 tabular-nums max-sheet:px-3.5">
      <Figure value={String(brief.priorities.length)} words={brief.priorities.length === 1 ? "priority" : "priorities"} />
      <Sep />
      <Figure value={String(brief.inbox.now)} words="in Now" />
      <Sep />
      <Figure value={String(brief.learn.dueCount)} words="drill due" />
      <Sep />
      <Figure value={`${String(brief.habits.doneToday)}/${String(brief.habits.total)}`} words="habits" />
      <Sep />
      <Figure value={String(lockdown.completed7d)} words="locks held this week" />
      {lockdown.brokenOut7d > 0 ? (
        <>
          <Sep />
          <span>{lockdown.brokenOut7d} broken out</span>
        </>
      ) : null}
    </p>
  );
}

/** The server's brief for the day: one headline, then the real counts under it. Morning looks ahead, evening looks back. */
function DailyBriefCard({ nonce }: { nonce: number }) {
  const [side, setSide] = useState<BriefSide>(() => (new Date().getHours() < 15 ? "morning" : "evening"));
  const { brief, loading, failed } = useDailyBrief(side, nonce);
  return (
    <section aria-label="Daily brief">
      <SectionHead title="Daily brief">
        <Segmented
          label="Brief"
          value={side}
          options={BRIEF_SIDES}
          onValueChange={(value) => {
            if (isBriefSide(value)) setSide(value);
          }}
        />
      </SectionHead>
      <Card padding="none" clip>
        <p aria-live="polite" className={cn("px-5 py-4 text-body text-pretty max-sheet:px-3.5", brief ? "text-ink" : "text-ink-3")}>
          {brief ? brief.headline : loading ? "Loading brief…" : failed ? "Server offline. No brief right now." : "No brief yet."}
        </p>
        {brief ? <BriefStrip brief={brief} /> : null}
      </Card>
    </section>
  );
}

/**
 * Check-in, one press from Today and back: today's energy, mood and a line of reflection, last night's sleep, and
 * the week's four measures as one list. Saving either form reads the week again.
 */
export function ReviewView({ onBack }: { onBack: () => void }) {
  const { ask } = useShell();
  const [nonce, setNonce] = useState(0);
  const { series, loading, failed } = useWeekSeries(nonce);
  const refresh = () => {
    setNonce((n) => n + 1);
  };
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" icon={<ArrowLeftIcon />} onClick={onBack} className="-ms-3">
          Back to Today
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<SparkleIcon />}
          onClick={() => {
            ask(EVENING_WRAP);
          }}
        >
          Evening review
        </Button>
      </div>
      <DailyBriefCard nonce={nonce} />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-x-8 gap-y-9 @max-split/horizon:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-9">
          <section aria-label="Check-in">
            <SectionHead title="Check-in" />
            <CheckIn onSaved={refresh} />
          </section>
          <section aria-label="Sleep">
            <SectionHead title="Sleep" />
            <SleepLogger onSaved={refresh} />
          </section>
        </div>
        <section aria-label="Last 7 days">
          <SectionHead title="Last 7 days">{failed ? <Tally>Offline</Tally> : null}</SectionHead>
          <Card padding="none" clip>
            <ul aria-label="This week" className="flex flex-col">
              {TRENDS.map((spec) => (
                <Trend key={spec.name} spec={spec} series={series[spec.name]} loading={loading} />
              ))}
            </ul>
          </Card>
        </section>
      </div>
    </div>
  );
}
