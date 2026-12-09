import { useItems } from "@liberty/client";
import { Button, Card, Dot, Pill, Ring, SpaceOrb, Tabs, TextShimmer, Tile } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import type { Item, SpaceId } from "@liberty/domain";
import { archive } from "@liberty/domain";
import { ArrowRightIcon, CheckCircleIcon, HourglassSimpleIcon, SparkleIcon, StackSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { ModuleBlockSlot } from "../shell/modules";
import { Empty, Tally } from "../shell/parts";
import { ProposalView, useProposalFeed } from "../shell/proposals";
import { orbOf } from "../shell/space-look";
import { agentName, useSystemStatus, workingAgents } from "../shell/system";
import type { AgentPresence } from "../shell/system";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "../shell/tasks";
import type { Task } from "../shell/tasks";
import { WorkbenchSection } from "../shell/workbench";
import { HabitsSection } from "./habits";
import { MAX_PRIORITIES, usePlan } from "./plan";

const PICK_THREE = "Pick my three priorities for today from my open tasks. Weigh my energy check-in and anything due, then pin them for me.";

function workingWords(agents: readonly AgentPresence[]): string {
  const [first] = agents;
  if (agents.length === 1 && first) return `${agentName(first.agent)} is working`;
  return `${String(agents.length)} coding agents are working`;
}

/** A calm strip across the top while a coding agent builds: who is at it, what they said last, and what to do meanwhile. */
function AgentsAtWork() {
  const working = workingAgents(useSystemStatus());
  if (working.length === 0) return null;
  return (
    <div role="status" className="arrive mb-7 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-raised px-4.5 py-3 shadow-raised">
      <span aria-hidden="true" className="inline-grid animate-breathe">
        <Dot variant="live" />
      </span>
      <p className="text-body-sm font-medium text-ink">
        <TextShimmer speed="calm">{workingWords(working)}</TextShimmer>
      </p>
      <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {working.map((agent) =>
          agent.summary ? (
            <li key={agent.agent} className="min-w-0 max-w-full truncate rounded-full bg-sunken px-2.5 py-0.5 text-caption text-ink-2 shadow-hairline">
              <span className="font-medium text-ink">{agentName(agent.agent)}</span> · {agent.summary}
            </li>
          ) : null,
        )}
      </ul>
      <span className="flex items-center gap-1.5 text-caption text-ink-3">
        <HourglassSimpleIcon size={13} aria-hidden="true" />
        Clear a small task meanwhile
      </span>
    </div>
  );
}

/** The one to three things today is for: a ring for how far along, the pinned rows, and open slots that say how to fill them. */
function FocusThree() {
  const { pinned, toggle } = usePlan();
  const { ask } = useShell();
  const all = useItems("task");
  const tasks = pinned.map((id) => all.find((task) => task.id === id)).filter((task): task is Task => task !== undefined);
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const share = tasks.length === 0 ? 0 : (done / tasks.length) * 100;
  const open = MAX_PRIORITIES - tasks.length;
  const line =
    tasks.length === 0
      ? "Nothing pinned yet. Today is for the few things you choose."
      : done === tasks.length
        ? "All of today’s three are done. Anything more is a bonus."
        : `${String(tasks.length - done)} to go. One at a time.`;
  return (
    <WorkbenchSection title="Focus three" description="Pin from the queue below with the pin on any task.">
      <Card padding="none" clip>
        <div className="flex items-center gap-4 border-b border-line px-4.5 py-4 max-sheet:px-3.5">
          <Ring value={share} size="lg" label="Today’s three, done" />
          <div className="min-w-0 flex-1">
            <p className="text-body-lg font-medium tracking-tight text-ink tabular-nums">
              {done} of {Math.max(tasks.length, MAX_PRIORITIES)} done
            </p>
            <p className="mt-0.5 text-label text-ink-3">{line}</p>
          </div>
          {tasks.length > 0 && open > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<SparkleIcon />}
              onClick={() => {
                ask(PICK_THREE);
              }}
            >
              Fill with Liber
            </Button>
          ) : null}
        </div>
        <ul aria-label="Today’s priorities" className="flex flex-col">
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
          {Array.from({ length: open }, (_, index) => (
            <li key={`slot-${String(index)}`} className="flex min-h-15 items-center gap-3.5 border-t border-line py-3 ps-4.5 pe-4 first:border-t-0 max-sheet:ps-3.5">
              <span aria-hidden="true" className="grid size-5.5 shrink-0 place-items-center rounded-full text-micro font-medium text-ink-3 shadow-hairline tabular-nums">
                {tasks.length + index + 1}
              </span>
              <span className="text-label text-ink-3">Open slot</span>
            </li>
          ))}
        </ul>
        {tasks.length === 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line bg-wash px-4.5 py-3.5 max-sheet:px-3.5">
            <p className="min-w-0 flex-1 text-label text-ink-2">Not sure which three? Liber weighs your energy, what’s due and what’s been waiting.</p>
            <Button
              variant="primary"
              size="sm"
              icon={<SparkleIcon />}
              onClick={() => {
                ask(PICK_THREE);
              }}
            >
              Ask Liber to pick today’s 3
            </Button>
          </div>
        ) : null}
      </Card>
    </WorkbenchSection>
  );
}

const LOOSE = "loose";

const GROUPS: readonly { readonly id: string; readonly title: string; readonly keep: (task: Task) => boolean }[] = [
  { id: "doing", title: "In progress", keep: (task) => task.fields.state === "doing" },
  { id: "todo", title: "Up next", keep: (task) => task.fields.state === "todo" },
  { id: "done", title: "Done", keep: (task) => task.fields.state === "done" },
];

/** Every live task not pinned above, by Space, grouped by where it stands. New tasks land in the Space you are looking at. */
function TaskQueue() {
  const commit = useCommit();
  const { pinned, toggle } = usePlan();
  const spaces = useItems("space");
  const tasks = useItems("task")
    .filter((task) => task.fields.state !== "dropped" && !pinned.includes(task.id))
    .toSorted(byOpenThenId);
  const [filter, setFilter] = useState<string>("all");
  const space = spaces.find((each) => each.id === filter);
  const loose = tasks.some((task) => task.spaceId === null);
  const scope = space || (filter === LOOSE && loose) ? filter : "all";
  const inScope = (task: Task) => (scope === "all" ? true : scope === LOOSE ? task.spaceId === null : task.spaceId === scope);
  const visible = tasks.filter(inScope);
  const openIn = (keep: (task: Task) => boolean) => tasks.filter((task) => isOpen(task) && keep(task)).length;
  const finished = visible.filter((task) => task.fields.state === "done");

  const items: TabItem[] = [
    { id: "all", label: "All", icon: <StackSimpleIcon />, count: openIn(() => true) },
    ...spaces.map((each) => ({ id: each.id, label: each.fields.name, icon: <SpaceOrb space={orbOf(each)} size="xs" />, count: openIn((task) => task.spaceId === each.id) })),
    ...(loose ? [{ id: LOOSE, label: "No Space", count: openIn((task) => task.spaceId === null) }] : []),
  ];

  const clear = () => {
    const [first, ...rest] = finished.map((task) => archive(task));
    if (first) void commit(`Cleared ${String(rest.length + 1)} done`, first, ...rest);
  };

  return (
    <WorkbenchSection
      title="Task queue"
      description="Open first, then done. The hourglass sends a small task to While you wait."
      actions={
        <>
          {finished.length > 0 ? (
            <Button variant="ghost" size="xs" onClick={clear}>
              Clear {finished.length} done
            </Button>
          ) : null}
          <Tally>{visible.filter(isOpen).length} open</Tally>
        </>
      }
    >
      <Card padding="none" clip>
        <div className="px-2.5 py-1.5">
          <Tabs label="Filter tasks by Space" variant="pill" items={items} value={scope} onValueChange={setFilter} />
        </div>
        {visible.length > 0 ? (
          GROUPS.map((group) => {
            const rows = visible.filter(group.keep);
            if (rows.length === 0) return null;
            return (
              <div key={group.id} className="border-t border-line">
                <p className="flex items-center justify-between gap-3 bg-wash px-4.5 py-1.5 text-caption font-medium text-ink-3 max-sheet:px-3.5">
                  <span>{group.title}</span>
                  <span className="tabular-nums">{rows.length}</span>
                </p>
                <ul aria-label={group.title} className="flex flex-col border-t border-line">
                  {rows.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      showSpace={scope === "all"}
                      sizable
                      onPin={() => {
                        toggle(task);
                      }}
                    />
                  ))}
                </ul>
              </div>
            );
          })
        ) : (
          <div className="border-t border-line">
            <Empty
              icon={<CheckCircleIcon />}
              title={scope === "all" ? "Nothing on the list" : "Nothing here"}
              line={scope === "all" ? "Add a task, or tell Liber what’s on your mind." : "Nothing open in this Space. Add one below."}
            />
          </div>
        )}
        <TaskAdd
          spaceId={space ? space.id : null}
          sizable
          placeholder={space ? `Add a task to ${space.fields.name}` : "Add a task"}
        />
      </Card>
    </WorkbenchSection>
  );
}

/** Small tasks to clear while a coding agent works, as the agents module draws them. */
function WhileYouWait() {
  return (
    <WorkbenchSection title="While you wait" description="Two-minute tasks for while an agent builds.">
      <ModuleBlockSlot
        moduleId="agents"
        blockId="queue"
        space={null}
        live
        done="Cleared"
        fallback={
          <Card padding="none">
            <p className="flex items-start gap-2.5 px-4.5 py-4 text-label text-ink-3">
              <HourglassSimpleIcon size={15} aria-hidden="true" className="mt-px shrink-0" />
              Mark a task small with its hourglass and it waits here for the next build.
            </p>
          </Card>
        }
      />
    </WorkbenchSection>
  );
}

/** Anything Liber asked about, answered right here; a single quiet line when nothing is waiting. */
function WaitingOnYou() {
  const proposals = useProposalFeed();
  if (proposals.length === 0) {
    return (
      <section aria-label="Waiting on you" className="flex">
        <Pill variant="solid" leading={<CheckCircleIcon size={15} weight="fill" />}>
          <span className="text-ink-2">Nothing from Liber needs your answer</span>
        </Pill>
      </section>
    );
  }
  return (
    <WorkbenchSection title="Waiting on you" description="Liber asks before outside words or a hunch change anything." actions={<Tally>{proposals.length}</Tally>}>
      <div className="flex flex-col gap-2.5">
        {proposals.map((proposal) => (
          <ProposalView key={proposal.id} proposal={proposal} />
        ))}
      </div>
    </WorkbenchSection>
  );
}

function SpaceTile({ space, open }: { space: Item<"space">; open: number }) {
  const { openSpace } = useShell();
  return (
    <Tile
      aria-label={`Open ${space.fields.name}, ${String(open)} open`}
      onClick={() => {
        openSpace(space.id);
      }}
      className="h-full"
    >
      <span className="flex h-full flex-col gap-3">
        <span className="flex items-start justify-between gap-2">
          <SpaceOrb space={orbOf(space)} size="md" lit />
          <ArrowRightIcon size={14} aria-hidden="true" className="mt-1 text-ink-3" />
        </span>
        <span className="mt-auto flex flex-col">
          <span className="truncate text-body-sm font-medium text-ink">{space.fields.name}</span>
          <span className="text-caption text-ink-3 tabular-nums">{open === 0 ? "All clear" : `${String(open)} open`}</span>
        </span>
      </span>
    </Tile>
  );
}

/** Every Space as a tile with what is open in it: one press opens it. */
function SpacesPulse() {
  const spaces = useItems("space");
  const tasks = useItems("task");
  if (spaces.length === 0) return null;
  const openIn = (id: SpaceId) => tasks.filter((task) => task.spaceId === id && isOpen(task)).length;
  return (
    <WorkbenchSection title="Spaces" description="Where the rest of the work lives.">
      <div className="grid grid-cols-2 gap-2.5">
        {spaces.map((space) => (
          <SpaceTile key={space.id} space={space} open={openIn(space.id)} />
        ))}
      </div>
    </WorkbenchSection>
  );
}

/** Today's command center: the three that matter and the queue on the left; what waits, habits, Liber and Spaces on the right. */
export function CommandCenter() {
  return (
    <>
      <AgentsAtWork />
      <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-9">
          <FocusThree />
          <TaskQueue />
        </div>
        <div className="flex min-w-0 flex-col gap-9">
          <WaitingOnYou />
          <WhileYouWait />
          <HabitsSection />
          <SpacesPulse />
        </div>
      </div>
    </>
  );
}
