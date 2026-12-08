import { useItems } from "@liberty/client";
import { Button, Field, IconButton, SceneryTitle, SpaceOrb, Tile } from "@liberty/ds";
import type { Item, SpaceId } from "@liberty/domain";
import { create } from "@liberty/domain";
import { ArrowLeftIcon, ChatCircleDotsIcon, ListChecksIcon, PlusIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { RoomHeader } from "../scenery/room-header";
import { useCommit } from "../shell/actions";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { ModuleBlockSlot, useModuleBlock } from "../shell/modules";
import { Empty, RoomBody, SectionHead, Sep, Tally } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { ActiveWork, isOpenTask, topTask } from "./active-work";
import { Decisions, isOpenDecision } from "./decisions";
import { SpaceLedger } from "./space-ledger";

type Space = Item<"space">;

const HUES = [
  { hue: 24, name: "Clay" },
  { hue: 70, name: "Ochre" },
  { hue: 150, name: "Moss" },
  { hue: 205, name: "Lake" },
  { hue: 262, name: "Dusk" },
  { hue: 330, name: "Rose" },
] as const;

/** A name and a hue, and the space exists: a room of its own with an orb in that colour. */
function NewSpace({ onDone }: { onDone: () => void }) {
  const commit = useCommit();
  const [name, setName] = useState("");
  const [hue, setHue] = useState<number>(HUES[3].hue);
  return (
    <form
      className="arrive flex h-full flex-col gap-3 rounded-lg bg-sunken p-4 shadow-hairline"
      onSubmit={(event) => {
        event.preventDefault();
        const called = name.trim();
        if (!called) return;
        void commit(`Made ${called}`, create("space", null, { name: called, accentHue: hue, texture: "plain", effect: null, layout: [] }));
        onDone();
      }}
    >
      <div className="flex items-center gap-2.5">
        <SpaceOrb space={hue} size="md" lit />
        <Field
          label="Space name"
          placeholder="Name the space"
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className="min-w-0 flex-1"
        />
      </div>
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
      <div className="mt-auto flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!name.trim()}>
          Make the space
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** One space on the overview: its orb, what is open, and the one thing it is on. */
function SpaceCard({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const tasks = useItems("task", space.id);
  const decisions = useItems("decision", space.id);
  const open = tasks.filter(isOpenTask).length;
  const calls = decisions.filter(isOpenDecision).length;
  const top = topTask(tasks);
  return (
    <Tile onClick={onOpen} className="h-full min-h-40">
      <span className="flex h-full flex-col">
        <span className="flex items-center gap-3">
          <SpaceOrb space={orbOf(space)} size="lg" lit />
          <span className="min-w-0 flex-1 truncate text-title-sm font-medium text-ink">{space.fields.name}</span>
        </span>
        <span className="mt-4 flex-1">
          <span className="block text-caption text-ink-3">On now</span>
          <span className="mt-0.5 line-clamp-2 block text-body-sm font-medium text-ink-2">{top ? top.fields.title : "Nothing open"}</span>
        </span>
        <span className="mt-4 flex items-center gap-2 text-label text-ink-3 tabular-nums">
          <span>{open} open</span>
          <Sep />
          <span>
            {calls} {calls === 1 ? "open call" : "open calls"}
          </span>
        </span>
      </span>
    </Tile>
  );
}

function Overview({ spaces, onOpen }: { spaces: readonly Space[]; onOpen: (id: SpaceId) => void }) {
  const { sceneryFor } = useShell();
  const [making, setMaking] = useState(false);
  return (
    <>
      <RoomHeader scenery={sceneryFor("space")} top={<TopBar room="space" />} head={<SceneryTitle title="Spaces" subtitle="A room for each part of your life, each with its own thread with Liber." />} />
      <RoomBody>
        <section aria-label="Spaces">
          <SectionHead title="Your spaces">
            <div className="flex items-center gap-3">
              <Tally>{spaces.length}</Tally>
              {making ? null : (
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
              )}
            </div>
          </SectionHead>
          {spaces.length === 0 && !making ? (
            <Empty icon={<SquaresFourIcon />} title="No spaces yet" line="Make one for a project, a game or a part of life." />
          ) : (
            <ul className="grid grid-cols-2 gap-3 @max-room-narrow/horizon:grid-cols-1">
              {spaces.map((space) => (
                <li key={space.id} className="arrive">
                  <SpaceCard
                    space={space}
                    onOpen={() => {
                      onOpen(space.id);
                    }}
                  />
                </li>
              ))}
              {making ? (
                <li>
                  <NewSpace
                    onDone={() => {
                      setMaking(false);
                    }}
                  />
                </li>
              ) : null}
            </ul>
          )}
        </section>
      </RoomBody>
    </>
  );
}

/** The releases module stores each step as this kind. Spelled out here: surfaces read modules only through their blocks. */
const RELEASE_CHECK = "releases/release_check";

/** A Minecraft space, or one already tracking a release, shows the checklist; any other space can ask for it. */
function useReleaseChecklist(space: Space): { readonly available: boolean; readonly shown: boolean; show(): void } {
  const available = useModuleBlock("releases", "checklist") !== null;
  const tracking = useItems(RELEASE_CHECK, space.id).length > 0;
  const [asked, setAsked] = useState(false);
  return {
    available,
    shown: available && (asked || tracking || space.fields.name.trim().toLowerCase() === "minecraft"),
    show() {
      setAsked(true);
    },
  };
}

function Workbench({ space, onBack }: { space: Space; onBack: () => void }) {
  const { sceneryFor, stream, openLiber } = useShell();
  const release = useReleaseChecklist(space);
  const open = useItems("task", space.id).filter(isOpenTask).length;
  const calls = useItems("decision", space.id).filter(isOpenDecision).length;
  const talking = stream.stream === "space" && stream.spaceId === space.id;
  return (
    <>
      <RoomHeader
        scenery={sceneryFor("space")}
        top={<TopBar room="space" title={space.fields.name} orb={orbOf(space)} />}
        head={
          <>
            <SceneryTitle
              title={space.fields.name}
              subtitle={`${String(open)} open, ${String(calls)} ${calls === 1 ? "call" : "calls"} to make. Liber keeps this space’s thread apart from the rest.`}
            />
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="md" icon={<ArrowLeftIcon />} onClick={onBack}>
                All spaces
              </Button>
              <Button
                variant="primary"
                size="md"
                icon={<ChatCircleDotsIcon />}
                onClick={() => {
                  openLiber({ stream: "space", spaceId: space.id });
                }}
              >
                {talking ? "Talking here" : `Talk to Liber in ${space.fields.name}`}
              </Button>
              {release.available && !release.shown ? (
                <Button variant="secondary" size="md" icon={<ListChecksIcon />} onClick={release.show}>
                  Release checklist
                </Button>
              ) : null}
            </div>
          </>
        }
      />
      <RoomBody>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,17.5rem)] items-start gap-7 @max-room-narrow/horizon:grid-cols-1">
          <div className="flex min-w-0 flex-col gap-7">
            <ActiveWork space={space} />
            {release.shown ? (
              <section aria-label="Release checklist" className="arrive">
                <ModuleBlockSlot moduleId="releases" blockId="checklist" space={space.id} params={{ spaceId: space.id }} live done="Checklist updated" />
              </section>
            ) : null}
            <Decisions space={space} />
          </div>
          <SpaceLedger space={space} />
        </div>
      </RoomBody>
    </>
  );
}

/** Spaces: the overview of every space, or one space's workbench with its work, its calls, its notes and its people. */
export function SpacesRoom() {
  const { spaceId, openSpace, closeSpace } = useShell();
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const space = spaces.find((each) => each.id === spaceId);
  if (!space) {
    return (
      <Overview
        spaces={spaces}
        onOpen={(id) => {
          openSpace(id);
        }}
      />
    );
  }
  return (
    <Workbench
      space={space}
      onBack={() => {
        closeSpace();
      }}
    />
  );
}
