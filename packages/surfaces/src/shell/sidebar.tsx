import { useCards, useItems, useLockdownStatus } from "@liberty/client";
import { CommandBarField, Dot, IconButton, Mark, NavItem, SpaceOrb } from "@liberty/ds";
import { PlusIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { SceneryNavItem } from "./chrome";
import { ROOM_NAME, useShell } from "./context";
import type { RailRoom } from "./context";
import { RoomIcon } from "./icons";
import { orbOf } from "./space-look";
import { SystemNavItem } from "./system-popover";
import { agentName, useSystemStatus, workingAgents } from "./system";

/** The lamp that says Lockdown is thrown. */
function Lamp() {
  return <span role="img" aria-label="On" className="block size-1.75 rounded-full bg-led-on shadow-led-on" />;
}

/** The left edge on a desktop: the mark, the five rooms, your spaces, and at the foot the link and the scenery. */
export function Sidebar() {
  const { room, go, spaceId, openSpace, openLiber, setSpotlight } = useShell();
  const working = workingAgents(useSystemStatus());
  const workingWords = working.length === 1 && working[0] ? `${agentName(working[0].agent)} is working` : `${String(working.length)} agents are working`;
  const spaces = useItems("space");
  const cards = useCards();
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const urgent = cards.filter((card) => card.urgency === "now").length;
  const tasks = useItems("task");

  const roomItem = (id: RailRoom, extra: { trailing?: ReactNode; badge?: number; held?: boolean } = {}) => (
    <NavItem
      key={id}
      label={ROOM_NAME[id]}
      current={room === id && (id !== "space" || spaceId === null)}
      held={extra.held ?? false}
      onClick={() => {
        go(id);
      }}
      icon={<RoomIcon room={id} />}
      activeIcon={<RoomIcon room={id} filled />}
      {...(extra.badge ? { badge: extra.badge, badgeLabel: `${String(extra.badge)} need you now` } : {})}
      {...(extra.trailing ? { trailing: extra.trailing } : {})}
    />
  );

  return (
    <aside aria-label="Liberty" className="flex w-(--container-sidebar) shrink-0 flex-col ps-3.5 pe-3 pt-2 pb-2 max-sheet:hidden">
      <div className="flex h-10 items-center gap-2.25 px-1.5 text-ink">
        <span aria-hidden="true" className="size-5">
          <Mark brand="liberty" />
        </span>
        <span className="text-body font-medium tracking-tight">Liberty</span>
      </div>
      <CommandBarField
        size="sm"
        className="mt-3"
        onClick={() => {
          setSpotlight(true);
        }}
      >
        Search or jump
      </CommandBarField>
      <nav aria-label="Rooms" className="mt-3 flex flex-col gap-px">
        {roomItem("today", working.length > 0 ? { trailing: <Dot variant="accent" label={workingWords} /> } : {})}
        {roomItem("space")}
        {roomItem("learn")}
        {roomItem("inbox", locked ? { trailing: "Held", held: true } : { badge: urgent })}
        {roomItem("lockdown", { trailing: locked ? <Lamp /> : "Off" })}
      </nav>
      <div className="mt-5.5 mb-1.5 flex items-center justify-between ps-2.5 text-caption font-medium text-ink-3">
        <h2 className="font-medium">Spaces</h2>
        <IconButton
          label="Ask Liber for a new space"
          icon={<PlusIcon size={14} />}
          className="size-6.5"
          onClick={() => {
            openLiber();
          }}
        />
      </div>
      <nav aria-label="Spaces" className="flex flex-col gap-px">
        {spaces.length === 0 ? <p className="px-2.5 py-1.5 text-caption text-ink-3">No spaces yet.</p> : null}
        {[...spaces]
          .sort((a, b) => a.fields.name.localeCompare(b.fields.name))
          .map((space) => {
            const current = room === "space" && spaceId === space.id;
            const open = tasks.filter((task) => task.spaceId === space.id && (task.fields.state === "todo" || task.fields.state === "doing")).length;
            return (
              <NavItem
                key={space.id}
                label={space.fields.name}
                current={current}
                held={locked}
                onClick={() => {
                  openSpace(space.id);
                }}
                icon={<SpaceOrb space={orbOf(space)} size="sm" lit={current} dim={locked} />}
                {...(open > 0 ? { trailing: <span className="tabular-nums">{open}</span> } : {})}
              />
            );
          })}
      </nav>
      <div className="mt-auto flex flex-col gap-1">
        <SystemNavItem />
        <SceneryNavItem />
      </div>
    </aside>
  );
}
