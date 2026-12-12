import { useItems } from "@liberty/client";
import { Button, Card, Dot, Ring, Select, TextShimmer, ToneTag, cn } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { archive } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { ModuleBlockSlot } from "../shell/modules";
import { SectionHead, Tally } from "../shell/parts";
import { localDay } from "../shell/time";
import { ProposalView, useProposalFeed } from "../shell/proposals";
import { agentName, useSystemStatus, workingAgents } from "../shell/system";
import type { AgentPresence } from "../shell/system";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "../shell/tasks";
import type { Task } from "../shell/tasks";
import { HabitsSection } from "./habits";
import { MAX_PRIORITIES, usePlan } from "../shell/day-plan";
import { Schedule } from "./schedule";

const PICK_THREE = "Pick my three priorities for today from my open tasks. Weigh my energy check-in and anything due, then pin them for me.";

/**
 * The one to three things today is for: the pinned tasks as rows in one card, and while fewer than three are pinned,
 * one quiet line that says how many slots are free with a way to fill them.
 */
function Priorities() {
  const { pinned, toggle } = usePlan();
  const { ask } = useShell();
  const all = useItems("task");
  const tasks = pinned.map((id) => all.find((task) => task.id === id)).filter((task): task is Task => task !== undefined);
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const free = MAX_PRIORITIES - tasks.length;
  return (
    <section aria-label="Priorities">
      <SectionHead title="Priorities">
        {tasks.length > 0 ? (
          <span className="flex items-center gap-2">
            <Ring value={(done / tasks.length) * 100} size="sm" label="Priorities done" />
            <Tally>
              {done}/{tasks.length}
            </Tally>
          </span>
        ) : null}
      </SectionHead>
      <Card variant="raised" padding="sm" clip>
        {tasks.length > 0 ? (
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
          </ul>
        ) : null}
        {free > 0 ? (
          <p className={cn("flex min-h-10 items-center gap-3 ps-2 pe-1 text-label text-ink-3", tasks.length > 0 && "mt-1 border-t border-line pt-1")}>
            <span className="min-w-0 flex-1">{tasks.length === 0 ? "Pin up to three tasks from below." : `${String(free)} ${free === 1 ? "slot" : "slots"} open.`}</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                ask(PICK_THREE);
              }}
            >
              {tasks.length === 0 ? "Pick with Liber" : "Fill with Liber"}
            </Button>
          </p>
        ) : null}
      </Card>
    </section>
  );
}

const ALL = "all";
const LOOSE = "loose";

const GROUPS: readonly { readonly id: string; readonly title: string; readonly tone: Tone; readonly keep: (task: Task) => boolean }[] = [
  { id: "doing", title: "In progress", tone: "blue", keep: (task) => task.fields.state === "doing" },
  { id: "todo", title: "Up next", tone: "neutral", keep: (task) => task.fields.state === "todo" },
  { id: "done", title: "Done", tone: "emerald", keep: (task) => task.fields.state === "done" },
];

/** The last day that counts as due soon: tomorrow. */
function soonDay(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDay(tomorrow.getTime());
}

/** Every live task not pinned above, narrowed to one Space by a quiet select, grouped by where it stands, in one card. */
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
  const soon = soonDay();
  const dueSoon = visible.filter((task) => isOpen(task) && task.fields.due !== null && task.fields.due <= soon).length;
  const small = visible.filter((task) => isOpen(task) && task.fields.size === "micro").length;

  const options = [
    { value: ALL, label: `All Spaces · ${String(openIn(() => true))}` },
    ...spaces.map((each) => ({ value: each.id, label: `${each.fields.name} · ${String(openIn((task) => task.spaceId === each.id))}` })),
    ...(loose ? [{ value: LOOSE, label: `No Space · ${String(openIn((task) => task.spaceId === null))}` }] : []),
  ];

  const clear = () => {
    const [first, ...rest] = finished.map((task) => archive(task));
    if (first) void commit(`Cleared ${String(rest.length + 1)} done`, first, ...rest);
  };

  return (
    <section aria-label="Tasks">
      <SectionHead title="Tasks">
        <span className="flex flex-wrap items-center justify-end gap-2">
          {dueSoon > 0 ? <ToneTag tone="amber">{dueSoon} due soon</ToneTag> : null}
          {small > 0 ? <ToneTag>{small === 1 ? "1 small task" : `${String(small)} small tasks`}</ToneTag> : null}
          {finished.length > 0 ? (
            <Button variant="ghost" size="xs" onClick={clear}>
              Clear {finished.length} done
            </Button>
          ) : null}
          {options.length > 2 ? <Select label="Filter tasks by Space" size="sm" value={scope} options={options} onValueChange={setFilter} className="w-44" /> : null}
        </span>
      </SectionHead>
      <Card variant="raised" padding="sm" clip>
        <div className="flex flex-col divide-y divide-line">
          {visible.length > 0 ? (
            GROUPS.map((group) => {
              const rows = visible.filter(group.keep);
              if (rows.length === 0) return null;
              return (
                <div key={group.id} className="pb-1">
                  <p className="flex items-center justify-between gap-3 px-2 py-2">
                    <ToneTag tone={group.tone} size="xs" dot>
                      {group.title}
                    </ToneTag>
                    <span className="text-caption text-ink-3 tabular-nums">{rows.length}</span>
                  </p>
                  <ul aria-label={group.title} className="flex flex-col">
                    {rows.map((task) => (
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
                  </ul>
                </div>
              );
            })
          ) : (
            <p className="px-2 py-3 text-label text-ink-3">{scope === ALL ? "No tasks yet." : "Nothing open in this Space."}</p>
          )}
          <TaskAdd spaceId={space ? space.id : null} sizable placeholder={space ? `Add a task to ${space.fields.name}` : "Add a task"} />
        </div>
      </Card>
    </section>
  );
}

function workingWords(agents: readonly AgentPresence[]): string {
  const [first] = agents;
  if (agents.length === 1 && first) return `${agentName(first.agent)} is working`;
  return `${String(agents.length)} agents are working`;
}

/**
 * Small tasks to clear while a coding agent works. It is here only while an agent runs or a small task waits: a
 * live line for who is at it, then the agents module's own queue, which carries its own title.
 */
function WhileYouWait() {
  const working = workingAgents(useSystemStatus());
  const small = useItems("task").filter((task) => isOpen(task) && task.fields.size === "micro").length;
  if (working.length === 0 && small === 0) return null;
  const said = working.find((agent) => agent.summary)?.summary;
  return (
    <section aria-label="While you wait">
      <Card variant="inset" className="flex flex-col gap-2.5">
        {working.length > 0 ? (
          <p role="status" className="flex min-w-0 items-center gap-2.5 px-0.5 text-label">
            <span aria-hidden="true" className="inline-grid animate-breathe">
              <Dot variant="live" />
            </span>
            <span className="shrink-0 text-ink">
              <TextShimmer speed="calm">{workingWords(working)}</TextShimmer>
            </span>
            {said ? <span className="min-w-0 truncate text-ink-3">{said}</span> : null}
          </p>
        ) : null}
        <ModuleBlockSlot
          moduleId="agents"
          blockId="queue"
          space={null}
          live
          done="Cleared"
          fallback={
            <p className="flex items-center gap-2.5 text-label text-ink-2">
              <span className="min-w-0 flex-1">While you wait</span>
              <ToneTag>{small === 1 ? "1 small task" : `${String(small)} small tasks`}</ToneTag>
            </p>
          }
        />
      </Card>
    </section>
  );
}

/** What Liber asked about, answered right here. Nothing at all when nothing waits. */
function Suggestions() {
  const proposals = useProposalFeed();
  if (proposals.length === 0) return null;
  return (
    <section aria-label="Suggestions">
      <SectionHead title="Suggestions">
        <Tally>{proposals.length}</Tally>
      </SectionHead>
      <div className="flex flex-col gap-2.5">
        {proposals.map((proposal) => (
          <ProposalView key={proposal.id} proposal={proposal} />
        ))}
      </div>
    </section>
  );
}

/** Today on one canvas: priorities and tasks on the left; what Liber asks, the hours, habits and agent time on the right. */
export function CommandCenter() {
  return (
    <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-x-8 gap-y-9 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-9">
        <Priorities />
        <Tasks />
      </div>
      <div className="flex min-w-0 flex-col gap-9">
        <Suggestions />
        <Schedule />
        <HabitsSection />
        <WhileYouWait />
      </div>
    </div>
  );
}
