import { useItem, useItems, useLiberty, useLockdownStatus, useSyncStatus } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import {
  Button,
  Check,
  CheckCircleIcon,
  CheckIcon,
  ChipButton,
  CopyIcon,
  DotMatrix,
  Field,
  IconButton,
  LockdownIcon,
  PinIcon,
  Ring,
  Segmented,
  SpaceMark,
  Textarea,
  cn,
  toast,
} from "@liberty/ds";
import type { AnyItem, CoreBlock, CoreBlockName, CoreKindName, Item, ItemReader, MetricSeries, SpaceId, SubskillId, SyncStatus } from "@liberty/domain";
import { CORE_BLOCKS, create, deriveMastery, edit, frontier, instantMs } from "@liberty/domain";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "./actions";
import { useShell } from "./context";
import { MAX_PRIORITIES, usePlan } from "./day-plan";
import { PRESETS, durationWords, presetName, startEdits, untilFrom, useTighten } from "./lock-presets";
import { StatusMark, Tag } from "./parts";
import type { StatusState } from "./parts";
import { spaceHue, spaceIcon } from "./space-look";
import { parseSpaceBody } from "./space-tabs";
import { hhmm, lastDays, localDay, nowInstant } from "./time";
import { valueWords } from "./words";

/*
 * Liber's blocks, drawn as live instruments in the chat. Bound blocks read the replica on every render, so a card in
 * an old message still shows today's truth, and every control on them commits a real change at once.
 */

type Task = Item<"task">;
type BlockOf<N extends CoreBlockName> = Extract<CoreBlock, { type: N }>;

const BLOCK_NAME: Readonly<Record<CoreBlockName, string>> = {
  day_timeline: "Your day",
  priority_stack: "Today’s 3",
  task_board: "Tasks",
  task_list: "Tasks",
  space_overview: "Space",
  check_in_card: "Check-in",
  day_brief: "Today at a glance",
  roadmap: "Roadmap",
  decision: "Decision",
  people_notes: "People and notes",
  habit_rhythm: "Habit",
  skill_graph: "Skill track",
  socratic_drill: "Drill",
  micro_task: "A small task",
  mirror_feed: "Mirror",
  metric_chart: "Metric",
  weekly_review: "Weekly review",
  diagnostic: "Diagnostic",
  comparison: "Comparison",
  concept_diagram: "Concept map",
  first_step: "First step",
  action_choices: "Choose one",
  lockdown_card: "Lockdown",
  mirror_ref: "From your inbox",
  draft_reply: "Draft reply",
};

/** Bound blocks read the live replica. `at` re-reads on every change, and nothing shows before the first sync. */
function hydrate(block: CoreBlock, read: ItemReader, at: SyncStatus): readonly AnyItem[] {
  const spec = CORE_BLOCKS[block.type];
  if (!("select" in spec) || at.at < 0) return [];
  return (spec.select as (params: unknown, r: ItemReader) => readonly AnyItem[])(block.params, read);
}

function useHydrated(block: CoreBlock): readonly AnyItem[] {
  const store = useLiberty();
  const at = useSyncStatus();
  return hydrate(block, store, at);
}

const ofKind = <K extends CoreKindName>(items: readonly AnyItem[], kind: K): readonly Item<K>[] =>
  items.filter((item) => item.kind === kind) as unknown as readonly Item<K>[];

const isOpenTask = (task: Task) => task.fields.state === "todo" || task.fields.state === "doing";

/** Doing first, then to do, then done. */
const byFocus = (a: Task, b: Task) => STATE_RANK[a.fields.state] - STATE_RANK[b.fields.state];
const STATE_RANK: Readonly<Record<Task["fields"]["state"], number>> = { doing: 0, todo: 1, done: 2, dropped: 3 };

function excerpt(markdown: string, max: number): string {
  const plain = markdown
    .replace(/[#>*_`~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Parts every widget shares                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

interface WidgetCardProps {
  readonly title: string;
  /** Before the title: a Space's mark, a ring, a room icon. */
  readonly lead?: ReactNode;
  /** A quiet line under the title. */
  readonly meta?: ReactNode;
  /** At the end of the head: the jump to where this lives. */
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}

/**
 * One flat container: a 1px hairline on the raised ground and no shadow. Its head (a mark, the title, a quiet line of
 * meta and a jump) sits on generous padding, and the instrument below it reads as hairline-divided rows. Nothing nests a box.
 */
function WidgetCard({ title, lead, meta, action, children }: WidgetCardProps) {
  return (
    <div className="arrive @container">
      <div className="rounded-sm border border-line bg-raised">
        <div className={cn("flex min-h-8 items-center gap-3 px-3.5 pt-3", children ? "pb-2.5" : "pb-3")}>
          {lead ? <span className="inline-grid shrink-0 place-items-center">{lead}</span> : null}
          <div className="min-w-0 flex-1">
            <h3 className="text-section text-pretty wrap-break-word text-ink">{title}</h3>
            {meta ? <p className="mt-0.5 text-caption text-pretty text-ink-3 tabular-nums">{meta}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-1">{action}</div> : null}
        </div>
        {children ? <div className="flex flex-col gap-3 px-3.5 pb-3.5">{children}</div> : null}
      </div>
    </div>
  );
}

/** The jump from a card to the room it lives in. */
function Jump({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="xs" onClick={onClick} className="-me-1.5">
      {label}
    </Button>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-label text-pretty text-ink-3">{children}</p>;
}

function SpaceChip({ spaceId }: { spaceId: SpaceId }) {
  const space = useItem(spaceId);
  if (!space) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />
      <span className="truncate">{space.fields.name}</span>
    </span>
  );
}

/** One live task: a check that commits at once, the title, where it lives and when, and a pin to today. */
function TaskLine({ task, showSpace }: { task: Task; showSpace: boolean }) {
  const commit = useCommit();
  const { pinned, toggle } = usePlan();
  const done = task.fields.state === "done";
  const { title, due } = task.fields;
  const carried = due !== null && !done && due < localDay();
  const isPinned = pinned.includes(task.id);
  const meta: ReactNode[] = [];
  if (showSpace && task.spaceId) meta.push(<SpaceChip key="space" spaceId={task.spaceId} />);
  if (due) meta.push(<span key="due" className="tabular-nums">{carried ? `Carried from ${due}` : `Due ${due}`}</span>);
  if (task.fields.state === "doing") meta.push(<span key="doing">In progress</span>);
  return (
    <li className="flex min-h-12 items-center gap-3 border-t border-line py-2.5">
      <Check
        label={`Mark done: ${title}`}
        checked={done}
        onCheckedChange={() => {
          void commit(done ? `Reopened “${title}”` : `Done: ${title}`, edit(task, { state: done ? "todo" : "done" }));
        }}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-label text-pretty wrap-break-word", done ? "text-ink-3" : "text-ink")}>{title}</p>
        {meta.length > 0 ? <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-ink-3">{meta}</p> : null}
      </div>
      {done ? null : (
        <IconButton
          label={isPinned ? `Unpin “${title}” from today` : `Pin “${title}” to today`}
          pressed={isPinned}
          icon={<PinIcon size={16} filled={isPinned} />}
          onClick={() => {
            toggle(task);
          }}
          className="size-7.5"
        />
      )}
    </li>
  );
}

function TaskLines({ tasks, showSpace, label }: { tasks: readonly Task[]; showSpace: boolean; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {tasks.map((task) => (
        <TaskLine key={task.id} task={task} showSpace={showSpace} />
      ))}
    </ul>
  );
}

/** A one-line form that adds a real task, in a Space or loose. */
function InlineAdd({ spaceId, placeholder = "Add a task" }: { spaceId: SpaceId | null; placeholder?: string }) {
  const commit = useCommit();
  const [text, setText] = useState("");
  const title = text.trim();
  return (
    <form
      aria-label="Add a task"
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title) return;
        setText("");
        void commit(`Added “${title}”`, create("task", spaceId, { title, state: "todo", size: "normal", due: null, parent: null }));
      }}
    >
      <Field
        label="New task"
        placeholder={placeholder}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="h-9 min-w-0 flex-1"
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!title}>
        Add
      </Button>
    </form>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Spaces and tasks                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

function SpaceOverview({ block }: { block: BlockOf<"space_overview"> }) {
  const { openSpace } = useShell();
  const items = useHydrated(block);
  const space = ofKind(items, "space")[0];
  if (!space) {
    return (
      <WidgetCard title={BLOCK_NAME.space_overview}>
        <Quiet>This Space is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const tasks = ofKind(items, "task");
  const open = tasks.filter(isOpenTask).toSorted(byFocus);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const decisions = ofKind(items, "decision").filter((each) => each.fields.state === "open").length;
  const brief = excerpt(parseSpaceBody(space.body).brief, 140);
  const tally = [plural(open.length, "open task"), doing > 0 ? `${String(doing)} in progress` : null, decisions > 0 ? plural(decisions, "open decision") : null].filter(Boolean).join(" · ");
  return (
    <WidgetCard
      title={space.fields.name}
      lead={<SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="sm" />}
      meta={tally}
      action={
        <Jump
          label="Space"
          onClick={() => {
            openSpace(space.id);
          }}
        />
      }
    >
      {brief ? <p className="text-label text-pretty text-ink-2">{brief}</p> : null}
      {open.length > 0 ? <TaskLines tasks={open.slice(0, 5)} showSpace={false} label={`Open tasks in ${space.fields.name}`} /> : <Quiet>Nothing open. Add the next move.</Quiet>}
      {open.length > 5 ? <p className="text-caption text-ink-3 tabular-nums">{plural(open.length - 5, "more open task")}</p> : null}
      <InlineAdd spaceId={space.id} placeholder={`Add to ${space.fields.name}`} />
    </WidgetCard>
  );
}

function PriorityStack({ block }: { block: BlockOf<"priority_stack"> }) {
  const { go } = useShell();
  const tasks = ofKind(useHydrated(block), "task");
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const today = block.params.on === localDay();
  return (
    <WidgetCard
      title={today ? BLOCK_NAME.priority_stack : `Priorities for ${block.params.on}`}
      lead={tasks.length > 0 ? <Ring value={(done / tasks.length) * 100} size="lg" label={`${String(done)} of ${String(tasks.length)} done`} /> : null}
      meta={tasks.length > 0 ? `${String(done)} of ${String(tasks.length)} done` : `Pin up to ${String(MAX_PRIORITIES)} tasks`}
      action={
        <Jump
          label="Today"
          onClick={() => {
            go("today");
          }}
        />
      }
    >
      {tasks.length > 0 ? <TaskLines tasks={tasks} showSpace label="Priorities" /> : <Quiet>No priorities pinned for this day.</Quiet>}
    </WidgetCard>
  );
}

function TaskBoard({ block }: { block: BlockOf<"task_board"> }) {
  const { openSpace } = useShell();
  const space = useItem(block.params.spaceId);
  const tasks = ofKind(useHydrated(block), "task");
  const open = tasks.filter(isOpenTask).toSorted(byFocus);
  const done = tasks.length - open.length;
  const name = space?.kind === "space" ? space.fields.name : null;
  return (
    <WidgetCard
      title={name ?? BLOCK_NAME.task_board}
      lead={space?.kind === "space" ? <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="sm" /> : null}
      meta={`${plural(open.length, "open task")}${done > 0 ? ` · ${String(done)} done` : ""}`}
      action={
        <Jump
          label="Space"
          onClick={() => {
            openSpace(block.params.spaceId);
          }}
        />
      }
    >
      {open.length > 0 ? <TaskLines tasks={open.slice(0, 8)} showSpace={false} label="Open tasks" /> : <Quiet>Nothing open here.</Quiet>}
      {open.length > 8 ? <p className="text-caption text-ink-3 tabular-nums">{plural(open.length - 8, "more open task")}</p> : null}
      <InlineAdd spaceId={block.params.spaceId} />
    </WidgetCard>
  );
}

function TaskListWidget({ block }: { block: BlockOf<"task_list"> | BlockOf<"micro_task"> }) {
  const tasks = ofKind(useHydrated(block), "task");
  const micro = block.type === "micro_task";
  const open = tasks.filter(isOpenTask).length;
  return (
    <WidgetCard title={BLOCK_NAME[block.type]} meta={micro ? "For while you wait" : tasks.length > 0 ? `${String(open)} of ${String(tasks.length)} open` : null}>
      {tasks.length > 0 ? <TaskLines tasks={tasks} showSpace label="Tasks" /> : <Quiet>These tasks are archived or gone.</Quiet>}
    </WidgetCard>
  );
}

const STATUS_OF: Readonly<Record<Task["fields"]["state"], StatusState>> = { done: "done", doing: "doing", todo: "todo", dropped: "off" };

function Roadmap({ block }: { block: BlockOf<"roadmap"> }) {
  const tasks = ofKind(useHydrated(block), "task");
  const depth = new Map<string, number>();
  for (const task of tasks) depth.set(task.id, task.fields.parent ? (depth.get(task.fields.parent) ?? 0) + 1 : 0);
  const [root, ...rest] = tasks;
  const done = rest.filter((task) => task.fields.state === "done").length;
  return (
    <WidgetCard title={root?.fields.title ?? BLOCK_NAME.roadmap} meta={rest.length > 0 ? `${String(done)} of ${String(rest.length)} steps done` : null}>
      {rest.length > 0 ? (
        <ul aria-label="Steps" className="flex flex-col gap-2">
          {rest.slice(0, 12).map((task) => (
            <li key={task.id} className={cn("flex items-start gap-2.5 text-label", (depth.get(task.id) ?? 1) > 1 && "ps-6.5")}>
              <span className="pt-0.5">
                <StatusMark state={STATUS_OF[task.fields.state]} />
              </span>
              <span className={cn("min-w-0 flex-1 text-pretty", task.fields.state === "done" ? "text-ink-3" : "text-ink")}>{task.fields.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>No steps under this yet.</Quiet>
      )}
    </WidgetCard>
  );
}

const DECISION_STATE: Readonly<Record<Item<"decision">["fields"]["state"], { readonly label: string; readonly tone: "plain" | "accent" }>> = {
  open: { label: "Open", tone: "accent" },
  decided: { label: "Decided", tone: "plain" },
  reversed: { label: "Reversed", tone: "plain" },
};

function Decision({ block }: { block: BlockOf<"decision"> }) {
  const { openSpace } = useShell();
  const decision = ofKind(useHydrated(block), "decision")[0];
  if (!decision) {
    return (
      <WidgetCard title={BLOCK_NAME.decision}>
        <Quiet>This decision is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const { title, state, choice, rejected } = decision.fields;
  const why = excerpt(decision.body, 180);
  const look = DECISION_STATE[state];
  const spaceId = decision.spaceId;
  return (
    <WidgetCard
      title={title}
      meta={<Tag tone={look.tone}>{look.label}</Tag>}
      action={
        spaceId ? (
          <Jump
            label="Space"
            onClick={() => {
              openSpace(spaceId);
            }}
          />
        ) : null
      }
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-label">
        {choice ? (
          <>
            <dt className="text-ink-3">Chose</dt>
            <dd className="text-pretty text-ink">{choice}</dd>
          </>
        ) : null}
        {rejected.length > 0 ? (
          <>
            <dt className="text-ink-3">Ruled out</dt>
            <dd className="text-pretty text-ink-2">{rejected.join(", ")}</dd>
          </>
        ) : null}
      </dl>
      {why ? <p className="text-label text-pretty text-ink-2">{why}</p> : null}
    </WidgetCard>
  );
}

function PeopleNotes({ block }: { block: BlockOf<"people_notes"> }) {
  const items = useHydrated(block);
  const people = ofKind(items, "person");
  const notes = ofKind(items, "note");
  return (
    <WidgetCard title={BLOCK_NAME.people_notes} meta={`${plural(people.length, "person")} · ${plural(notes.length, "note")}`}>
      {people.length === 0 && notes.length === 0 ? <Quiet>No people or notes in this Space yet.</Quiet> : null}
      {people.length > 0 ? (
        <ul aria-label="People" className="flex flex-col gap-1.5">
          {people.slice(0, 6).map((person) => (
            <li key={person.id} className="flex items-baseline gap-2 text-label">
              <span className="text-ink">{person.fields.name}</span>
              {person.fields.role ? <span className="truncate text-caption text-ink-3">{person.fields.role}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {notes.length > 0 ? (
        <ul aria-label="Notes" className="flex flex-col gap-1.5">
          {notes.slice(0, 6).map((note) => (
            <li key={note.id} className="text-label text-pretty text-ink-2">
              {note.fields.title}
            </li>
          ))}
        </ul>
      ) : null}
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Today                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------ */

function DayTimeline({ block }: { block: BlockOf<"day_timeline"> }) {
  const { go } = useShell();
  const events = ofKind(useHydrated(block), "event");
  return (
    <WidgetCard
      title={block.params.on === localDay() ? BLOCK_NAME.day_timeline : `Schedule for ${block.params.on}`}
      meta={events.length > 0 ? plural(events.length, "block") : null}
      action={
        <Jump
          label="Today"
          onClick={() => {
            go("today");
          }}
        />
      }
    >
      {events.length > 0 ? (
        <ol aria-label="Schedule" className="flex flex-col">
          {events.map((event) => (
            <li key={event.id} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-line py-2.5 text-label">
              <time className="text-ink-2 tabular-nums">{hhmm(instantMs(event.fields.start))}</time>
              <span className="min-w-0 text-pretty text-ink">{event.fields.title}</span>
              <span className="flex items-center gap-1.5">
                <Tag>
                  <span className="tabular-nums">{String(event.fields.minutes)}m</span>
                </Tag>
                {event.fields.flex === "fixed" ? <Tag tone="attention">Fixed</Tag> : <Tag>Movable</Tag>}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Quiet>Nothing on the schedule for this day.</Quiet>
      )}
    </WidgetCard>
  );
}

const ENERGY: readonly { readonly value: Item<"check_in">["fields"]["energy"]; readonly label: string }[] = [
  { value: "low_battery", label: "Low battery" },
  { value: "normal", label: "Normal" },
  { value: "full_send", label: "Full send" },
];
const isEnergy = (value: string): value is Item<"check_in">["fields"]["energy"] => ENERGY.some((each) => each.value === value);
const MOODS = [1, 2, 3, 4, 5] as const;
const ROOM_WORD = { today: "Today", learn: "Learn", lockdown: "Lockdown" } as const;

function DayBrief({ block }: { block: BlockOf<"day_brief"> }) {
  const { go } = useShell();
  const items = useHydrated(block);
  const plan = ofKind(items, "day_plan")[0];
  const checkIn = ofKind(items, "check_in")[0];
  const tasks = ofKind(items, "task");
  const habits = ofKind(items, "habit");
  const logs = ofKind(items, "habit_log");
  const tracks = ofKind(items, "skill_track").filter((track) => track.fields.phase !== "parked" && track.fields.phase !== "complete");
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const priorities = (plan?.fields.priorities ?? []).flatMap((id) => {
    const task = byId.get(id);
    return task ? [task] : [];
  });
  const prioritiesDone = priorities.filter((task) => task.fields.state === "done").length;
  const openTasks = tasks.filter(isOpenTask).length;
  const habitsDone = new Set(logs.filter((log) => log.fields.result === "done").map((log) => log.fields.habit)).size;
  const energy = ENERGY.find((each) => each.value === checkIn?.fields.energy)?.label;
  return (
    <WidgetCard title={block.params.on === localDay() ? BLOCK_NAME.day_brief : `The day of ${block.params.on}`} meta={energy ? `Energy: ${energy}` : "No check-in yet"}>
      <p className="flex items-baseline gap-2">
        <span className="text-heading text-ink tabular-nums">{`${String(prioritiesDone)}/${String(priorities.length || MAX_PRIORITIES)}`}</span>
        <span className="text-label text-ink-3">priorities done</span>
      </p>
      <dl className="flex flex-col text-label">
        {[
          { term: "Open tasks", value: String(openTasks) },
          { term: "Habits", value: `${String(habitsDone)}/${String(habits.length)}` },
          { term: "Tracks", value: String(tracks.length) },
        ].map((row) => (
          <div key={row.term} className="flex items-center justify-between gap-3 border-t border-line py-2.5">
            <dt className="text-ink-3">{row.term}</dt>
            <dd className="text-ink tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      {priorities.length > 0 ? <TaskLines tasks={priorities} showSpace label="Today’s priorities" /> : <Quiet>No priorities pinned yet. Pin up to three.</Quiet>}
      <div className="flex flex-wrap gap-2">
        {(["today", "learn", "lockdown"] as const).map((room) => (
          <ChipButton
            key={room}
            variant="line"
            onClick={() => {
              go(room);
            }}
          >
            {ROOM_WORD[room]}
          </ChipButton>
        ))}
      </div>
    </WidgetCard>
  );
}

function CheckInCard({ block }: { block: BlockOf<"check_in_card"> }) {
  const commit = useCommit();
  const checkIn = ofKind(useHydrated(block), "check_in")[0];
  const on = block.params.on;
  const energy = checkIn?.fields.energy;
  const mood = checkIn?.fields.mood ?? null;
  const setEnergy = (value: string) => {
    if (!isEnergy(value) || value === energy) return;
    const label = ENERGY.find((each) => each.value === value)?.label ?? value;
    void commit(`Energy: ${label}`, checkIn ? edit(checkIn, { energy: value }) : create("check_in", null, { on, energy: value, mood: null }));
  };
  const setMood = (value: number) => {
    if (value === mood) return;
    void commit(`Mood: ${String(value)} of 5`, checkIn ? edit(checkIn, { mood: value }) : create("check_in", null, { on, energy: "normal", mood: value }));
  };
  return (
    <WidgetCard title={on === localDay() ? "How are you today?" : `Check-in for ${on}`} meta={checkIn ? "Saved. Change it any time today." : "Two taps. Liber plans around it."}>
      <div className="flex flex-col gap-1.5">
        <p className="text-caption text-ink-3">Energy</p>
        <Segmented label="Energy" value={energy ?? ""} options={ENERGY} onValueChange={setEnergy} className="w-full" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-caption text-ink-3">Mood</p>
        <div role="group" aria-label="Mood, 1 to 5" className="flex flex-wrap gap-1.5">
          {MOODS.map((value) => (
            <ChipButton
              key={value}
              aria-pressed={mood === value}
              aria-label={`Mood ${String(value)} of 5`}
              onClick={() => {
                setMood(value);
              }}
              className="min-w-11 justify-center"
            >
              <span className="tabular-nums">{value}</span>
            </ChipButton>
          ))}
        </div>
      </div>
    </WidgetCard>
  );
}

function HabitRhythm({ block }: { block: BlockOf<"habit_rhythm"> }) {
  const commit = useCommit();
  const habit = ofKind(useHydrated(block), "habit")[0];
  const logs = useItems("habit_log").filter((log) => log.fields.habit === block.params.habit);
  if (!habit) {
    return (
      <WidgetCard title={BLOCK_NAME.habit_rhythm}>
        <Quiet>This habit is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const days = lastDays(7);
  const today = localDay();
  const resultOn = (day: string) => logs.find((log) => log.fields.on === day)?.fields.result;
  const hits = days.filter((day) => resultOn(day) === "done").length;
  const doneToday = resultOn(today) === "done";
  const building = habit.fields.direction === "build";
  const verb = building ? "Done today" : "Held today";
  return (
    <WidgetCard title={habit.fields.title} meta={`${String(hits)} of ${String(habit.fields.perWeek)}/wk this week`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ol aria-label="The last 7 days" className="flex items-center gap-1.5">
          {days.map((day) => {
            const result = resultOn(day);
            const words = result === "done" ? "done" : result === "slipped" ? "slipped" : result === "skipped" ? "skipped" : "open";
            return (
              <li key={day} title={`${day}: ${words}`} className="grid size-4 place-items-center">
                <span className="sr-only">{`${day}: ${words}`}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "block size-3 rounded-full",
                    result === "done" ? "bg-positive" : result === "slipped" ? "bg-ink-4" : "border border-control-line",
                    day === today && "ring-1 ring-line-2 ring-offset-1 ring-offset-raised",
                  )}
                />
              </li>
            );
          })}
        </ol>
        {doneToday ? (
          <p className="flex items-center gap-1.5 text-label text-positive-text">
            <CheckCircleIcon size={16} filled />
            {verb}
          </p>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            icon={<CheckIcon />}
            onClick={() => {
              void commit(`${verb}: ${habit.fields.title}`, create("habit_log", habit.spaceId, { habit: habit.id, on: today, result: "done" }));
            }}
          >
            {verb}
          </Button>
        )}
      </div>
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Learn                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------ */

const PHASE_WORDS: Readonly<Record<Item<"skill_track">["fields"]["phase"], string>> = {
  diagnosing: "Diagnosing",
  learning: "Learning",
  assessing: "Assessing",
  complete: "Complete",
  parked: "Parked",
};

function SkillGraph({ block }: { block: BlockOf<"skill_graph"> }) {
  const { ask, openTrack } = useShell();
  const items = useHydrated(block);
  const track = ofKind(items, "skill_track")[0];
  if (!track) {
    return (
      <WidgetCard title={BLOCK_NAME.skill_graph}>
        <Quiet>This track is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const { graph, goal, phase } = track.fields;
  const mastery = deriveMastery(graph, ofKind(items, "attempt"), nowInstant());
  const levelOf = (id: SubskillId) => mastery.get(id)?.level ?? 0;
  const n = graph.subskills.length;
  const held = graph.subskills.filter((subskill) => levelOf(subskill.id) >= 3).length;
  const overall = n === 0 ? 0 : Math.round((graph.subskills.reduce((sum, subskill) => sum + levelOf(subskill.id), 0) / (n * 5)) * 100);
  const ready = frontier(graph, mastery);
  const names = new Map(graph.subskills.map((subskill) => [subskill.id, subskill.name]));
  return (
    <WidgetCard
      title={goal}
      lead={<Ring value={overall} size="lg" label={`${String(overall)}% mastered`} />}
      meta={
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          <Tag tone={phase === "learning" || phase === "diagnosing" ? "accent" : "plain"}>{PHASE_WORDS[phase]}</Tag>
          <span>{`${String(overall)}% · ${String(held)} of ${String(n)} held`}</span>
        </span>
      }
      action={
        <Jump
          label="Learn"
          onClick={() => {
            openTrack(track.id);
          }}
        />
      }
    >
      {ready.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-caption text-ink-3">Ready to drill</p>
          <div className="flex flex-wrap gap-1.5">
            {ready.slice(0, 6).map((id) => {
              const name = names.get(id) ?? id;
              return (
                <ChipButton
                  key={id}
                  onClick={() => {
                    ask(`Drill me on ${name} for my "${goal}" track. One sharp question at a time.`);
                  }}
                  className="max-w-full"
                >
                  <span className="truncate">{name}</span>
                </ChipButton>
              );
            })}
          </div>
        </div>
      ) : (
        <Quiet>{held === n && n > 0 ? "Every subskill is held. Time for the proof." : "No subskill is ready yet."}</Quiet>
      )}
    </WidgetCard>
  );
}

function SocraticDrill({ block }: { block: BlockOf<"socratic_drill"> }) {
  const { ask } = useShell();
  const items = useHydrated(block);
  const track = ofKind(items, "skill_track")[0];
  const attempts = ofKind(items, "attempt").length;
  const [answer, setAnswer] = useState("");
  const [sent, setSent] = useState(false);
  const { question, subskill } = block.params;
  const name = track?.fields.graph.subskills.find((each) => each.id === subskill)?.name ?? valueWords(subskill);
  const goal = track?.fields.goal ?? "this";
  const attempt = answer.trim();
  return (
    <div className="arrive @container">
      <div className="rounded-sm border border-line bg-raised">
        <div className="flex flex-col gap-3.5 px-3.5 py-3.5">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tag tone="accent">{name}</Tag>
              {attempts > 0 ? <span className="text-caption text-ink-3 tabular-nums">{`${plural(attempts, "attempt")} so far`}</span> : null}
            </div>
            <h3 className="text-section text-pretty wrap-break-word text-ink">{question}</h3>
          </div>
          {sent ? (
            <p className="flex items-center gap-1.5 text-label text-ink-3">
              <CheckCircleIcon size={14} />
              Sent to Liber for grading.
            </p>
          ) : (
            <form
              aria-label="Your attempt"
              className="flex flex-col gap-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                if (!attempt) return;
                setSent(true);
                ask(`My attempt at "${question}" (${name}, "${goal}" track):\n\n${attempt}\n\nGrade it honestly, show me the gap, and log the attempt.`);
              }}
            >
              <Textarea
                label="Your answer"
                hideLabel
                autoGrow
                rows={3}
                placeholder="Explain it in your own words"
                value={answer}
                onChange={(event) => {
                  setAnswer(event.target.value);
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={!attempt}>
                  Submit attempt
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    ask(`Give me one hint for "${question}" on my "${goal}" track. Not the answer.`);
                  }}
                >
                  Hint
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function Diagnostic({ block }: { block: BlockOf<"diagnostic"> }) {
  const { ask } = useShell();
  const track = useItem(block.params.track);
  const goal = track?.kind === "skill_track" ? track.fields.goal : "my";
  const questions = block.params.questions;
  return (
    <WidgetCard title={BLOCK_NAME.diagnostic} meta={`${plural(questions.length, "question")} · finds where you stand`}>
      <ol aria-label="Questions" className="flex flex-col">
        {questions.map((question, index) => (
          <li key={question} className="flex items-start gap-3 border-t border-line py-2.5">
            <span className="w-4 shrink-0 text-label text-ink-3 tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1 text-label text-pretty text-ink">{question}</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                ask(`Diagnostic for my "${goal}" track. Ask me this and wait for my answer: ${question}`);
              }}
              className="-my-1 shrink-0"
            >
              Answer
            </Button>
          </li>
        ))}
      </ol>
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            ask(`Run the diagnostic for my "${goal}" track one question at a time, starting with: ${questions[0]}`);
          }}
        >
          Answer in chat
        </Button>
      </div>
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Authored                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Bare hairline pills straight on the chat canvas: the prompt as a quiet line, then one row per choice. */
function ActionChoices({ block }: { block: BlockOf<"action_choices"> }) {
  const { ask } = useShell();
  const [picked, setPicked] = useState<string | null>(null);
  const prompt = useId();
  return (
    <div className="arrive flex flex-col gap-2">
      <p id={prompt} className="text-label text-pretty text-ink-3">
        {block.params.prompt}
      </p>
      <ul aria-labelledby={prompt} className="flex flex-col items-start gap-1.5">
        {block.params.choices.map((choice) => {
          const chosen = picked === choice.label;
          return (
            <li key={choice.label} className="max-w-full">
              <ChipButton
                variant="line"
                aria-pressed={chosen}
                title={choice.detail ?? undefined}
                disabled={picked !== null && !chosen}
                onClick={() => {
                  if (picked !== null) return;
                  setPicked(choice.label);
                  ask(choice.reply);
                }}
                className="max-w-full"
              >
                <span className="truncate">{choice.label}</span>
              </ChipButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LockdownCard({ block }: { block: BlockOf<"lockdown_card"> }) {
  const { go } = useShell();
  const status = useLockdownStatus();
  const tighten = useTighten();
  const [armed, setArmed] = useState(false);
  const { preset: presetId, minutes, why } = block.params;
  const preset = PRESETS.find((each) => each.id === presetId) ?? PRESETS[0];
  const locked = status !== "pc_offline" && status.lock.state === "locked" ? status.lock : null;
  const open = (
    <Jump
      label="Lockdown"
      onClick={() => {
        go("lockdown");
      }}
    />
  );
  if (locked) {
    return (
      <WidgetCard title={`${presetName(locked.preset)} is on`} lead={<LockdownIcon size={18} />} meta={`Until ${hhmm(instantMs(locked.until))}`} action={open}>
        {locked.why ? <p className="text-label text-pretty text-ink-2">{locked.why}</p> : null}
      </WidgetCard>
    );
  }
  return (
    <WidgetCard title={preset ? preset.name : presetName(presetId)} lead={<LockdownIcon size={18} />} meta={durationWords(minutes)} action={open}>
      {why ? <p className="text-body-sm text-pretty text-ink">{why}</p> : null}
      {preset ? <p className="text-caption text-pretty text-ink-3">{preset.line}</p> : null}
      {status === "pc_offline" ? <p className="text-caption text-ink-3">Your PC is offline. The lock waits until it reconnects.</p> : null}
      <div>
        <Button
          variant="primary"
          size="sm"
          icon={<LockdownIcon />}
          loading={tighten.busy}
          disabled={armed || !preset}
          onClick={() => {
            if (!preset) return;
            void tighten.run(startEdits(preset, untilFrom(Date.now(), minutes), why), `Locked in until ${hhmm(Date.now() + minutes * 60_000)}.`).then((result) => {
              if (result !== "failed") setArmed(true);
            });
          }}
        >
          {armed ? "Locked in" : "Lock in"}
        </Button>
      </div>
    </WidgetCard>
  );
}

function FirstStep({ block }: { block: BlockOf<"first_step"> }) {
  const tighten = useTighten();
  const [done, setDone] = useState(false);
  const { goal, step, minutes } = block.params;
  const focus = PRESETS.find((each) => each.id === "focus");
  return (
    <WidgetCard title={step} meta={goal} lead={<Tag>{`${String(minutes)} min`}</Tag>}>
      <div className="flex flex-wrap items-center gap-2">
        {focus && !done ? (
          <Button
            variant="primary"
            size="sm"
            icon={<LockdownIcon />}
            loading={tighten.busy}
            onClick={() => {
              void tighten.run(startEdits(focus, untilFrom(Date.now(), minutes), step), `Focus on until ${hhmm(Date.now() + minutes * 60_000)}.`);
            }}
          >
            Start focus
          </Button>
        ) : null}
        <Button
          variant={done ? "ghost" : "secondary"}
          size="sm"
          icon={done ? <CheckCircleIcon filled /> : <CheckIcon />}
          aria-pressed={done}
          onClick={() => {
            setDone(!done);
          }}
        >
          {done ? "Done" : "Mark done"}
        </Button>
      </div>
    </WidgetCard>
  );
}

function Comparison({ block }: { block: BlockOf<"comparison"> }) {
  const { ask } = useShell();
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <WidgetCard title={block.params.title} meta={plural(block.params.options.length, "option")}>
      <ul aria-label="Options" className="grid grid-cols-2 gap-x-5 @max-popover-md:grid-cols-1">
        {block.params.options.map((option) => (
          <li key={option.name} className="flex min-w-0 flex-col gap-2 border-t border-line pt-3 pb-1">
            <p className="flex items-center gap-1.5 text-label text-pretty text-ink">
              {option.name}
              {picked === option.name ? <CheckIcon size={13} label="Picked" /> : null}
            </p>
            {option.points.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {option.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-label text-pretty text-ink-2">
                    <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-ink-4" />
                    <span className="min-w-0">{point}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-auto">
              <Button
                variant="ghost"
                size="xs"
                disabled={picked !== null}
                onClick={() => {
                  setPicked(option.name);
                  ask(`Let's go with ${option.name}.`);
                }}
                className="-ms-2"
              >
                {picked === option.name ? "Picked" : `Pick ${option.name}`}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </WidgetCard>
  );
}

/** Longest-path layers, a cycle broken where it is met, then each layer ordered by where its parents sit. */
function layerNodes(nodes: readonly { readonly id: string }[], links: readonly (readonly [string, string])[]): readonly (readonly string[])[] {
  const ids = [...new Set(nodes.map((node) => node.id))];
  const known = new Set(ids);
  const edges = links.filter(([from, to]) => known.has(from) && known.has(to) && from !== to);
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const [, to] of edges) indegree.set(to, (indegree.get(to) ?? 0) + 1);
  const layer = new Map<string, number>();
  const ready = ids.filter((id) => indegree.get(id) === 0);
  for (const id of ready) layer.set(id, 0);
  while (ready.length > 0) {
    const id = ready.shift() as string;
    for (const [from, to] of edges) {
      if (from !== id) continue;
      layer.set(to, Math.max(layer.get(to) ?? 0, (layer.get(id) ?? 0) + 1));
      const left = (indegree.get(to) ?? 0) - 1;
      indegree.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  for (const id of ids) {
    if (layer.has(id)) continue;
    const parents = edges.filter(([, to]) => to === id).flatMap(([from]) => (layer.has(from) ? [layer.get(from) as number] : []));
    layer.set(id, parents.length > 0 ? Math.max(...parents) + 1 : 0);
  }
  const depth = Math.max(0, ...layer.values());
  const rows: string[][] = Array.from({ length: depth + 1 }, () => []);
  for (const id of ids) rows[layer.get(id) ?? 0]?.push(id);
  const place = new Map<string, number>();
  return rows
    .filter((row) => row.length > 0)
    .map((row) => {
      const weight = (id: string) => {
        const parents = edges.filter(([from, to]) => to === id && place.has(from)).map(([from]) => place.get(from) as number);
        return parents.length > 0 ? parents.reduce((sum, at) => sum + at, 0) / parents.length : Number.POSITIVE_INFINITY;
      };
      const ordered = row.toSorted((a, b) => weight(a) - weight(b));
      ordered.forEach((id, index) => place.set(id, index - (ordered.length - 1) / 2));
      return ordered;
    });
}

interface DrawnEdge {
  readonly key: string;
  readonly d: string;
}

/** A directed graph: nodes as hairline chips in layers, edges as curves with arrowheads, measured from the chips themselves. */
function ConceptDiagram({ block }: { block: BlockOf<"concept_diagram"> }) {
  const { nodes, links, title } = block.params;
  const rows = layerNodes(nodes, links);
  const labels = new Map(nodes.map((node) => [node.id, node.label]));
  const box = useRef<HTMLDivElement>(null);
  const head = useId();
  const [drawn, setDrawn] = useState<{ readonly w: number; readonly h: number; readonly edges: readonly DrawnEdge[] } | null>(null);
  // Re-measure when the drawing changes shape; a resize re-measures on its own.
  const shape = JSON.stringify({ rows, links });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const origin = el.getBoundingClientRect();
      const at = new Map<string, DOMRect>();
      for (const node of el.querySelectorAll<HTMLElement>("[data-node]")) at.set(node.dataset.node ?? "", node.getBoundingClientRect());
      const edges: DrawnEdge[] = [];
      for (const [from, to] of (JSON.parse(shape) as { links: [string, string][] }).links) {
        const a = at.get(from);
        const b = at.get(to);
        if (!a || !b || from === to) continue;
        const down = b.top >= a.bottom;
        const sx = a.left + a.width / 2 - origin.left;
        const sy = (down ? a.bottom : a.top) - origin.top;
        const ex = b.left + b.width / 2 - origin.left;
        const ey = (down ? b.top - 3 : b.bottom + 3) - origin.top;
        const bend = (ey - sy) / 2;
        edges.push({ key: `${from}>${to}`, d: `M${sx.toFixed(1)} ${sy.toFixed(1)} C${sx.toFixed(1)} ${(sy + bend).toFixed(1)} ${ex.toFixed(1)} ${(ey - bend).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}` });
      }
      setDrawn({ w: origin.width, h: origin.height, edges });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [shape]);

  return (
    <WidgetCard title={title ?? BLOCK_NAME.concept_diagram} meta={`${plural(nodes.length, "idea")} · ${plural(links.length, "link")}`}>
      <div className="border-t border-line px-1 pt-5 pb-2">
        <figure ref={box} aria-label={title ?? "Concept map"} className="relative flex flex-col gap-y-8">
          {drawn ? (
            <svg aria-hidden="true" width={drawn.w} height={drawn.h} className="pointer-events-none absolute inset-0 overflow-visible">
              <defs>
                <marker id={head} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={8} markerHeight={8} markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M0.5 0.75 L7.5 4 L0.5 7.25 Z" className="fill-ink-3" />
                </marker>
              </defs>
              {drawn.edges.map((edge) => (
                <path key={edge.key} d={edge.d} strokeWidth={1.25} markerEnd={`url(#${head})`} className="fill-none stroke-ink-4" />
              ))}
            </svg>
          ) : null}
          {rows.map((row) => (
            <div key={row.join("|")} className="relative flex flex-wrap justify-center gap-x-3 gap-y-2">
              {row.map((id) => (
                <span key={id} data-node={id} className="max-w-48 rounded-2xs bg-raised px-2.5 py-1.5 text-center text-label text-pretty text-ink border border-line">
                  {labels.get(id) ?? id}
                </span>
              ))}
            </div>
          ))}
          <figcaption className="sr-only">{links.map(([from, to]) => `${labels.get(from) ?? from} leads to ${labels.get(to) ?? to}`).join(". ")}</figcaption>
        </figure>
      </div>
    </WidgetCard>
  );
}

function DraftReply({ block }: { block: BlockOf<"draft_reply"> }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1600);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);
  return (
    <WidgetCard
      title={BLOCK_NAME.draft_reply}
      meta="A draft only. Nothing sends it."
      action={
        <Button
          variant="ghost"
          size="xs"
          icon={copied ? <CheckIcon /> : <CopyIcon />}
          onClick={() => {
            void navigator.clipboard
              .writeText(block.params.text)
              .then(() => {
                setCopied(true);
              })
              .catch(() => {
                toast("Copy failed. Select it and copy by hand.");
              });
          }}
        >
          {copied ? "Copied" : "Copy draft"}
        </Button>
      }
    >
      <p className="border-t border-line pt-3 text-body-sm leading-relaxed text-pretty whitespace-pre-line text-ink">{block.params.text}</p>
    </WidgetCard>
  );
}

function MetricChart({ block }: { block: BlockOf<"metric_chart"> }) {
  const store = useLiberty();
  const { metric, days } = block.params;
  const series = useMetric(store, metric, days);
  const values = series?.points.map((point) => point.value ?? 0) ?? [];
  const top = Math.max(1, ...values);
  const latest = series?.points.findLast((point) => point.value !== null)?.value ?? null;
  return (
    <WidgetCard
      title={`${BLOCK_NAME.metric_chart}: ${valueWords(metric)}`}
      meta={series ? `Last ${String(days)} days · ${String(series.missingDays)} missing` : "Reading the numbers"}
      action={latest !== null ? <span className="text-subtitle text-ink tabular-nums">{valueWords(latest)}</span> : null}
    >
      <DotMatrix label={`${valueWords(metric)}, last ${String(days)} days`} values={values.map((value) => (value / top) * 7)} rows={7} />
    </WidgetCard>
  );
}

function useMetric(store: LibertyStore, metric: BlockOf<"metric_chart">["params"]["metric"], days: number): MetricSeries | null {
  const [series, setSeries] = useState<MetricSeries | null>(null);
  useEffect(() => {
    let live = true;
    void store
      .metric(metric, days)
      .then((next) => {
        if (live) setSeries(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store, metric, days]);
  return series;
}

function WeeklyReview({ block }: { block: BlockOf<"weekly_review"> }) {
  const { ask } = useShell();
  return (
    <WidgetCard title={BLOCK_NAME.weekly_review} meta={`The week of ${block.params.weekOf}`}>
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            ask(`Walk me through my weekly review for the week of ${block.params.weekOf}: what moved, what slipped, and the three things that matter next week.`);
          }}
        >
          Review it with Liber
        </Button>
      </div>
    </WidgetCard>
  );
}

function MirrorCard({ title, line }: { title: string; line: string }) {
  const { go } = useShell();
  return (
    <WidgetCard
      title={title}
      meta={line}
      action={
        <Jump
          label="Inbox"
          onClick={() => {
            go("inbox");
          }}
        />
      }
    />
  );
}

function MirrorFeed({ block }: { block: BlockOf<"mirror_feed"> }) {
  const space = ofKind(useHydrated(block), "space")[0];
  return <MirrorCard title={space ? `Signals for ${space.fields.name}` : BLOCK_NAME.mirror_feed} line="Cards from your connected sources, sealed until you pull one in." />;
}

/** One core block, drawn as its live widget. */
export function CoreBlockWidget({ block }: { block: CoreBlock }) {
  switch (block.type) {
    case "space_overview":
      return <SpaceOverview block={block} />;
    case "priority_stack":
      return <PriorityStack block={block} />;
    case "task_board":
      return <TaskBoard block={block} />;
    case "task_list":
    case "micro_task":
      return <TaskListWidget block={block} />;
    case "roadmap":
      return <Roadmap block={block} />;
    case "decision":
      return <Decision block={block} />;
    case "people_notes":
      return <PeopleNotes block={block} />;
    case "day_timeline":
      return <DayTimeline block={block} />;
    case "day_brief":
      return <DayBrief block={block} />;
    case "check_in_card":
      return <CheckInCard block={block} />;
    case "habit_rhythm":
      return <HabitRhythm block={block} />;
    case "skill_graph":
      return <SkillGraph block={block} />;
    case "socratic_drill":
      return <SocraticDrill block={block} />;
    case "diagnostic":
      return <Diagnostic block={block} />;
    case "action_choices":
      return <ActionChoices block={block} />;
    case "lockdown_card":
      return <LockdownCard block={block} />;
    case "first_step":
      return <FirstStep block={block} />;
    case "comparison":
      return <Comparison block={block} />;
    case "concept_diagram":
      return <ConceptDiagram block={block} />;
    case "draft_reply":
      return <DraftReply block={block} />;
    case "metric_chart":
      return <MetricChart block={block} />;
    case "weekly_review":
      return <WeeklyReview block={block} />;
    case "mirror_feed":
      return <MirrorFeed block={block} />;
    case "mirror_ref":
      return <MirrorCard title={BLOCK_NAME.mirror_ref} line="A card from your inbox, sealed until you pull it in." />;
  }
}
