import { useItems } from "@liberty/client";
import { Button, Card, DotMatrix, Field } from "@liberty/ds";
import type { IsoDate, Item } from "@liberty/domain";
import { create } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Empty, SectionHead, Tag, Tally } from "../shell/parts";
import { lastDays, localDay } from "../shell/time";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";

type Habit = Item<"habit">;
type HabitLog = Item<"habit_log">;
type Result = HabitLog["fields"]["result"];

/** How tall each day stands in the rhythm: a day done is full, a skip is a little, a slip barely shows. */
const HEIGHT: Readonly<Record<Result, number>> = { done: 4, skipped: 2, slipped: 1 };
const RHYTHM_DAYS = 21;

/** Logs are append-only, so the newest log for a day is that day's answer. Ids are time-ordered. */
function answerFor(logs: readonly HabitLog[], day: IsoDate): Result | null {
  let newest: HabitLog | null = null;
  for (const log of logs) if (log.fields.on === day && (newest === null || log.id > newest.id)) newest = log;
  return newest?.fields.result ?? null;
}

const WORDS: Readonly<Record<Habit["fields"]["direction"], { readonly yes: string; readonly no: string; readonly kind: string }>> = {
  build: { yes: "Did it", no: "Missed", kind: "Build" },
  break: { yes: "Held", no: "Slipped", kind: "Break" },
};

function HabitRow({ habit, logs }: { habit: Habit; logs: readonly HabitLog[] }) {
  const commit = useCommit();
  const today = localDay();
  const mine = logs.filter((log) => log.fields.habit === habit.id);
  const answer = answerFor(mine, today);
  const week = lastDays(7).filter((day) => answerFor(mine, day) === "done").length;
  const rhythm = lastDays(RHYTHM_DAYS).map((day) => {
    const result = answerFor(mine, day);
    return result ? HEIGHT[result] : 0;
  });
  const words = WORDS[habit.fields.direction];
  const log = (result: Result) => {
    void commit(`${habit.fields.title}: ${result === "done" ? words.yes : words.no}`, create("habit_log", habit.spaceId, { habit: habit.id, on: today, result }));
  };
  return (
    <li className="arrive flex flex-col gap-3 border-t border-line px-4.5 py-3.5 first:border-t-0 max-sheet:px-3.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium wrap-break-word">{habit.fields.title}</p>
          <p className="mt-0.5 text-label text-ink-2 tabular-nums">
            {words.kind} · {week} of {habit.fields.perWeek} this week
          </p>
        </div>
        {answer ? (
          <Tag tone={answer === "done" ? "accent" : "plain"}>{answer === "done" ? words.yes : answer === "slipped" ? words.no : "Skipped"} today</Tag>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                log("done");
              }}
            >
              {words.yes}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                log("slipped");
              }}
            >
              {words.no}
            </Button>
          </div>
        )}
      </div>
      <DotMatrix label={`${habit.fields.title}, the last ${String(RHYTHM_DAYS)} days`} values={rhythm} rows={4} height={18} />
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

/** Daily habits: one press for today, and the rhythm of the last three weeks under each. */
export function HabitsSection() {
  const habits = useItems("habit");
  const logs = useItems("habit_log");
  const today = localDay();
  const answered = habits.filter((habit) => answerFor(logs.filter((log) => log.fields.habit === habit.id), today) !== null).length;
  return (
    <section aria-label="Habits">
      <SectionHead title="Habits">
        {habits.length > 0 ? (
          <Tally>
            {answered} of {habits.length} today
          </Tally>
        ) : null}
      </SectionHead>
      <Card padding="none" clip>
        {habits.length > 0 ? (
          <ul className="flex flex-col">
            {habits.map((habit) => (
              <HabitRow key={habit.id} habit={habit} logs={logs} />
            ))}
          </ul>
        ) : (
          <Empty icon={<ArrowsClockwiseIcon />} title="No habits yet" line="Add one you want to build. One press a day keeps the rhythm." />
        )}
        <HabitAdd />
      </Card>
    </section>
  );
}
