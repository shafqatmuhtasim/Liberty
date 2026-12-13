import { useItems } from "@liberty/client";
import { Button, Card, PlusIcon, Segmented, SpaceMark, SpacesIcon, TableIcon, Tile, ToneTag } from "@liberty/ds";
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
import { excerpt, isOpenDecision, isOpenTask, plural, topTask } from "./model";

type DirectoryView = "table" | "cards";

const VIEW_OPTIONS = [
  {
    value: "table",
    ariaLabel: "Table",
    label: (
      <span className="inline-flex items-center gap-1.5">
        <TableIcon size={14} />
        Table
      </span>
    ),
  },
  {
    value: "cards",
    ariaLabel: "Cards",
    label: (
      <span className="inline-flex items-center gap-1.5">
        <SpacesIcon size={14} />
        Cards
      </span>
    ),
  },
] as const;

/** A name, a mark and a colour, and the space exists: rendered inline at the top while you make one. */
function NewSpaceCard({ onDone }: { onDone: () => void }) {
  return (
    <div className="arrive mb-5 rounded-pane bg-sunken p-4.5">
      <div className="flex flex-col gap-3">
        <p className="text-subhead text-ink">New space</p>
        <SpaceCreator focus onCreated={onDone} onCancel={onDone} />
      </div>
    </div>
  );
}

/** A brief as a card's preview: its words without the headings, and commas where it used dashes. */
function preview(brief: string): string {
  const words = excerpt(brief.replace(/^\s{0,3}#{1,6}\s.*$/gm, ""), 140) || excerpt(brief, 140);
  return words.replace(/\s*—\s*/g, ", ");
}

function SpaceStatusTag({ doing, openDecisions, openCount }: { readonly doing: number; readonly openDecisions: number; readonly openCount: number }) {
  if (doing > 0) {
    return (
      <ToneTag tone="blue" dot>
        {doing} in progress
      </ToneTag>
    );
  }
  if (openDecisions > 0) {
    return <ToneTag tone="amber">{plural(openDecisions, "open decision")}</ToneTag>;
  }
  return <ToneTag tone={openCount > 0 ? "blue" : "emerald"}>{openCount > 0 ? `${String(openCount)} open` : "Clear"}</ToneTag>;
}

/** One space as a hairline-separated database row with meshy mark, 1-line brief, next up, status, and open count. */
function SpaceTableRow({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const decisions = useItems("decision", space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const openDecisions = decisions.filter(isOpenDecision).length;
  const brief = preview(parseSpaceBody(space.body).brief);
  const top = topTask(tasks);

  return (
    <tr
      onClick={onOpen}
      className="cursor-pointer border-b border-line transition-[background-color] duration-hover ease-out hover-fine:bg-wash"
    >
      <td className="py-1.5 ps-0.5 pe-4 align-middle">
        <Tile
          variant="row"
          aria-label={`Open ${space.fields.name}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          className="flex w-full min-w-0 items-center gap-3"
        >
          <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="md" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-nav text-ink">{space.fields.name}</span>
            <span className="truncate text-caption text-ink-3">{brief || "No brief yet."}</span>
          </span>
        </Tile>
      </td>
      <td className="px-4 py-3.5 align-middle @max-room-narrow/horizon:hidden">
        {top ? <p className="truncate text-body-sm text-ink-2">{top.fields.title}</p> : <p className="truncate text-body-sm text-ink-3">Everything done</p>}
      </td>
      <td className="px-4 py-3.5 align-middle">
        <SpaceStatusTag doing={doing} openDecisions={openDecisions} openCount={open.length} />
      </td>
      <td className="py-3.5 ps-4 pe-2.5 text-end align-middle @max-room-narrow/horizon:hidden">
        <span className="text-body-sm text-ink tabular-nums">{open.length}</span>
      </td>
    </tr>
  );
}

/** One space as a card: its meshy mark, its name and a line of its brief, how much is open and what is next. */
function SpaceCard({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const decisions = useItems("decision", space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const openDecisions = decisions.filter(isOpenDecision).length;
  const brief = preview(parseSpaceBody(space.body).brief);
  const top = topTask(tasks);
  return (
    <Card padding="none" clip className="h-full">
      <Tile variant="row" onClick={onOpen} aria-label={`Open ${space.fields.name}`} className="h-full">
        <span className="flex h-full min-h-36 min-w-0 flex-col gap-3 py-1">
          <span className="flex items-start justify-between gap-3">
            <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="md" />
            <SpaceStatusTag doing={doing} openDecisions={openDecisions} openCount={open.length} />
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

/** Every space in a hairline-divided table (or card grid) with a view switch. */
export function SpacesDirectory({ spaces, onOpen }: { spaces: readonly Space[]; onOpen: (id: SpaceId) => void }) {
  const { setViewContext } = useShell();
  const [making, setMaking] = useState(false);
  const [view, setView] = useState<DirectoryView>("table");
  const tasks = useItems("task").filter((task) => task.spaceId !== null && isOpenTask(task));
  const empty = spaces.length === 0;

  useEffect(() => {
    setViewContext({ tab: "All spaces", spaceName: null, itemTitle: null });
  }, [setViewContext]);

  const controls = empty ? null : (
    <>
      <Segmented
        label="Spaces layout"
        value={view}
        options={VIEW_OPTIONS}
        onValueChange={(next) => {
          setView(next === "cards" ? "cards" : "table");
        }}
      />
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
    </>
  );

  return (
    <Workbench>
      <WorkbenchHeader
        title="Spaces"
        icon={<RoomIcon room="space" />}
        {...(tasks.length > 0 ? { meta: plural(tasks.length, "open task") } : {})}
        actions={controls}
      />
      <WorkbenchBody>
        {empty ? (
          <FirstSpace onCreated={onOpen} />
        ) : (
          <>
            <div className="hidden items-center justify-between gap-2 pb-4 max-sheet:flex">{controls}</div>
            {making ? (
              <NewSpaceCard
                onDone={() => {
                  setMaking(false);
                }}
              />
            ) : null}
            {view === "table" ? (
              <div className="w-full overflow-x-auto">
                <table aria-label="Spaces" className="w-full table-fixed border-collapse text-start">
                  <colgroup>
                    <col className="w-[40%] @max-room-narrow/horizon:w-[64%]" />
                    <col className="w-[34%] @max-room-narrow/horizon:hidden" />
                    <col className="w-[16%] @max-room-narrow/horizon:w-[36%]" />
                    <col className="w-[10%] @max-room-narrow/horizon:hidden" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-line">
                      <th scope="col" className="py-2.5 ps-2.5 pe-4 text-start text-caption text-ink-3">
                        Space
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-start text-caption text-ink-3 @max-room-narrow/horizon:hidden">
                        Next up
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-start text-caption text-ink-3">
                        Status
                      </th>
                      <th scope="col" className="py-2.5 ps-4 pe-2.5 text-end text-caption text-ink-3 @max-room-narrow/horizon:hidden">
                        Open
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {spaces.map((space) => (
                      <SpaceTableRow
                        key={space.id}
                        space={space}
                        onOpen={() => {
                          onOpen(space.id);
                        }}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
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
              </ul>
            )}
          </>
        )}
      </WorkbenchBody>
    </Workbench>
  );
}
