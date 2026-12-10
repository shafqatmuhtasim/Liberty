import { useItem } from "@liberty/client";
import { ArchiveIcon, Button, Check, ClockIcon, Field, IconButton, PinIcon, ShieldAlertIcon, SpaceMark, cn } from "@liberty/ds";
import type { Item, SpaceId } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "./actions";
import { Sep, Tag } from "./parts";
import { spaceHue, spaceIcon } from "./space-look";
import { localDay } from "./time";

export type Task = Item<"task">;

export const isOpen = (task: Task) => task.fields.state === "todo" || task.fields.state === "doing";

/** Open first, then done; each in the order they were made. */
export function byOpenThenId(a: Task, b: Task): number {
  const open = Number(isOpen(b)) - Number(isOpen(a));
  if (open !== 0) return open;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function SpaceMeta({ spaceId }: { spaceId: SpaceId }) {
  const space = useItem(spaceId);
  if (!space) return null;
  return (
    <>
      <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />
      <span>{space.fields.name}</span>
    </>
  );
}

export interface TaskRowProps {
  readonly task: Task;
  /** Hide the space when the list already sits in one. */
  readonly showSpace?: boolean;
  /** Pinned to today's priority stack, and how to change that. */
  readonly pinned?: boolean;
  readonly onPin?: () => void;
  /** Offer to mark it a small task for the While-You-Wait queue. */
  readonly sizable?: boolean;
}

/**
 * One task as a flat row straight on its ground: a check, what it is, where it lives and when, and at the end a pin
 * and a way to archive it. Rows are divided by hairlines and each fades its own sunken fill in under the pointer.
 * Put them in a list with `-mx-2` so the text lines up with the section head while the fill reaches past it.
 */
export function TaskRow({ task, showSpace = true, pinned = false, onPin, sizable = false }: TaskRowProps) {
  const commit = useCommit();
  const done = task.fields.state === "done";
  const { title, due } = task.fields;
  const carried = due !== null && !done && due < localDay();
  const outside = task.labels.title === "external";
  const meta: ReactNode[] = [];
  if (showSpace && task.spaceId) meta.push(<SpaceMeta key="space" spaceId={task.spaceId} />);
  if (due) meta.push(<span key="due" className="tabular-nums">{carried ? `Carried from ${due}` : `Due ${due}`}</span>);
  if (task.fields.state === "doing") meta.push(<span key="doing">In progress</span>);
  const micro = task.fields.size === "micro";
  if (micro) meta.push(<span key="micro">Small task</span>);
  return (
    <li
      data-done={done}
      className="arrive flex min-h-12 items-center gap-3 border-t border-line py-2 ps-2 pe-1 transition-[background-color] duration-hover ease-out first:border-t-0 hover-fine:bg-sunken"
    >
      <Check
        label={`Mark done: ${title}`}
        checked={done}
        onCheckedChange={() => {
          void commit(done ? `Reopened “${title}”` : `Done: ${title}`, edit(task, { state: done ? "todo" : "done" }));
        }}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-label font-medium wrap-break-word", done ? "text-ink-3" : "text-ink")}>{title}</p>
        {meta.length > 0 || outside ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.75 gap-y-0.5 text-caption text-ink-3">
            {meta.flatMap((piece, index) => (index === 0 ? [piece] : [<Sep key={`sep-${String(index)}`} />, piece]))}
            {outside ? <Tag icon={<ShieldAlertIcon size={13} />}>From outside</Tag> : null}
          </p>
        ) : null}
      </div>
      {onPin && !done ? (
        <IconButton label={pinned ? `Unpin “${title}” from today` : `Pin “${title}” to today`} pressed={pinned} icon={<PinIcon filled={pinned} />} onClick={onPin} />
      ) : null}
      {sizable && !done ? (
        <IconButton
          label={micro ? `Make “${title}” a regular task` : `Mark “${title}” as a small task`}
          pressed={micro}
          icon={<ClockIcon />}
          onClick={() => {
            void commit(micro ? `“${title}” is a regular task again` : `“${title}” is in While you wait`, edit(task, { size: micro ? "normal" : "micro" }));
          }}
        />
      ) : null}
      <IconButton
        label={`Archive “${title}”`}
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived “${title}”`, archive(task));
        }}
      />
    </li>
  );
}

/** A one-line form that adds a real task, in a space or loose: an inline row under a hairline, no box round it. */
export function TaskAdd({ spaceId, placeholder = "Add a task", sizable = false }: { spaceId: SpaceId | null; placeholder?: string; sizable?: boolean }) {
  const commit = useCommit();
  const [text, setText] = useState("");
  const [micro, setMicro] = useState(false);
  return (
    <form
      className="flex items-center gap-2 border-t border-line ps-2 pe-1 pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        const title = text.trim();
        if (!title) return;
        setText("");
        void commit(micro ? `Added “${title}” to While you wait` : `Added “${title}”`, create("task", spaceId, { title, state: "todo", size: micro ? "micro" : "normal", due: null, parent: null }));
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
        className="min-w-0 flex-1"
      />
      {sizable ? (
        <IconButton
          label="Small task, for While you wait"
          pressed={micro}
          icon={<ClockIcon />}
          onClick={() => {
            setMicro(!micro);
          }}
        />
      ) : null}
      <Button type="submit" variant="secondary" size="sm" disabled={!text.trim()}>
        Add
      </Button>
    </form>
  );
}
