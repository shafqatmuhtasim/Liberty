import { useItems } from "@liberty/client";
import { Button, ChevronDownIcon, NavItem, Popover, PlusRow, Row, Rows } from "@liberty/ds";
import { archive } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Tally } from "../shell/parts";
import { ProposalView, useProposalFeed } from "../shell/proposals";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "../shell/tasks";
import type { Task } from "../shell/tasks";
import { MAX_PRIORITIES, usePlan } from "../shell/day-plan";
import { HabitsSection } from "./habits";
import { Heading, ON_HEADING } from "./heading";
import { Schedule } from "./schedule";

const PICK_THREE = "Pick my three priorities for today from my open tasks. Weigh my energy check-in and anything due, then pin them for me.";

/** The pinned tasks as rows and, while fewer than three are pinned, one plain row that offers to fill the rest. */
function Priorities() {
  const { pinned, toggle } = usePlan();
  const { ask } = useShell();
  const all = useItems("task");
  const tasks = pinned.map((id) => all.find((task) => task.id === id)).filter((task): task is Task => task !== undefined);
  const done = tasks.filter((task) => task.fields.state === "done").length;
  return (
    <section aria-label="Priorities">
      <Heading title="Priorities">
        {tasks.length > 0 ? (
          <Tally>
            {done} of {tasks.length}
          </Tally>
        ) : null}
      </Heading>
      <Rows label="Today’s priorities">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            pinned
            onPin={() => {
              toggle(task);
            }}
          />
        ))}
        {tasks.length < MAX_PRIORITIES ? (
          <PlusRow
            label="Pick with Liber"
            onPress={() => {
              ask(PICK_THREE);
            }}
          />
        ) : null}
      </Rows>
    </section>
  );
}

const ALL = "all";
const LOOSE = "loose";

interface FilterOption {
  readonly value: string;
  readonly label: string;
  readonly count: number;
}

/**
 * Which Space the tasks come from, as a quiet word with a caret. It shows when the heading is hovered or focused, all
 * the time on a touch screen, and stays while a Space is chosen, so a filter is never hidden.
 */
function SpaceFilter({ scope, options, onChange }: { scope: string; options: readonly FilterOption[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === scope);
  return (
    <Popover
      label="Filter tasks by Space"
      size="sm"
      align="end"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant={scope === ALL ? "text" : "plain"}
          size="xs"
          aria-label={`Filter tasks by Space: ${current?.label ?? "All Spaces"}`}
          className={scope === ALL ? ON_HEADING : undefined}
        >
          {current?.label ?? "All Spaces"}
          <ChevronDownIcon size={14} />
        </Button>
      }
    >
      <Popover.Header title="Tasks from" />
      <div role="group" aria-label="Spaces" className="flex flex-col">
        {options.map((option) => (
          <NavItem
            key={option.value}
            label={option.label}
            trailing={String(option.count)}
            pressed={option.value === scope}
            onClick={() => {
              onChange(option.value);
              setOpen(false);
            }}
          />
        ))}
      </div>
    </Popover>
  );
}

/** Every live task not pinned above, as rows: the open ones, then the done ones muted. A quiet Space filter sits in the heading. */
function Tasks() {
  const commit = useCommit();
  const { pinned, toggle } = usePlan();
  const spaces = useItems("space");
  const tasks = useItems("task")
    .filter((task) => task.fields.state !== "dropped" && !pinned.includes(task.id))
    .toSorted(byOpenThenId);
  const [filter, setFilter] = useState<string>(ALL);
  const space = spaces.find((each) => each.id === filter);
  const loose = tasks.some((task) => task.spaceId === null);
  const scope = space || (filter === LOOSE && loose) ? filter : ALL;
  const inScope = (task: Task) => (scope === ALL ? true : scope === LOOSE ? task.spaceId === null : task.spaceId === scope);
  const visible = tasks.filter(inScope);
  const openIn = (keep: (task: Task) => boolean) => tasks.filter((task) => isOpen(task) && keep(task)).length;
  const finished = visible.filter((task) => task.fields.state === "done");

  const options: readonly FilterOption[] = [
    { value: ALL, label: "All Spaces", count: openIn(() => true) },
    ...spaces.map((each) => ({ value: each.id, label: each.fields.name, count: openIn((task) => task.spaceId === each.id) })),
    ...(loose ? [{ value: LOOSE, label: "No Space", count: openIn((task) => task.spaceId === null) }] : []),
  ];

  const clear = () => {
    const [first, ...rest] = finished.map((task) => archive(task));
    if (first) void commit(`Cleared ${String(rest.length + 1)} done`, first, ...rest);
  };

  return (
    <section aria-label="Tasks">
      <Heading title="Tasks">
        <span className="flex items-center gap-4">
          {options.length > 2 ? <SpaceFilter scope={scope} options={options} onChange={setFilter} /> : null}
          {finished.length > 0 ? (
            <Button variant="text" size="xs" className="-me-2.5" onClick={clear}>
              Clear done
            </Button>
          ) : null}
        </span>
      </Heading>
      <Rows label="Tasks">
        {visible.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            showSpace={scope === ALL}
            sizable
            onPin={() => {
              toggle(task);
            }}
          />
        ))}
        {visible.length === 0 && scope !== ALL ? <Row dimmed title="Nothing open in this Space." /> : null}
        <TaskAdd spaceId={space ? space.id : null} sizable placeholder={space ? `Add a task to ${space.fields.name}` : "Add a task"} />
      </Rows>
    </section>
  );
}

/** What Liber asked about, answered right here. Nothing at all when nothing waits. */
function Suggestions() {
  const proposals = useProposalFeed();
  if (proposals.length === 0) return null;
  return (
    <section aria-label="Suggestions">
      <Heading title="Suggestions">
        <Tally>{proposals.length}</Tally>
      </Heading>
      <div className="flex flex-col gap-2.5 pt-1">
        {proposals.map((proposal) => (
          <ProposalView key={proposal.id} proposal={proposal} />
        ))}
      </div>
    </section>
  );
}

/** Today on one canvas: priorities and tasks on the left; what Liber asks, habits and the hours on the right. */
export function CommandCenter() {
  return (
    <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start gap-x-16 gap-y-9 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-9">
        <Priorities />
        <Tasks />
      </div>
      <div className="flex min-w-0 flex-col gap-9">
        <Suggestions />
        <HabitsSection />
        <Schedule />
      </div>
    </div>
  );
}
