import { useItem, useItems } from "@liberty/client";
import { DocIcon, NavItem, Rows, SpaceMark, cn } from "@liberty/ds";
import type { ItemId, SpaceId } from "@liberty/domain";
import type { ReactNode } from "react";
import { useSpaceOutputs } from "./artifacts/space-outputs";
import { spaceHue, spaceIcon } from "./space-look";
import { useSplit } from "./split-context";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "./tasks";

const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
const NOTE_PREVIEW = 160;

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-group text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

/** A Space beside the chat, live: its open tasks can be ticked and added to here. */
export function SplitSpace({ id, eventId }: { readonly id: SpaceId; readonly eventId?: ItemId<"event"> | undefined }) {
  const space = useItem(id);
  const tasks = useItems("task", id).filter(isOpen).toSorted(byOpenThenId);
  const events = useItems("event", id).toSorted((a, b) => (a.fields.start < b.fields.start ? -1 : 1));
  const notes = useItems("note", id);
  const { outputs } = useSpaceOutputs(id);
  const { openSplitTab } = useSplit();

  if (!space || space.lifecycle !== "live") return <p className="p-5 text-label text-ink-3">This Space is no longer here.</p>;
  return (
    <div className="flex min-w-0 flex-col gap-7 p-5">
      <header className="flex min-w-0 items-center gap-2.5">
        <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} />
        <h2 className="min-w-0 text-title wrap-break-word text-ink">{space.fields.name}</h2>
      </header>
      <Section title="Open tasks">
        <Rows label="Open tasks">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} showSpace={false} />
          ))}
          <TaskAdd spaceId={id} />
        </Rows>
      </Section>
      {events.length === 0 ? null : (
        <Section title="Events">
          <ul className="flex flex-col gap-1">
            {events.map((event) => (
              <li key={event.id} aria-current={event.id === eventId ? "true" : undefined} className={cn("rounded-row px-2.5 py-1.5", event.id === eventId && "bg-sunken")}>
                <p className="text-body-sm wrap-break-word text-ink">{event.fields.title}</p>
                <p className="text-caption text-ink-3 tabular-nums">
                  {`${new Date(event.fields.start).toLocaleString(undefined, WHEN)} · ${String(event.fields.minutes)} min`}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {notes.length === 0 ? null : (
        <Section title="Notes">
          <ul className="flex flex-col gap-3">
            {notes.map((note) => (
              <li key={note.id} className="min-w-0">
                <p className="text-body-sm wrap-break-word text-ink">{note.fields.title}</p>
                {note.body.trim() === "" ? null : <p className="line-clamp-3 text-caption wrap-break-word text-ink-3">{note.body.slice(0, NOTE_PREVIEW)}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {outputs.length === 0 ? null : (
        <Section title="Documents">
          <div className="flex flex-col">
            {outputs.map((output) => (
              <NavItem
                key={output.id}
                label={output.title}
                surface="canvas"
                icon={<DocIcon />}
                onClick={() => {
                  openSplitTab({ kind: "artifact", id: output.id }, output.title);
                }}
              />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
