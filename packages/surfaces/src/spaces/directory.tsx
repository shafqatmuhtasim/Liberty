import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Monogram, SpaceOrb, Tile } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { create } from "@liberty/domain";
import { ArrowUpRightIcon, ChatCircleDotsIcon, CheckSquareIcon, LightningIcon, PlusIcon, SignpostIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Empty } from "../shell/parts";
import { useSignals } from "../shell/signals";
import { orbOf } from "../shell/space-look";
import { MetricGrid, MetricTile, Workbench, WorkbenchBody, WorkbenchHeader, WorkbenchSection } from "../shell/workbench";
import type { Space } from "./model";
import { isOpenDecision, isOpenTask, plural, topTask } from "./model";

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
            <p className="text-caption text-ink-3">A room for a project, a game or a part of life.</p>
          </div>
        </div>
        <Field
          label="Space name"
          placeholder="Name the space"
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

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 border-s border-line ps-3 first:border-s-0 first:ps-0">
      <span className="text-body-lg font-medium tracking-tight text-ink tabular-nums">{value}</span>
      <span className="truncate text-caption text-ink-3">{label}</span>
    </span>
  );
}

/** One space in the directory: its orb, the one thing it is on, and four readings along its floor. */
function SpaceCard({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const decisions = useItems("decision", space.id);
  const docs = useItems("note", space.id);
  const signals = useSignals(space.id);
  const open = tasks.filter(isOpenTask);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const calls = decisions.filter(isOpenDecision).length;
  const urgent = signals.filter((signal) => signal.urgency === "now").length;
  const top = topTask(tasks);
  return (
    <Tile onClick={onOpen} aria-label={`Open ${space.fields.name}`} className="h-full">
      <span className="flex h-full min-h-56 flex-col">
        <span className="flex items-start gap-3.5">
          <SpaceOrb space={orbOf(space)} size="lg" lit />
          <span className="min-w-0 flex-1 pt-0.5">
            <span className="block truncate text-title-sm font-medium tracking-tight text-ink">{space.fields.name}</span>
            <span className="mt-0.5 block truncate text-label text-ink-3 tabular-nums">
              {doing > 0 ? `${plural(doing, "task")} in progress` : open.length > 0 ? `${plural(open.length, "task")} waiting` : "All clear"}
            </span>
          </span>
          <ArrowUpRightIcon size={16} aria-hidden="true" className="mt-1 shrink-0 text-ink-4" />
        </span>
        <span className="mt-5 flex flex-1 flex-col rounded-sm bg-sunken px-3.5 py-3 shadow-hairline">
          <span className="flex items-center gap-1.5 text-caption font-medium text-ink-3">
            <LightningIcon size={12} weight={top?.fields.state === "doing" ? "fill" : "regular"} aria-hidden="true" />
            {top?.fields.state === "doing" ? "In focus" : "Up next"}
          </span>
          <span className="mt-1 line-clamp-2 text-body-sm font-medium text-pretty text-ink">{top ? top.fields.title : "Nothing open. A good moment to plan the next move."}</span>
        </span>
        <span className="mt-4 grid grid-cols-4 gap-3 border-t border-line pt-3.5">
          <Stat value={open.length} label="Open tasks" />
          <Stat value={calls} label="Decisions" />
          <Stat value={docs.length} label="Docs" />
          <Stat value={urgent} label="Urgent" />
        </span>
      </span>
    </Tile>
  );
}

/** Every space as a card on an architectural grid, with the totals across all of them on top. */
export function SpacesDirectory({ spaces, onOpen }: { spaces: readonly Space[]; onOpen: (id: SpaceId) => void }) {
  const { openLiber, setViewContext } = useShell();
  const [making, setMaking] = useState(false);
  const tasks = useItems("task").filter((task) => task.spaceId !== null && isOpenTask(task));
  const calls = useItems("decision").filter(isOpenDecision).length;
  const signals = useSignals().filter((signal) => signal.spaceId !== null);
  const urgent = signals.filter((signal) => signal.urgency === "now").length;
  const doing = tasks.filter((task) => task.fields.state === "doing").length;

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
        subtitle={`${plural(spaces.length, "space")} · ${plural(tasks.length, "open task")} · ${plural(calls, "call")} to make`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<ChatCircleDotsIcon />}
              onClick={() => {
                openLiber();
              }}
            >
              Ask Liber
            </Button>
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
        }
      />
      <WorkbenchBody>
        <div className="flex flex-col gap-10">
          <MetricGrid>
            <MetricTile label="Spaces" value={spaces.length} icon={<SquaresFourIcon size={14} />} caption="Each with its own thread with Liber" />
            <MetricTile label="Open tasks" value={tasks.length} tone={doing > 0 ? "accent" : "plain"} icon={<CheckSquareIcon size={14} />} caption={`${String(doing)} in progress`} />
            <MetricTile label="Open decisions" value={calls} icon={<SignpostIcon size={14} />} caption={calls === 0 ? "Nothing waiting on a call" : "Waiting on a call"} />
            <MetricTile
              label="Urgent signals"
              value={urgent}
              tone={urgent > 0 ? "attention" : "positive"}
              icon={<LightningIcon size={14} />}
              caption={`${plural(signals.length, "signal")} across spaces`}
            />
          </MetricGrid>

          <WorkbenchSection
            title="Your spaces"
            description="A room for each part of your life. Open one to work in it: tasks, docs, decisions, signals and people in one place."
            actions={
              making ? null : (
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<PlusIcon />}
                  onClick={() => {
                    setMaking(true);
                  }}
                >
                  New space
                </Button>
              )
            }
          >
            {spaces.length === 0 && !making ? (
              <Card variant="inset" padding="none">
                <Empty icon={<SquaresFourIcon />} title="No spaces yet" line="Make one for a project, a game or a part of life.">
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
              <ul aria-label="Spaces" className="grid grid-cols-3 gap-4 @max-split/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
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
                  <li className="min-w-0">
                    <NewSpaceCard
                      onDone={() => {
                        setMaking(false);
                      }}
                    />
                  </li>
                ) : null}
              </ul>
            )}
          </WorkbenchSection>
        </div>
      </WorkbenchBody>
    </Workbench>
  );
}
