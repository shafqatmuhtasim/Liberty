import { Button, Counter, Dot, IconButton, Mark, Pill, Popover, Ring, Scenery, SceneryPicker, SceneryTitle, SpaceOrb, cn, useSheet } from "@liberty/ds";
import { CheckCircleIcon, ImageIcon, StopIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { PICKER_GROUPS, SCENERY, sceneryById } from "../scenery/images";
import type { SceneryGroup } from "../scenery/images";
import { clock, useNow } from "./clock";
import { ROOMS, ROOM_TITLE } from "./data";
import { RoomIcon } from "./icons";
import { isSpaceKey } from "./space";
import { useToday } from "./today-context";

function AgentCounter() {
  const { state } = useToday();
  const now = useNow();
  return <Counter label="Claude Code has been working for" value={clock((now - state.agentStart) / 1000)} />;
}

/** Two coding agents: one working, one done. The pill says so, and opens the detail. */
function AgentsPill() {
  const { api } = useToday();
  return (
    <Popover
      label="Coding agents"
      align="end"
      trigger={
        <Pill variant="glass" as="button" leading={<Dot variant="live" />}>
          <span className="font-medium text-ink">Claude Code</span>
          <AgentCounter />
        </Pill>
      }
    >
      <Popover.Header title="Coding agents" meta="1 of 2 done" />
      <div className="flex items-center gap-2.75 rounded-sm p-2.5 text-label font-medium">
        <Ring value={62} />
        <div className="min-w-0 flex-1">
          <p>Claude Code in vaultshop</p>
          <p className="text-label font-normal text-ink-3">Tracing the sign save path</p>
        </div>
        <Button variant="ghost" size="xs" onClick={api.whileIWait}>
          While I wait
        </Button>
      </div>
      <div className="flex items-center gap-2.75 rounded-sm p-2.5 text-label font-medium">
        <span aria-hidden="true" className="grid text-positive">
          <CheckCircleIcon size={22} weight="fill" />
        </span>
        <div className="min-w-0 flex-1">
          <p>Codex in zitemaker-site</p>
          <p className="text-label font-normal text-ink-3">4 files changed, ready for review</p>
        </div>
        <Button variant="ghost" size="xs" onClick={api.reviewLater}>
          Review later
        </Button>
      </div>
    </Popover>
  );
}

/** The focus timer: what you are on, the time left, and a way to stop. */
function TimerPill() {
  const { state, dispatch } = useToday();
  const now = useNow();
  if (!state.timer) return null;
  return (
    <Pill
      variant="glass"
      trailing={
        <IconButton
          label="Stop focus timer"
          icon={<StopIcon weight="fill" size={13} />}
          onClick={() => {
            dispatch({ type: "stop-timer" });
          }}
        />
      }
    >
      <Counter label="Focus timer" value={clock((state.timer.until - now) / 1000)} />
      <span className="max-w-37.5 truncate font-normal text-ink-3">{state.timer.label}</span>
    </Pill>
  );
}

/** The scenery popover: pick the picture for this room, or one set for every room. */
function SceneryPopover() {
  const { state, api, dispatch } = useToday();
  const name = ROOMS[state.room].name;
  return (
    <Popover
      label={`Scenery for ${name}`}
      size="sm"
      align="end"
      open={api.sceneryOpen}
      onOpenChange={api.setSceneryOpen}
      trigger={
        <Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
          <span className="max-sheet:sr-only">Scenery</span>
        </Pill>
      }
    >
      <Popover.Header title={`Scenery for ${name}`} />
      <SceneryPicker
        groups={PICKER_GROUPS}
        value={state.scenes[state.room] ?? ""}
        onValueChange={(id) => {
          dispatch({ type: "scenery", id });
        }}
        onUseEverywhere={(group) => {
          api.sceneryEverywhere(SCENERY.filter((image) => image.group === (group.title as SceneryGroup)).map((image) => image.id));
        }}
      />
    </Popover>
  );
}

/** The bar along the top of a room: where you are, and at the end the timer, the scenery and the agents. */
function TopBar() {
  const { state } = useToday();
  const phone = useSheet();
  return (
    <div className="flex h-10 w-full items-center gap-2.5 ps-4 text-label @max-scenery-narrow:ps-2">
      {phone ? (
        <span aria-hidden="true" className="size-5.5 text-ink group-data-[ink=light]/scenery:text-ink-inverse">
          <Mark brand="liberty" />
        </span>
      ) : null}
      <span className={cn("flex items-center gap-2 font-medium text-ink group-data-[ink=light]/scenery:text-ink-inverse", phone && "sr-only")}>
        {isSpaceKey(state.room) ? <SpaceOrb space={state.room} size="sm" lit /> : <RoomIcon room={state.room} size={16} />}
        {ROOMS[state.room].name}
      </span>
      <div className="ms-auto flex items-center gap-2">
        <TimerPill />
        <SceneryPopover />
        <AgentsPill />
      </div>
    </div>
  );
}

interface RoomHeaderProps {
  /** What sits at the foot of the picture: the greeting and anything beside it. */
  head: ReactNode;
}

/** The picture of a room, feathered into the canvas, with its top bar and head. Paper is the canvas itself, with a fine grain. */
export function RoomHeader({ head }: RoomHeaderProps) {
  const { state } = useToday();
  const image = sceneryById(state.scenes[state.room] ?? "");
  return (
    <div className="@container relative">
      {image.src ? (
        <Scenery src={image.src} blurSrc={image.blur} position={image.banner} focus={image.focus} zoom={image.zoom} ink={image.ink} top={<TopBar />} head={head} />
      ) : (
        <div data-ink="dark" className="group/scenery relative flex scenery-height flex-col justify-between px-4 pt-4 pb-1 @max-scenery-narrow:h-(--scenery-narrow)">
          <i aria-hidden="true" className="paper-grain pointer-events-none absolute inset-0" />
          <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <TopBar />
          </div>
          <div className="relative flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 @max-scenery-narrow:px-2">{head}</div>
        </div>
      )}
    </div>
  );
}

/** A room that is a title and one line: every room but Today and Lockdown. */
export function PlainHead() {
  const { state } = useToday();
  if (state.room === "today" || state.room === "lockdown") return null;
  const [title, line] = ROOM_TITLE[state.room];
  return <SceneryTitle title={title} subtitle={line} />;
}
