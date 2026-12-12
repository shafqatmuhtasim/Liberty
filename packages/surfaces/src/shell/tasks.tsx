import { useItem } from "@liberty/client";
import { AddRow, ArchiveIcon, Check, ClockIcon, IconButton, PinIcon, ROW_EXTRA, Row, ShieldAlertIcon, cn } from "@liberty/ds";
import type { Item, SpaceId } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "./actions";
import { Tag } from "./parts";
import { dueLabel } from "./time";
import type { DueTone } from "./time";

export type Task = Item<"task">;

export const isOpen = (task: Task) => task.fields.state === "todo" || task.fields.state === "doing";

/** Open first, then done; each in the order they were made. */
export function byOpenThenId(a: Task, b: Task): number {
  const open = Number(isOpen(b)) - Number(isOpen(a));
  if (open !== 0) return open;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const DUE_INK: Readonly<Record<DueTone, string>> = {
  today: "text-attention-text",
  overdue: "text-danger",
  later: "",
};

function SpaceName({ spaceId }: { spaceId: SpaceId }) {
  const space = useItem(spaceId);
  return space ? <span className="truncate">{space.fields.name}</span> : null;
}

export interface TaskRowProps {
  readonly task: Task;
  /** Hide the space when the list already sits in one. */
  readonly showSpace?: boolean;
  /** Pinned to today's priority stack, and how to change that. */
  readonly pinned?: boolean;
  readonly onPin?: () => void;
  /** Offer to mark it a small task, one to clear in a spare minute. */
  readonly sizable?: boolean;
}

/**
 * One task as a plain 44px row: a round check, what it is, and at the end where it lives and when, as words (Today,
 * Tomorrow, Mon, 12 Jan; overdue in the alert ink). Pin, small task and archive take the place of those words while
 * the row is hovered or focused, and fold into a More menu on touch. A done task is muted. Put it in a Rows list.
 */
export function TaskRow({ task, showSpace = true, pinned = false, onPin, sizable = false }: TaskRowProps) {
  const commit = useCommit();
  const done = task.fields.state === "done";
  const { title, due } = task.fields;
  const outside = task.labels.title === "external";
  const micro = task.fields.size === "micro";
  const when = due && !done ? dueLabel(due) : null;
  const meta: ReactNode[] = [];
  if (outside) meta.push(<Tag key="external" icon={<ShieldAlertIcon size={13} />}>External</Tag>);
  if (task.fields.state === "doing") meta.push(<span key="doing" className={ROW_EXTRA}>In progress</span>);
  if (micro && !done) meta.push(<span key="micro" className={ROW_EXTRA}>Small task</span>);
  if (showSpace && task.spaceId) meta.push(<SpaceName key="space" spaceId={task.spaceId} />);
  if (when) meta.push(<span key="due" className={cn(DUE_INK[when.tone])}>{when.words}</span>);

  const actions = (
    <>
      {onPin && !done ? (
        <IconButton
          label={pinned ? `Unpin “${title}” from today` : `Pin “${title}” to today`}
          pressed={pinned}
          size="xs"
          shape="square"
          icon={<PinIcon filled={pinned} />}
          onClick={onPin}
        />
      ) : null}
      {sizable && !done ? (
        <IconButton
          label={micro ? `Make “${title}” a regular task` : `Mark “${title}” as a small task`}
          pressed={micro}
          size="xs"
          shape="square"
          icon={<ClockIcon />}
          onClick={() => {
            void commit(micro ? `“${title}” is a regular task` : `“${title}” is a small task`, edit(task, { size: micro ? "normal" : "micro" }));
          }}
        />
      ) : null}
      <IconButton
        label={`Archive “${title}”`}
        size="xs"
        shape="square"
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived “${title}”`, archive(task));
        }}
      />
    </>
  );

  return (
    <Row
      data-done={done}
      arrive
      dimmed={done}
      leading={
        <Check
          label={`Mark done: ${title}`}
          checked={done}
          onCheckedChange={() => {
            void commit(done ? `Reopened “${title}”` : `Done: ${title}`, edit(task, { state: done ? "todo" : "done" }));
          }}
        />
      }
      title={title}
      meta={meta.length > 0 ? meta : undefined}
      actions={actions}
      actionsLabel={`More for “${title}”`}
    />
  );
}

/**
 * "Add a task" as the last row of a task list, in a Space or loose. Enter adds and keeps the row open for the next one.
 * With `sizable`, a small clock beside the words makes the next ones small tasks. Put it in a Rows list.
 */
export function TaskAdd({ spaceId, placeholder = "Add a task", sizable = false }: { spaceId: SpaceId | null; placeholder?: string; sizable?: boolean }) {
  const commit = useCommit();
  const [micro, setMicro] = useState(false);
  return (
    <AddRow
      label={placeholder}
      inputLabel="New task"
      extra={
        sizable ? (
          <IconButton
            label="New tasks are small"
            pressed={micro}
            size="xs"
            shape="square"
            icon={<ClockIcon />}
            onClick={() => {
              setMicro(!micro);
            }}
          />
        ) : null
      }
      onAdd={(title) => {
        void commit(`Added “${title}”`, create("task", spaceId, { title, state: "todo", size: micro ? "micro" : "normal", due: null, parent: null }));
      }}
    />
  );
}
