import { Card, Check, Dot, Pill } from "@liberty/ds";
import type { ModuleBlockProps, SpaceId, WebImpl } from "@liberty/module-sdk";
import { edit } from "@liberty/module-sdk";
import type { ReactElement } from "react";
import type { contract, MicroTask } from "./contract";
import { microQueue } from "./contract";

/** The block's own Space wins; with none, the Space it is pinned in; in chat, every Space. */
function spaceOf(params: ModuleBlockProps["params"], pinnedIn: SpaceId | null): SpaceId | null {
  const id = params["spaceId"];
  return typeof id === "string" && id !== "" ? (id as SpaceId) : pinnedIn;
}

function QueueRow({ task, live, submit }: { task: MicroTask; live: boolean; submit: ModuleBlockProps["submit"] }) {
  const { title, state } = task.fields;
  return (
    <li className="flex min-h-13 items-center gap-3.5 border-t border-line py-2.5 ps-4.5 pe-4 first:border-t-0">
      <Check
        label={`Mark done: ${title}`}
        checked={false}
        disabled={!live}
        onCheckedChange={(checked) => {
          if (checked === true) submit(edit(task, { state: "done" }));
        }}
      />
      <p className="min-w-0 flex-1 text-body wrap-break-word">{title}</p>
      {state === "doing" ? <span className="shrink-0 text-label text-ink-2">Started</span> : null}
    </li>
  );
}

/** Small things to clear while an agent works: one tap ticks a task off and it leaves the queue. */
export function MicroTaskQueue({ space, params, live, read, submit }: ModuleBlockProps): ReactElement {
  const tasks = microQueue(read, spaceOf(params, space));
  return (
    <Card padding="none" clip>
      <div className="flex items-center gap-2.5 px-4.5 pt-4 pb-3">
        <Dot variant={live ? "live" : "accent"} label={live ? "Live" : "Snapshot"} />
        <h3 className="text-body font-medium text-ink">While you wait</h3>
        <Pill variant="plain" className="ms-auto">
          {tasks.length === 1 ? "1 small task" : `${tasks.length} small tasks`}
        </Pill>
      </div>
      {tasks.length === 0 ? (
        <p className="border-t border-line px-4.5 py-4 text-label text-ink-2">Nothing small is waiting. Tasks you mark as micro show up here.</p>
      ) : (
        <ul className="border-t border-line">
          {tasks.map((task) => (
            <QueueRow key={task.id} task={task} live={live} submit={submit} />
          ))}
        </ul>
      )}
    </Card>
  );
}

export const web: WebImpl<typeof contract> = { blocks: { queue: MicroTaskQueue } };
