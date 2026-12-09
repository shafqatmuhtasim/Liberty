import { Button, Card, Field, IconButton, Segmented, Select, cn } from "@liberty/ds";
import { archive, create, edit } from "@liberty/domain";
import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  BroomIcon,
  CheckIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  CircleHalfIcon,
  HourglassSimpleIcon,
  KanbanIcon,
  ListBulletsIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RocketLaunchIcon,
  ShieldWarningIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { ModuleBlockSlot } from "../shell/modules";
import { Tag } from "../shell/parts";
import { TaskAdd, TaskRow } from "../shell/tasks";
import { localDay } from "../shell/time";
import type { Space, Task, TaskState } from "./model";
import type { ReleaseChecklist } from "./model";
import { byWork, plural } from "./model";
import { Count, Panel, PanelEmpty } from "./parts";

type View = "list" | "board" | "release";
type Filter = "all" | "open" | "doing" | "micro" | "done";

const FILTERS: readonly { readonly id: Filter; readonly label: string; readonly keep: (task: Task) => boolean }[] = [
  { id: "all", label: "All tasks", keep: () => true },
  { id: "open", label: "Open", keep: (task) => task.fields.state === "todo" || task.fields.state === "doing" },
  { id: "doing", label: "In progress", keep: (task) => task.fields.state === "doing" },
  { id: "micro", label: "Small tasks", keep: (task) => task.fields.size === "micro" },
  { id: "done", label: "Done", keep: (task) => task.fields.state === "done" },
];

const isFilter = (id: string): id is Filter => FILTERS.some((each) => each.id === id);

const viewOption = (value: View, label: string, icon: ReactNode) => ({
  value,
  ariaLabel: label,
  label: (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-grid">
        {icon}
      </span>
      {label}
    </span>
  ),
});

const LIST_VIEW = viewOption("list", "List", <ListBulletsIcon size={14} />);
const BOARD_VIEW = viewOption("board", "Board", <KanbanIcon size={14} />);
const RELEASE_VIEW = viewOption("release", "Release", <RocketLaunchIcon size={14} />);

interface Lane {
  readonly state: Exclude<TaskState, "dropped">;
  readonly title: string;
  readonly icon: ReactNode;
  readonly empty: string;
}

const LANES: readonly Lane[] = [
  { state: "doing", title: "In progress", icon: <CircleHalfIcon size={16} weight="fill" />, empty: "No active tasks." },
  { state: "todo", title: "To do", icon: <CircleDashedIcon size={16} />, empty: "No tasks queued." },
  { state: "done", title: "Done", icon: <CheckCircleIcon size={16} weight="fill" />, empty: "No completed tasks." },
];

/** The board reads left to right, the way work moves. */
const BOARD_ORDER: readonly Lane["state"][] = ["todo", "doing", "done"];

function dueWords(task: Task): { readonly words: string; readonly carried: boolean } | null {
  const { due, state } = task.fields;
  if (!due) return null;
  const carried = state !== "done" && due < localDay();
  return { words: carried ? `Carried from ${due}` : `Due ${due}`, carried };
}

/** One raised card on the board, with the one or two moves that make sense from where it is. */
function BoardCard({ task }: { task: Task }) {
  const commit = useCommit();
  const { title, state, size } = task.fields;
  const due = dueWords(task);
  const move = (next: TaskState, done: string) => {
    void commit(done, edit(task, { state: next }));
  };
  return (
    <li className="arrive">
      <Card padding="none">
        <div className="flex flex-col gap-2.5 px-3.5 pt-3 pb-2.5">
          <p className={cn("text-body-sm font-medium text-pretty wrap-break-word", state === "done" ? "text-ink-3 line-through decoration-line-2" : "text-ink")}>{title}</p>
          {due || size === "micro" || task.labels.title === "external" ? (
            <p className="flex flex-wrap items-center gap-1.5">
              {due ? <Tag tone={due.carried ? "attention" : "plain"}>{due.words}</Tag> : null}
              {size === "micro" ? <Tag icon={<HourglassSimpleIcon size={11} weight="fill" />}>Micro</Tag> : null}
              {task.labels.title === "external" ? <Tag icon={<ShieldWarningIcon size={11} />}>From outside</Tag> : null}
            </p>
          ) : null}
          <div className="-mx-1 flex items-center gap-1 border-t border-line pt-2">
            {state === "todo" ? (
              <>
                <Button variant="secondary" size="xs" icon={<PlayIcon weight="fill" />} onClick={() => move("doing", `Started “${title}”`)}>
                  Start
                </Button>
                <Button variant="ghost" size="xs" icon={<CheckIcon />} onClick={() => move("done", `Done: ${title}`)}>
                  Done
                </Button>
              </>
            ) : state === "doing" ? (
              <>
                <Button variant="primary" size="xs" icon={<CheckIcon />} onClick={() => move("done", `Done: ${title}`)}>
                  Finish
                </Button>
                <Button variant="ghost" size="xs" icon={<PauseIcon />} onClick={() => move("todo", `Paused “${title}”`)}>
                  Pause
                </Button>
              </>
            ) : (
              <Button variant="secondary" size="xs" icon={<ArrowCounterClockwiseIcon />} onClick={() => move("todo", `Reopened “${title}”`)}>
                Reopen
              </Button>
            )}
            <span className="flex-1" />
            <IconButton
              label={`Archive “${title}”`}
              icon={<ArchiveIcon />}
              onClick={() => {
                void commit(`Archived “${title}”`, archive(task));
              }}
            />
          </div>
        </div>
      </Card>
    </li>
  );
}

/** A quick-add at the foot of a column: the task starts life in that column's state. */
function LaneAdd({ space, lane }: { space: Space; lane: Lane }) {
  const commit = useCommit();
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        const title = text.trim();
        if (!title) return;
        setText("");
        void commit(`Added “${title}” to ${lane.title}`, create("task", space.id, { title, state: lane.state, size: "normal", due: null, parent: null }));
      }}
    >
      <Field
        label={`Add to ${lane.title}`}
        placeholder={`Add to ${lane.title.toLowerCase()}`}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-0 flex-1"
      />
      <IconButton type="submit" label={`Add to ${lane.title}`} icon={<PlusIcon />} disabled={!text.trim()} />
    </form>
  );
}

function Board({ space, tasks }: { space: Space; tasks: readonly Task[] }) {
  return (
    <div className="grid grid-cols-3 items-start gap-4 @max-split/horizon:grid-cols-1">
      {BOARD_ORDER.map((state) => {
        const lane = LANES.find((each) => each.state === state);
        if (!lane) return null;
        const cards = tasks.filter((task) => task.fields.state === state);
        return (
          <section key={state} aria-label={lane.title} className="min-w-0">
            <Card variant="inset" padding="none">
              <div className="flex flex-col gap-3 p-3">
                <div className="flex min-h-8 items-center gap-2 px-1.5">
                  <span aria-hidden="true" className={cn("inline-grid", state === "doing" ? "text-accent" : state === "done" ? "text-positive" : "text-ink-3")}>
                    {lane.icon}
                  </span>
                  <h2 className="text-body-sm font-medium text-ink">{lane.title}</h2>
                  <Count>{cards.length}</Count>
                </div>
                {cards.length > 0 ? (
                  <ul aria-label={`${lane.title} tasks`} className="flex flex-col gap-2">
                    {cards.map((task) => (
                      <BoardCard key={task.id} task={task} />
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-lg px-3 py-5 text-center text-label text-pretty text-ink-3 shadow-edge">{lane.empty}</p>
                )}
                <LaneAdd space={space} lane={lane} />
              </div>
            </Card>
          </section>
        );
      })}
    </div>
  );
}

function List({ space, tasks, filter }: { space: Space; tasks: readonly Task[]; filter: Filter }) {
  const lanes = LANES.filter((lane) => (filter === "open" ? lane.state !== "done" : filter === "doing" ? lane.state === "doing" : filter === "done" ? lane.state === "done" : true));
  return (
    <div className="flex flex-col gap-8">
      {lanes.map((lane) => {
        const rows = tasks.filter((task) => task.fields.state === lane.state);
        const hostsAdd = lane.state === "todo";
        if (rows.length === 0 && !hostsAdd && filter !== lane.state) return null;
        return (
          <Panel key={lane.state} title={lane.title} count={rows.length}>
            {rows.length > 0 ? (
              <ul aria-label={`${lane.title} tasks`} className="flex flex-col">
                {rows.map((task) => (
                  <TaskRow key={task.id} task={task} showSpace={false} sizable />
                ))}
              </ul>
            ) : (
              <PanelEmpty>{lane.empty}</PanelEmpty>
            )}
            {hostsAdd ? <TaskAdd spaceId={space.id} placeholder={`Add a task to ${space.fields.name}`} sizable /> : null}
          </Panel>
        );
      })}
    </div>
  );
}

/** The release module's live checklist, with Liber one press away for a readiness review. */
function Release({ space }: { space: Space }) {
  const { ask } = useShell();
  return (
    <Panel
      title="Release checklist"
      bare
      actions={
        <Button
          variant="ghost"
          size="xs"
          icon={<RocketLaunchIcon />}
          onClick={() => {
            ask(`Is ${space.fields.name} ready to release? Walk the release checklist with me: what is still unchecked, what is risky, and what must happen before I ship.`);
          }}
        >
          Review with Liber
        </Button>
      }
    >
      <ModuleBlockSlot moduleId="releases" blockId="checklist" space={space.id} params={{ spaceId: space.id }} live done="Checked off" />
    </Panel>
  );
}

/** Every task in the space, as a grouped list or a three-lane board, with the release checklist beside them when the space ships. */
export function TasksTab({ space, tasks, release }: { space: Space; tasks: readonly Task[]; release: ReleaseChecklist }) {
  const commit = useCommit();
  const [view, setView] = useState<View>("list");
  const [filter, setFilter] = useState<Filter>("open");
  const sorted = tasks.filter((task) => task.fields.state !== "dropped").toSorted(byWork);
  const keep = FILTERS.find((each) => each.id === filter)?.keep ?? (() => true);
  const shown = sorted.filter(keep);
  const done = sorted.filter((task) => task.fields.state === "done");
  const views = release.shown ? [LIST_VIEW, BOARD_VIEW, RELEASE_VIEW] : [LIST_VIEW, BOARD_VIEW];
  const current: View = view === "release" && !release.shown ? "list" : view;

  const clearDone = () => {
    const [first, ...rest] = done.map((task) => archive(task));
    if (first) void commit(`Cleared ${plural(done.length, "done task")}`, first, ...rest);
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <Segmented
          label="Task view"
          value={current}
          options={views}
          onValueChange={(value) => {
            setView(value === "board" || value === "release" ? value : "list");
          }}
        />
        <span className="flex-1" />
        {release.available && !release.shown ? (
          <Button
            variant="ghost"
            size="sm"
            icon={<RocketLaunchIcon />}
            onClick={() => {
              release.show();
              setView("release");
            }}
          >
            Release checklist
          </Button>
        ) : null}
        {current === "release" ? null : (
          <>
            <Button variant="ghost" size="sm" icon={<BroomIcon />} disabled={done.length === 0} onClick={clearDone}>
              Clear done
            </Button>
            <Select
              label="Show"
              size="sm"
              value={filter}
              options={FILTERS.map((each) => ({ value: each.id, label: `${each.label} · ${String(sorted.filter(each.keep).length)}` }))}
              onValueChange={(value) => {
                if (isFilter(value)) setFilter(value);
              }}
              className="w-44"
            />
          </>
        )}
      </div>
      {current === "release" ? <Release space={space} /> : current === "board" ? <Board space={space} tasks={shown} /> : <List space={space} tasks={shown} filter={filter} />}
    </div>
  );
}
