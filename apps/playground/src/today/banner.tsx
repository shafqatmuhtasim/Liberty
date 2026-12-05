import { Button, Counter, IconButton, Pill, Popover, Ring, Scenery, SceneryPicker, SceneryTitle, Segmented } from "@liberty/ds";
import { CheckCircleIcon, ImageIcon, StopIcon } from "@phosphor-icons/react";
import { startTransition, useOptimistic } from "react";
import { PICKER_GROUPS, SCENERY, sceneryById } from "../scenery/images";
import type { SceneryGroup } from "../scenery/images";
import { clock, useNow } from "./clock";
import { GlyphPopover, isSpaceKey } from "./space-glyph";
import { ENERGY, ENERGY_LINE, NOW, ROOMS, ROOM_TITLE } from "./data";
import { useToday } from "./today-context";
import type { Energy } from "./types";

function AgentCounter() {
  const { state } = useToday();
  const now = useNow();
  return <Counter label="Agents have been running for" value={clock((now - state.agentStart) / 1000)} />;
}

/** Two coding agents: one working, one done. The pill says so, and opens the detail. */
function AgentsPill() {
  const { api } = useToday();
  return (
    <Popover
      label="Coding agents"
      trigger={
        <Pill variant="glass" as="button" leading={<Ring value={62} />}>
          2 agents
          <AgentCounter />
        </Pill>
      }
    >
      <Popover.Header title="Coding agents" meta="1 of 2 done" />
      <div className="flex items-center gap-2.75 rounded-md p-2.5 text-label font-medium">
        <Ring value={62} />
        <div className="min-w-0 flex-1">
          <p>Claude Code in vaultshop</p>
          <p className="text-label font-normal text-ink-3">Tracing the sign save path</p>
        </div>
        <Button variant="ghost" size="xs" onClick={api.whileIWait}>
          While I wait
        </Button>
      </div>
      <div className="flex items-center gap-2.75 rounded-md p-2.5 text-label font-medium">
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
  const current = state.scenes[state.room] ?? "";
  return (
    <Popover
      label={`Scenery for ${name}`}
      size="sm"
      align="start"
      open={api.sceneryOpen}
      onOpenChange={api.setSceneryOpen}
      trigger={
        <Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
          Scenery
        </Pill>
      }
    >
      <Popover.Header title={`Scenery for ${name}`} />
      <SceneryPicker
        groups={PICKER_GROUPS}
        value={current}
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

/** The banner across the top of a room: its picture, the pills, the greeting and, on Today, the energy switch. */
export function Banner() {
  const { state, dispatch } = useToday();
  const [energy, setEnergy] = useOptimistic(state.energy);
  const image = sceneryById(state.scenes[state.room] ?? "");
  const [title, line] = state.room === "today" ? (["Good morning.", ENERGY_LINE[state.energy]] as const) : ROOM_TITLE[state.room];
  return (
    <Scenery
      src={image.src}
      blurSrc={image.blur}
      position={image.banner}
      focus={image.focus}
      zoom={image.zoom}
      ink={image.ink}
      top={
        <>
          <Pill variant="glass">{NOW.date}</Pill>
          <SceneryPopover />
          {isSpaceKey(state.room) ? <GlyphPopover space={state.room} /> : null}
          <div className="ms-auto flex items-center gap-2">
            <TimerPill />
            <AgentsPill />
          </div>
        </>
      }
      head={
        <>
          <SceneryTitle title={title} subtitle={line} />
          {state.room === "today" ? (
            <Segmented
              label="Energy today"
              variant={image.ink === "light" ? "glass" : "sunken"}
              value={energy}
              options={ENERGY.map((option) => ({ value: option.value, label: option.label }))}
              onValueChange={(value) => {
                startTransition(() => {
                  setEnergy(value as Energy);
                  dispatch({ type: "energy", value: value as Energy });
                });
              }}
              className="mb-0.5"
            />
          ) : null}
        </>
      }
    />
  );
}
