import { useItems } from "@liberty/client";
import { Button, Card, Check, IconButton, Segmented, cn } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { archive, edit } from "@liberty/domain";
import { ArchiveIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Empty, SectionHead, Tally } from "../shell/parts";
import { TaskAdd } from "../shell/tasks";

type Task = Item<"task">;
type View = "open" | "done";

const VIEWS = [
  { value: "open", label: "Open" },
  { value: "done", label: "Done" },
] as const;

const RANK: Readonly<Record<Task["fields"]["state"], number>> = { doing: 0, todo: 1, done: 2, dropped: 3 };

/** In progress first, then the rest of what is open, each in the order it was made. */
const byWork = (a: Task, b: Task) => RANK[a.fields.state] - RANK[b.fields.state] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const isOpenTask = (task: Task) => task.fields.state === "todo" || task.fields.state === "doing";

/** The one thing this space is on: whatever is in progress, else the oldest open task. */
export function topTask(tasks: readonly Task[]): Task | undefined {
  return tasks.filter(isOpenTask).toSorted(byWork)[0];
}

function WorkRow({ task, first }: { task: Task; first: boolean }) {
  const commit = useCommit();
  const { title, state } = task.fields;
  const done = state === "done";
  const doing = state === "doing";
  return (
    <li className="arrive flex min-h-15 items-center gap-3.5 border-t border-line py-2.5 ps-4.5 pe-2.5 first:border-t-0 max-sheet:ps-3.5">
      <Check
        label={`Mark done: ${title}`}
        checked={done}
        onCheckedChange={() => {
          void commit(done ? `Reopened ${title}` : `Done: ${title}`, edit(task, { state: done ? "todo" : "done" }));
        }}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-body font-medium wrap-break-word", done ? "text-ink-3" : "text-ink")}>{title}</p>
        {first && !done ? <p className="mt-0.5 text-label text-accent-text">The one this space is on</p> : null}
      </div>
      {done ? null : (
        <Button
          variant={doing ? "secondary" : "ghost"}
          size="xs"
          aria-pressed={doing}
          onClick={() => {
            void commit(doing ? `Paused ${title}` : `Started ${title}`, edit(task, { state: doing ? "todo" : "doing" }));
          }}
        >
          {doing ? "In progress" : "Start"}
        </Button>
      )}
      <IconButton
        label={`Archive ${title}`}
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived ${title}`, archive(task));
        }}
      />
    </li>
  );
}

/** The space's tasks: open or done, started or not, with a line to add the next one. */
export function ActiveWork({ space }: { space: Item<"space"> }) {
  const [view, setView] = useState<View>("open");
  const tasks = useItems("task", space.id).filter((task) => task.fields.state !== "dropped");
  const open = tasks.filter(isOpenTask).toSorted(byWork);
  const done = tasks.filter((task) => task.fields.state === "done").toSorted(byWork);
  const shown = view === "open" ? open : done;
  const lead = open[0];
  return (
    <section aria-label="Active work">
      <SectionHead title="Active work">
        <div className="flex items-center gap-3">
          <Tally>{view === "open" ? `${String(open.length)} open` : `${String(done.length)} done`}</Tally>
          <Segmented
            label="Show"
            value={view}
            options={VIEWS}
            onValueChange={(value) => {
              setView(value === "done" ? "done" : "open");
            }}
          />
        </div>
      </SectionHead>
      <Card padding="none" clip>
        {shown.length > 0 ? (
          <ul aria-label={view === "open" ? "Open tasks" : "Done tasks"} className="flex flex-col">
            {shown.map((task) => (
              <WorkRow key={task.id} task={task} first={task === lead && view === "open"} />
            ))}
          </ul>
        ) : (
          <Empty
            icon={<CheckCircleIcon />}
            title={view === "open" ? `Nothing open in ${space.fields.name}` : "Nothing finished yet"}
            line={view === "open" ? "Add the next thing, or ask Liber to break the big one down." : "Ticked tasks land here until you archive them."}
          />
        )}
        {view === "open" ? <TaskAdd spaceId={space.id} placeholder={`Add a task to ${space.fields.name}`} /> : null}
      </Card>
    </section>
  );
}
