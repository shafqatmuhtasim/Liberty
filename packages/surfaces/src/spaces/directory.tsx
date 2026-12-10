import { useItems } from "@liberty/client";
import { Button, PlusIcon, SpaceMark, Tile, cn } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { LiberStart, StartAside, StartCard, StartGrid } from "../shell/liber-start";
import type { Starter } from "../shell/liber-start";
import { SpaceCreator } from "../shell/space-identity";
import { spaceHue, spaceIcon } from "../shell/space-look";
import { parseSpaceBody } from "../shell/space-tabs";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Space } from "./model";
import { excerpt, isOpenTask, plural, topTask } from "./model";

/** A name, a mark and a colour, and the space exists: the last row of the list while you make one. */
function NewSpaceRow({ onDone }: { onDone: () => void }) {
  return (
    <div className="arrive flex flex-col gap-3 px-4 py-4">
      <p className="text-label font-medium text-ink">New space</p>
      <SpaceCreator focus onCreated={onDone} onCancel={onDone} />
    </div>
  );
}

/** One space in the directory, as a flat row: its mark and name, a line of its brief, and how much is open. */
function SpaceRow({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const brief = excerpt(parseSpaceBody(space.body).brief, 160);
  const top = topTask(tasks);
  return (
    <Tile variant="row" onClick={onOpen} aria-label={`Open ${space.fields.name}`}>
      <span className="flex min-w-0 items-center gap-3">
        <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="sm" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-label font-medium text-ink">{space.fields.name}</span>
          <span className={cn("truncate text-caption", brief ? "text-ink-2" : "text-ink-3")}>{brief || (top ? `Next: ${top.fields.title}` : "No brief yet.")}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-caption text-ink-3 tabular-nums">
          {doing > 0 ? <span className="text-accent-text">{doing} in progress</span> : null}
          <span>{open.length === 0 ? "Clear" : plural(open.length, "open task")}</span>
        </span>
      </span>
    </Tile>
  );
}

const STARTERS: readonly Starter[] = [
  {
    label: "Set up Spaces for my work and life",
    ask: "Help me set up my Spaces. Ask me what areas of work and life I'm juggling, then create a Space for each with a one-line brief and its first few tasks.",
  },
  {
    label: "Turn one project into a Space with its first tasks",
    ask: "I have a project I want to run in Liberty. Ask me about it, then create its Space with a brief, its first tasks and the open decisions.",
  },
  {
    label: "Sort my current to-do list into Spaces",
    ask: "I'll paste or ramble my current to-do list. Sort it into Spaces, creating the ones it needs, and suggest today's three priorities.",
  },
];

const frame = (text: string) => `Set up my Spaces for this: ${text}\n\nCreate a Space for each area with a one-line brief and its first tasks.`;

/** No spaces yet: Liber sets them up from plain words on the start column, the hand-made form on the end. */
function FirstSpace({ onCreated }: { onCreated: (id: SpaceId) => void }) {
  return (
    <StartGrid>
      <LiberStart
        title="What are you juggling?"
        line="A Space holds one area of your work or life: its tasks, docs and decisions. Tell Liber what yours are and it sets them up."
        label="Tell Liber what you’re juggling"
        placeholder="My thesis, a side project, the house move…"
        frame={frame}
        starters={STARTERS}
      />
      <StartAside label="Start by hand">
        <StartCard title="Create a Space">
          <SpaceCreator onCreated={onCreated} />
        </StartCard>
      </StartAside>
    </StartGrid>
  );
}

/** Every space on a calm two-column grid. */
export function SpacesDirectory({ spaces, onOpen }: { spaces: readonly Space[]; onOpen: (id: SpaceId) => void }) {
  const { setViewContext } = useShell();
  const [making, setMaking] = useState(false);
  const tasks = useItems("task").filter((task) => task.spaceId !== null && isOpenTask(task));
  const empty = spaces.length === 0;

  useEffect(() => {
    setViewContext({ tab: "All spaces", spaceName: null, itemTitle: null });
  }, [setViewContext]);

  return (
    <Workbench>
      <WorkbenchHeader
        title="Spaces"
        icon={<RoomIcon room="space" />}
        {...(tasks.length > 0 ? { meta: plural(tasks.length, "open task") } : {})}
        actions={
          empty ? null : (
            <Button
              variant="primary"
              size="sm"
              icon={<PlusIcon />}
              aria-expanded={making}
              onClick={() => {
                setMaking(true);
              }}
            >
              New space
            </Button>
          )
        }
      />
      <WorkbenchBody>
        {empty ? (
          <FirstSpace onCreated={onOpen} />
        ) : (
          <ul aria-label="Spaces" className="flex max-w-list flex-col overflow-hidden rounded-xs bg-raised shadow-raised">
            {spaces.map((space) => (
              <li key={space.id} className="arrive min-w-0 border-t border-line first:border-t-0">
                <SpaceRow
                  space={space}
                  onOpen={() => {
                    onOpen(space.id);
                  }}
                />
              </li>
            ))}
            {making ? (
              <li className="min-w-0 border-t border-line first:border-t-0">
                <NewSpaceRow
                  onDone={() => {
                    setMaking(false);
                  }}
                />
              </li>
            ) : null}
          </ul>
        )}
      </WorkbenchBody>
    </Workbench>
  );
}
