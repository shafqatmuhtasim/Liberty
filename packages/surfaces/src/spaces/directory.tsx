import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Monogram, SpaceOrb, Tile, cn } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { create } from "@liberty/domain";
import { ArrowUpRightIcon, PlusIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Empty } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { parseSpaceBody } from "../shell/space-tabs";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Space } from "./model";
import { excerpt, isOpenTask, plural, topTask } from "./model";

const HUES = [
  { hue: 24, name: "Clay" },
  { hue: 70, name: "Ochre" },
  { hue: 150, name: "Moss" },
  { hue: 205, name: "Lake" },
  { hue: 262, name: "Dusk" },
  { hue: 330, name: "Rose" },
] as const;

/** A name and a hue, and the space exists: a room of its own with an orb in that colour. */
function NewSpaceCard({ onDone }: { onDone: () => void }) {
  const commit = useCommit();
  const [name, setName] = useState("");
  const [hue, setHue] = useState<number>(HUES[3].hue);
  const called = name.trim();
  return (
    <Card padding="none" className="h-full">
      <form
        aria-label="New space"
        className="arrive flex h-full min-h-60 flex-col gap-4 p-4.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!called) return;
          void commit(`Made ${called}`, create("space", null, { name: called, accentHue: hue, texture: "plain", effect: null, layout: [] }));
          onDone();
        }}
      >
        <div className="flex items-center gap-3.5">
          <SpaceOrb space={hue} size="lg" lit />
          <div className="min-w-0 flex-1">
            <p className="text-body font-medium text-ink">New space</p>
          </div>
        </div>
        <Field
          label="Space name"
          placeholder="Space name"
          autoComplete="off"
          // The card opens because you asked for it: the name is the next thing you type.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className="w-full"
        />
        <div>
          <p className="mb-1.5 text-caption font-medium text-ink-3">Accent</p>
          <div role="radiogroup" aria-label="Accent" className="flex flex-wrap items-center gap-1">
            {HUES.map((each) => (
              <IconButton
                key={each.hue}
                role="radio"
                aria-checked={hue === each.hue}
                label={each.name}
                pressed={hue === each.hue}
                icon={<SpaceOrb space={each.hue} size="sm" lit={hue === each.hue} />}
                onClick={() => {
                  setHue(each.hue);
                }}
              />
            ))}
          </div>
        </div>
        <div className="mt-auto flex items-center gap-2 border-t border-line pt-3.5">
          <Button type="submit" variant="primary" size="sm" icon={<PlusIcon />} disabled={!called}>
            Create space
          </Button>
          <Button variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** One space in the directory: its orb and name, a line of its brief, and how much is open. */
function SpaceCard({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const brief = excerpt(parseSpaceBody(space.body).brief, 160);
  const top = topTask(tasks);
  return (
    <Tile onClick={onOpen} aria-label={`Open ${space.fields.name}`} className="h-full">
      <span className="flex h-full min-h-36 flex-col gap-3.5 p-1.5">
        <span className="flex items-center gap-3.5">
          <SpaceOrb space={orbOf(space)} size="lg" lit />
          <span className="min-w-0 flex-1 truncate text-body-lg font-medium tracking-tight text-ink">{space.fields.name}</span>
          <ArrowUpRightIcon size={16} aria-hidden="true" className="shrink-0 text-ink-4" />
        </span>
        <span className={cn("line-clamp-2 text-label text-pretty", brief ? "text-ink-2" : "text-ink-3")}>{brief || (top ? `Next: ${top.fields.title}` : "No brief yet.")}</span>
        <span className="mt-auto flex items-center gap-2 border-t border-line pt-3 text-caption text-ink-3 tabular-nums">
          <span>{open.length === 0 ? "Clear" : plural(open.length, "open task")}</span>
          {doing > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-accent-text">{doing} in progress</span>
            </>
          ) : null}
        </span>
      </span>
    </Tile>
  );
}

/** Every space on a calm two-column grid. */
export function SpacesDirectory({ spaces, onOpen }: { spaces: readonly Space[]; onOpen: (id: SpaceId) => void }) {
  const { setViewContext } = useShell();
  const [making, setMaking] = useState(false);
  const tasks = useItems("task").filter((task) => task.spaceId !== null && isOpenTask(task));

  useEffect(() => {
    setViewContext({ tab: "All spaces", spaceName: null, itemTitle: null });
  }, [setViewContext]);

  return (
    <Workbench>
      <WorkbenchHeader
        title="Spaces"
        leading={
          <Monogram size="md" current>
            <RoomIcon room="space" size={20} />
          </Monogram>
        }
        subtitle={<span className="tabular-nums">{`${plural(spaces.length, "space")} · ${plural(tasks.length, "open task")}`}</span>}
        actions={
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
        }
      />
      <WorkbenchBody>
        {spaces.length === 0 && !making ? (
          <Card variant="inset" padding="none">
            <Empty icon={<SquaresFourIcon />} title="No spaces yet" line="A space holds one area of your life: its tasks, docs and decisions.">
              <Button
                variant="primary"
                size="sm"
                icon={<PlusIcon />}
                onClick={() => {
                  setMaking(true);
                }}
              >
                New space
              </Button>
            </Empty>
          </Card>
        ) : (
          <ul aria-label="Spaces" className="mx-auto grid max-w-room grid-cols-2 gap-5 @max-room-narrow/horizon:grid-cols-1">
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
              <li className="arrive min-w-0">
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
