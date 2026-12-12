import { useItems, useLiberty } from "@liberty/client";
import { AddRow, ArrowRightIcon, IconButton, PlusIcon, Row, Rows, Square, XIcon, toast } from "@liberty/ds";
import type { CommandId, IsoDate, Item } from "@liberty/domain";
import { create } from "@liberty/domain";
import { useRef, useState } from "react";
import { announce, undoCommand, useCommit } from "../shell/actions";
import { lastDays, localDay } from "../shell/time";
import { Heading, ON_HEADING } from "./heading";

type Habit = Item<"habit">;
type HabitLog = Item<"habit_log">;
type Result = HabitLog["fields"]["result"];

/** Logs are append-only, so the newest log for a day is that day's answer. Ids are time-ordered. */
function answerFor(logs: readonly HabitLog[], day: IsoDate): Result | null {
  let newest: HabitLog | null = null;
  for (const log of logs) if (log.fields.on === day && (newest === null || log.id > newest.id)) newest = log;
  return newest?.fields.result ?? null;
}

/** What each answer is called for a habit you build and one you break. */
const WORDS: Readonly<Record<Habit["fields"]["direction"], { readonly done: string; readonly missed: string; readonly did: string; readonly miss: string }>> = {
  build: { done: "done", missed: "missed", did: "Did it", miss: "Missed" },
  break: { done: "held", missed: "slipped", did: "Held", miss: "Slipped" },
};

const SQUARE_WORD: Readonly<Record<Result | "none", string>> = {
  done: "done",
  skipped: "skipped",
  slipped: "missed",
  none: "no answer",
};

const weekdayLong = (day: IsoDate) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

/**
 * One habit as a line: its name and the last seven days as small squares. Today's is a button: pressing it marks the
 * habit done, and pressing it again takes that back. Skipped and missed wait behind hover or focus (a More menu on touch).
 */
function HabitRow({ habit, logs }: { habit: Habit; logs: readonly HabitLog[] }) {
  const store = useLiberty();
  const commit = useCommit();
  const today = localDay();
  const title = habit.fields.title;
  const mine = logs.filter((log) => log.fields.habit === habit.id);
  const answer = answerFor(mine, today);
  const week = lastDays(7).map((day) => ({ day, result: answerFor(mine, day) }));
  const words = WORDS[habit.fields.direction];
  // Logs cannot be deleted, so only what was logged here, this visit, can be taken back (it is undone, like the toast's Undo).
  const made = useRef<CommandId | null>(null);

  const log = (result: Result, said: string) => {
    const op = create("habit_log", habit.spaceId, { habit: habit.id, on: today, result });
    if (result !== "done") {
      void commit(`${title}: ${said}`, op);
      return;
    }
    const { commandId, settled } = store.submit(op);
    made.current = commandId;
    void settled.then((outcome) => {
      announce(store, outcome, `${title}: ${said}`, commandId);
    });
  };

  const toggleToday = () => {
    if (answer !== "done") {
      log("done", words.did);
      return;
    }
    const target = made.current;
    if (target === null) {
      toast(`${title} was marked ${words.done} earlier, so it stays.`);
      return;
    }
    made.current = null;
    void undoCommand(store, target);
  };

  const squares = (
    <ol aria-label={`${title}, the last 7 days`} className="flex items-center gap-1.25">
      {week.map(({ day, result }) => {
        const key = result ?? "none";
        if (day !== today) {
          return (
            <li key={day} className="flex">
              <Square tone={key} />
              <span className="sr-only">
                {weekdayLong(day)}: {SQUARE_WORD[key]}
              </span>
            </li>
          );
        }
        return (
          <li key={day} className="flex">
            <Square tone={key} variant="today" aria-label={`Mark ${title} ${words.done} today`} aria-pressed={result === "done"} onClick={toggleToday} />
          </li>
        );
      })}
    </ol>
  );

  const answers = (
    <>
      <IconButton
        label={`Skip ${title} today`}
        pressed={answer === "skipped"}
        size="xs"
        shape="square"
        icon={<ArrowRightIcon />}
        onClick={() => {
          if (answer !== "skipped") log("skipped", "Skipped");
        }}
      />
      <IconButton
        label={`Mark ${title} ${words.missed} today`}
        pressed={answer === "slipped"}
        size="xs"
        shape="square"
        icon={<XIcon />}
        onClick={() => {
          if (answer !== "slipped") log("slipped", words.miss);
        }}
      />
    </>
  );

  return <Row arrive title={title} meta={squares} actions={answers} actionsLabel={`More for ${title}`} keepMeta />;
}

/** Habits as lines with their week. "Add a habit" waits behind the heading (always there when there are none, and on touch). */
export function HabitsSection() {
  const commit = useCommit();
  const habits = useItems("habit");
  const logs = useItems("habit_log");
  const [adding, setAdding] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const add = (title: string) => {
    void commit(`Added “${title}”`, create("habit", null, { title, direction: "build", perWeek: 7 }));
  };
  return (
    <section aria-label="Habits">
      <Heading title="Habits">
        {habits.length > 0 ? (
          <IconButton
            ref={plus}
            label="Add a habit"
            size="xs"
            shape="square"
            icon={<PlusIcon size={14} />}
            className={ON_HEADING}
            onClick={() => {
              setAdding(true);
            }}
          />
        ) : null}
      </Heading>
      <Rows label="Habits">
        {habits.map((habit) => (
          <HabitRow key={habit.id} habit={habit} logs={logs} />
        ))}
        {habits.length === 0 ? <AddRow label="Add a habit" inputLabel="New habit" onAdd={add} /> : null}
        {habits.length > 0 && adding ? <AddRow open label="Add a habit" inputLabel="New habit" onAdd={add} returnFocus={plus} onOpenChange={setAdding} /> : null}
      </Rows>
    </section>
  );
}
