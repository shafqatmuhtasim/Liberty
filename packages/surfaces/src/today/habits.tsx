import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, cn } from "@liberty/ds";
import type { IsoDate, Item } from "@liberty/domain";
import { create } from "@liberty/domain";
import { ArrowsClockwiseIcon, CheckIcon, SkipForwardIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { Empty, Tally } from "../shell/parts";
import { lastDays, localDay } from "../shell/time";
import { WorkbenchSection } from "../shell/workbench";

type Habit = Item<"habit">;
type HabitLog = Item<"habit_log">;
type Result = HabitLog["fields"]["result"];

/** Logs are append-only, so the newest log for a day is that day's answer. Ids are time-ordered. */
export function answerFor(logs: readonly HabitLog[], day: IsoDate): Result | null {
  let newest: HabitLog | null = null;
  for (const log of logs) if (log.fields.on === day && (newest === null || log.id > newest.id)) newest = log;
  return newest?.fields.result ?? null;
}

const WORDS: Readonly<Record<Habit["fields"]["direction"], { readonly yes: string; readonly no: string; readonly kind: string }>> = {
  build: { yes: "Did it", no: "Missed", kind: "Build" },
  break: { yes: "Held", no: "Slipped", kind: "Break" },
};

/** The three answers to a day, in the order a hand reaches for them. */
const ANSWERS: readonly { readonly result: Result; readonly icon: ReactNode; readonly word: (words: (typeof WORDS)["build"]) => string }[] = [
  { result: "done", icon: <CheckIcon weight="bold" />, word: (words) => words.yes },
  { result: "skipped", icon: <SkipForwardIcon />, word: () => "Skipped" },
  { result: "slipped", icon: <XIcon />, word: (words) => words.no },
];

/** A day of the week as a pip: done is solid charcoal, a skip is a quiet grey, a slip is terracotta, nothing yet is an empty well. */
const PIP: Readonly<Record<Result | "none", string>> = {
  done: "bg-ink",
  skipped: "bg-ink-4",
  slipped: "bg-attention",
  none: "bg-track",
};

const weekday = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
const weekdayLong = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

function HabitRow({ habit, logs }: { habit: Habit; logs: readonly HabitLog[] }) {
  const commit = useCommit();
  const today = localDay();
  const mine = logs.filter((log) => log.fields.habit === habit.id);
  const answer = answerFor(mine, today);
  const week = lastDays(7).map((day) => ({ day, result: answerFor(mine, day) }));
  const hit = week.filter((each) => each.result === "done").length;
  const words = WORDS[habit.fields.direction];
  const log = (result: Result) => {
    if (result === answer) return;
    const said = ANSWERS.find((each) => each.result === result)?.word(words) ?? result;
    void commit(`${habit.fields.title}: ${said}`, create("habit_log", habit.spaceId, { habit: habit.id, on: today, result }));
  };
  return (
    <li className="arrive flex flex-col gap-3 border-t border-line px-4.5 py-3.5 first:border-t-0 max-sheet:px-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-body font-medium wrap-break-word text-ink">{habit.fields.title}</p>
          <p className="mt-0.5 text-label text-ink-3 tabular-nums">
            {words.kind} · <span className="font-medium text-ink-2">{hit}</span> of {habit.fields.perWeek} this week
          </p>
        </div>
        <div role="group" aria-label={`Today, ${habit.fields.title}`} className="flex shrink-0 items-center gap-0.5 rounded-full bg-sunken p-0.5 shadow-hairline">
          {ANSWERS.map((each) => (
            <IconButton
              key={each.result}
              label={`${each.word(words)} today`}
              pressed={answer === each.result}
              icon={each.icon}
              onClick={() => {
                log(each.result);
              }}
            />
          ))}
        </div>
      </div>
      <ol aria-label={`${habit.fields.title}, the last 7 days`} className="grid grid-cols-7 gap-1.5">
        {week.map(({ day, result }) => (
          <li key={day} className="flex flex-col items-center gap-1.5">
            <span aria-hidden="true" className={cn("h-1.5 w-full rounded-full transition-[background-color] duration-hover ease-out", PIP[result ?? "none"])} />
            <span aria-hidden="true" className={cn("text-micro", day === today ? "font-medium text-ink" : "text-ink-3")}>
              {weekday(day)}
            </span>
            <span className="sr-only">
              {weekdayLong(day)}: {result === null ? "no answer" : result}
            </span>
          </li>
        ))}
      </ol>
    </li>
  );
}

function HabitAdd() {
  const commit = useCommit();
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-2 border-t border-line px-3.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        const title = text.trim();
        if (!title) return;
        setText("");
        void commit(`New habit: ${title}`, create("habit", null, { title, direction: "build", perWeek: 7 }));
      }}
    >
      <Field
        label="New habit"
        placeholder="A habit to build"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-0 flex-1"
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!text.trim()}>
        Add
      </Button>
    </form>
  );
}

/** How many habits are answered today, and the week's done days over every habit's weekly aim. */
export function useHabitPulse() {
  const habits = useItems("habit");
  const logs = useItems("habit_log");
  const today = localDay();
  const days = lastDays(7);
  let answered = 0;
  let done = 0;
  let aim = 0;
  for (const habit of habits) {
    const mine = logs.filter((log) => log.fields.habit === habit.id);
    if (answerFor(mine, today) !== null) answered += 1;
    done += days.filter((day) => answerFor(mine, day) === "done").length;
    aim += Math.max(1, Math.min(7, habit.fields.perWeek));
  }
  return { habits, logs, answered, done, aim };
}

/** Habits today: one press for today's answer on each, its week as seven pips, and how the week adds up. */
export function HabitsSection() {
  const { habits, logs, answered, done, aim } = useHabitPulse();
  return (
    <WorkbenchSection
      title="Habits today"
      description={habits.length > 0 ? `${String(done)} of ${String(aim)} done this week across every habit.` : "The few things you do every day."}
      actions={
        habits.length > 0 ? (
          <Tally>
            {answered} of {habits.length} answered
          </Tally>
        ) : null
      }
    >
      <Card padding="none" clip>
        {habits.length > 0 ? (
          <ul aria-label="Habits" className="flex flex-col">
            {habits.map((habit) => (
              <HabitRow key={habit.id} habit={habit} logs={logs} />
            ))}
          </ul>
        ) : (
          <Empty icon={<ArrowsClockwiseIcon />} title="No habits yet" line="Add one you want to build. One press a day keeps the rhythm." />
        )}
        <HabitAdd />
      </Card>
    </WorkbenchSection>
  );
}
