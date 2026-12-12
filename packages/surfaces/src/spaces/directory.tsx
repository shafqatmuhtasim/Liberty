import { useItems } from "@liberty/client";
import { Button, Card, PlusIcon, SpaceMark, Tile, ToneTag } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { LiberStart, StartAside, StartGrid } from "../shell/liber-start";
import type { Starter } from "../shell/liber-start";
import { SpaceCreator } from "../shell/space-identity";
import { spaceHue, spaceIcon } from "../shell/space-look";
import { parseSpaceBody } from "../shell/space-tabs";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Space } from "./model";
import { excerpt, isOpenTask, plural, topTask } from "./model";

/** A name, a mark and a colour, and the space exists: the last card while you make one. */
function NewSpaceCard({ onDone }: { onDone: () => void }) {
  return (
    <Card>
      <div className="arrive flex flex-col gap-3">
        <p className="text-subhead text-ink">New space</p>
        <SpaceCreator focus onCreated={onDone} onCancel={onDone} />
      </div>
    </Card>
  );
}

/** A brief as a card's preview: its words without the headings, and commas where it used dashes. */
function preview(brief: string): string {
  const words = excerpt(brief.replace(/^\s{0,3}#{1,6}\s.*$/gm, ""), 140) || excerpt(brief, 140);
  return words.replace(/\s*—\s*/g, ", ");
}

/** One space as a card: its mark, its name and a line of its brief, how much is open and what is next. */
function SpaceCard({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const brief = preview(parseSpaceBody(space.body).brief);
  const top = topTask(tasks);
  return (
    <Card padding="none" clip className="h-full">
      <Tile variant="row" onClick={onOpen} aria-label={`Open ${space.fields.name}`} className="h-full">
        <span className="flex h-full min-h-36 min-w-0 flex-col gap-3 py-1">
          <span className="flex items-start justify-between gap-3">
            <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="md" />
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {doing > 0 ? (
                <ToneTag tone="blue" dot>
                  {doing} in progress
                </ToneTag>
              ) : null}
              <ToneTag tone={open.length > 0 ? "blue" : "neutral"}>{open.length > 0 ? `${String(open.length)} open` : "Clear"}</ToneTag>
            </span>
          </span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-subhead text-ink">{space.fields.name}</span>
            <span className="line-clamp-2 text-label text-pretty text-ink-3">{brief || "No brief yet."}</span>
          </span>
          {top ? <span className="mt-auto truncate text-caption text-ink-2">Next: {top.fields.title}</span> : null}
        </span>
      </Tile>
    </Card>
  );
}

const STARTERS: readonly Starter[] = [
  {
    label: "Set up Spaces for my work and life",
    ask: "Help me set up my Spaces. Ask me what areas of work and life I'm juggling, then create a Space for each with a one-line brief and its first few tasks.",
  },
  {
    label: "Set up a Space for one project",
    ask: "I have a project I want to run in Liberty. Ask me about it, then create its Space with a brief, its first tasks and the open decisions.",
  },
  {
    label: "Sort my to-do list into Spaces",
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
        line="Each Space holds one area of work or life, with its tasks, docs and decisions. Tell Liber what you’re working on to set them up."
        label="Tell Liber what you’re juggling"
        placeholder="My thesis, a side project, the house move…"
        frame={frame}
        starters={STARTERS}
      />
      <StartAside label="Start by hand">
        <Card>
          <div className="flex flex-col gap-3">
            <h3 className="text-subhead text-ink">Create a Space</h3>
            <SpaceCreator onCreated={onCreated} />
          </div>
        </Card>
      </StartAside>
    </StartGrid>
  );
}

/** Every space as a card on a calm grid. */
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
          <ul aria-label="Spaces" className="grid grid-cols-3 gap-3 @max-split/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
            {spaces.map((space) => (
              <li key={space.id} className="arrive min-w-0">
                <SpaceCard
                  space={space}
                  onOpen={() => {
                    onOpen(space.id);
                  }}
                />
              </li>
            ))}
            {making ? (
              <li className="col-span-full min-w-0">
                <NewSpaceCard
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
