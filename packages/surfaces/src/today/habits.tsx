import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, cn } from "@liberty/ds";
import type { IsoDate, Item } from "@liberty/domain";
import { create } from "@liberty/domain";
import { CheckIcon, SkipForwardIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { SectionHead, Tally } from "../shell/parts";
import { lastDays, localDay } from "../shell/time";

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

const weekdayLong = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

/** One habit on one line: its name and the week as seven pips, then today's three answers a press away. */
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
    <li className="arrive flex min-h-14 items-center gap-3 border-t border-line py-2 ps-4.5 pe-2 first:border-t-0 max-sheet:ps-3.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-medium text-ink">{habit.fields.title}</p>
        <div className="mt-1 flex items-center gap-2">
          <ol aria-label={`${habit.fields.title}, the last 7 days`} className="flex items-center gap-0.75">
            {week.map(({ day, result }) => (
              <li key={day} className="flex">
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full transition-[background-color] duration-hover ease-out", PIP[result ?? "none"], day === today && "ring-1 ring-ink-3 ring-offset-1 ring-offset-raised")}
                />
                <span className="sr-only">
                  {weekdayLong(day)}: {result === null ? "no answer" : result}
                </span>
              </li>
            ))}
          </ol>
          <span className="text-caption text-ink-3 tabular-nums">
            {hit}/{habit.fields.perWeek}
          </span>
        </div>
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
        placeholder="Add a habit"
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

/** Habits today: one press for today's answer on each, and its week as seven pips. */
export function HabitsSection() {
  const { habits, logs, answered } = useHabitPulse();
  return (
    <section aria-label="Habits">
      <SectionHead title="Habits">
        {habits.length > 0 ? (
          <Tally>
            {answered}/{habits.length} today
          </Tally>
        ) : null}
      </SectionHead>
      <Card padding="none" clip>
        {habits.length > 0 ? (
          <ul aria-label="Habits" className="flex flex-col">
            {habits.map((habit) => (
              <HabitRow key={habit.id} habit={habit} logs={logs} />
            ))}
          </ul>
        ) : (
          <p className="px-4.5 py-4 text-label text-ink-3 max-sheet:px-3.5">No habits yet.</p>
        )}
        <HabitAdd />
      </Card>
    </section>
  );
}
