import { Ring, Rows } from "@liberty/ds";
import type { Item, SpaceId } from "@liberty/domain";
import { useOptionalShell } from "../context";
import { MAX_PRIORITIES, usePlan } from "../day-plan";
import { useOptionalSplit } from "../split-context";
import { TaskAdd, TaskRow } from "../tasks";
import { dueLabel, localDay } from "../time";
import type { BlockOf } from "./hydration";
import { BLOCK_NAME, byFocus, isOpenTask, ofKind, plural, useHydratedBlock, useOptionalItem } from "./hydration";
import { Jump, Quiet, WidgetCard } from "./widget-grid";

type Task = Item<"task">;

const counted = (tasks: readonly Task[]): readonly Task[] => tasks.filter((task) => task.fields.state !== "dropped");

/** Live tasks rendered as plain rows with real check commits, due tones, and hover actions. */
export function TaskLines({
  tasks,
  showSpace,
  label,
  spaceId,
  add,
}: {
  readonly tasks: readonly Task[];
  readonly showSpace: boolean;
  readonly label: string;
  readonly spaceId?: SpaceId;
  readonly add?: string;
}) {
  const { pinned, toggle } = usePlan();
  return (
    <Rows label={label}>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          showSpace={showSpace}
          pinned={pinned.includes(task.id)}
          onPin={() => {
            toggle(task);
          }}
        />
      ))}
      {spaceId === undefined ? null : <TaskAdd spaceId={spaceId} {...(add ? { placeholder: add } : {})} />}
    </Rows>
  );
}

function Tally({ done, total }: { readonly done: number; readonly total: number }) {
  return <span className="text-body-sm text-ink-3 tabular-nums">{`${String(done)} of ${String(total)}`}</span>;
}

/** Daily priorities stack with DS arc Ring and live `d of N` counter matching `day.png`. */
export function PriorityStackWidget({ block }: { readonly block: BlockOf<"priority_stack"> }) {
  const tasks = counted(ofKind(useHydratedBlock(block), "task"));
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const total = tasks.length;
  const pct = total > 0 ? (done / total) * 100 : 0;
  const today = block.params.on === localDay();

  return (
    <WidgetCard
      title={today ? BLOCK_NAME.priority_stack : `Priorities for ${dueLabel(block.params.on).words}`}
      lead={<Ring variant="arc" size="md" value={pct} label={`${String(done)} of ${String(total)} done`} />}
      action={total > 0 ? <Tally done={done} total={total} /> : null}
    >
      {total > 0 ? (
        <TaskLines tasks={tasks} showSpace label="Priorities" />
      ) : (
        <Quiet>{`No priorities pinned yet (up to ${String(MAX_PRIORITIES)}).`}</Quiet>
      )}
    </WidgetCard>
  );
}

/** Space-scoped task board card with arc progress ring, live rows, and inline `TaskAdd`. */
export function TaskBoardWidget({ block }: { readonly block: BlockOf<"task_board"> }) {
  const split = useOptionalSplit();
  const shell = useOptionalShell();
  const space = useOptionalItem<"space">(block.params.spaceId);
  const tasks = counted(ofKind(useHydratedBlock(block), "task"));
  const open = tasks.filter(isOpenTask).toSorted(byFocus);
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const total = tasks.length;
  const pct = total > 0 ? (done / total) * 100 : 0;
  const name = space?.kind === "space" ? space.fields.name : null;

  return (
    <WidgetCard
      title={name ?? BLOCK_NAME.task_board}
      lead={<Ring variant="arc" size="md" value={pct} label={`${String(done)} of ${String(total)} done`} />}
      action={
        <div className="flex items-center gap-2">
          {total > 0 ? <Tally done={done} total={total} /> : null}
          <Jump
            label="Space"
            onClick={() => {
              if (name) {
                split.openSplitTab({ kind: "space", id: block.params.spaceId }, name);
              } else {
                shell?.openSpace(block.params.spaceId);
              }
            }}
          />
        </div>
      }
    >
      <TaskLines tasks={open.slice(0, 8)} showSpace={false} label="Open tasks" spaceId={block.params.spaceId} />
      {open.length > 8 ? <p className="text-caption text-ink-3 tabular-nums">{plural(open.length - 8, "more open task")}</p> : null}
    </WidgetCard>
  );
}

/** General task list or micro task card with arc completion ring and live `TaskRow`s. */
export function TaskListWidget({ block }: { readonly block: BlockOf<"task_list"> | BlockOf<"micro_task"> }) {
  const tasks = counted(ofKind(useHydratedBlock(block), "task"));
  const micro = block.type === "micro_task";
  const done = tasks.filter((task) => task.fields.state === "done").length;
  const total = tasks.length;
  const pct = total > 0 ? (done / total) * 100 : 0;

  return (
    <WidgetCard
      title={BLOCK_NAME[block.type]}
      lead={<Ring variant="arc" size="md" value={pct} label={`${String(done)} of ${String(total)} done`} />}
      meta={micro ? "For while you wait" : undefined}
      action={total > 0 ? <Tally done={done} total={total} /> : null}
    >
      {total > 0 ? <TaskLines tasks={tasks} showSpace label="Tasks" /> : <Quiet>These tasks are archived or gone.</Quiet>}
    </WidgetCard>
  );
}
