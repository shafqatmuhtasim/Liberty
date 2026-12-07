import { useItems } from "@liberty/client";
import { Button, Card } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { archive } from "@liberty/domain";
import { CheckCircleIcon, SparkleIcon } from "@phosphor-icons/react";
import { useCommit } from "../shell/actions";
import { Empty, RoomBody, SectionHead, Tally } from "../shell/parts";
import { ProposalView, useProposalFeed } from "../shell/proposals";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "../shell/tasks";
import { TodayHeader } from "./header";
import { HabitsSection } from "./habits";
import { MAX_PRIORITIES, usePlan } from "./plan";

const COUNT_WORDS = ["Nothing pinned", "One thing", "Two things", "Three things"] as const;

/** The one to three things today is for, pinned from your tasks. */
function PrioritySection() {
  const { pinned, toggle } = usePlan();
  const all = useItems("task");
  const tasks = pinned.map((id) => all.find((task) => task.id === id)).filter((task): task is Item<"task"> => task !== undefined);
  const done = tasks.filter((task) => task.fields.state === "done").length;
  return (
    <section aria-label="Priorities">
      <SectionHead title={COUNT_WORDS[tasks.length] ?? "Today"}>
        {tasks.length > 0 ? (
          <Tally>
            {done} of {tasks.length} done
          </Tally>
        ) : null}
      </SectionHead>
      <Card padding="none" clip>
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
        ) : (
          <p className="px-4.5 py-5 text-label text-ink-3">Pin up to {MAX_PRIORITIES} tasks below. Today is for those.</p>
        )}
      </Card>
    </section>
  );
}

/** Every live task, open ones first. Done ones stay until you clear them. */
function TasksSection() {
  const commit = useCommit();
  const { pinned, toggle } = usePlan();
  const tasks = useItems("task")
    .filter((task) => task.fields.state !== "dropped" && !pinned.includes(task.id))
    .toSorted(byOpenThenId);
  const open = tasks.filter(isOpen).length;
  const finished = tasks.filter((task) => task.fields.state === "done");
  const clear = () => {
    const [first, ...rest] = finished.map((task) => archive(task));
    if (first) void commit(`Cleared ${String(rest.length + 1)} done`, first, ...rest);
  };
  return (
    <section aria-label="Tasks">
      <SectionHead title="Tasks">
        <div className="flex items-center gap-2">
          {finished.length > 0 ? (
            <Button variant="ghost" size="xs" onClick={clear}>
              Clear {finished.length} done
            </Button>
          ) : null}
          <Tally>{open} open</Tally>
        </div>
      </SectionHead>
      <Card padding="none" clip>
        {tasks.length > 0 ? (
          <ul aria-label="Tasks" className="flex flex-col">
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onPin={() => {
                  toggle(task);
                }}
              />
            ))}
          </ul>
        ) : (
          <Empty icon={<CheckCircleIcon />} title="Nothing on the list" line="Add a task, or tell Liber what’s on your mind." />
        )}
        <TaskAdd spaceId={null} />
      </Card>
    </section>
  );
}

/** Anything Liber asked about, answered right here. */
function ProposalsSection() {
  const proposals = useProposalFeed();
  return (
    <section aria-label="Waiting on you">
      <SectionHead title="Waiting on you">{proposals.length > 0 ? <Tally>{proposals.length}</Tally> : null}</SectionHead>
      {proposals.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {proposals.map((proposal) => (
            <ProposalView key={proposal.id} proposal={proposal} />
          ))}
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded-lg bg-sunken p-4 text-label text-ink-3 shadow-hairline">
          <SparkleIcon size={15} aria-hidden="true" />
          Nothing from Liber needs your answer.
        </p>
      )}
    </section>
  );
}

/** Today: the energy you have, the few things that matter, the rest of the list, your habits and Liber's questions. */
export function TodayRoom() {
  return (
    <>
      <TodayHeader />
      <RoomBody>
        <div className="flex flex-col gap-7">
          <PrioritySection />
          <TasksSection />
          <div className="grid grid-cols-2 items-start gap-5 @max-room-narrow/horizon:grid-cols-1">
            <HabitsSection />
            <ProposalsSection />
          </div>
        </div>
      </RoomBody>
    </>
  );
}
