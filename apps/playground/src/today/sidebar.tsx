import { CommandBar, CommandBarField, IconButton, Mark, NavItem, Presence, SpaceOrb, toast } from "@liberty/ds";
import type { CommandGroup } from "@liberty/ds";
import { GearSixIcon, PlusIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { ROOMS, SPACE_RAIL } from "./data";
import { RoomIcon } from "./icons";
import { useToday } from "./today-context";
import type { RoomId } from "./types";

/** The lamp that says Lockdown is thrown. */
function Lamp() {
  return <span role="img" aria-label="On" className="block size-1.75 rounded-full bg-led-on shadow-led-on" />;
}

/** The left edge on a desktop: the mark, the search, the rooms and the spaces. */
export function Sidebar({ commands }: { commands: readonly CommandGroup[] }) {
  const { state, api } = useToday();
  const unread = state.signals.filter((signal) => signal.unread).length;
  const locked = state.lock !== null;

  const go = (room: RoomId) => () => {
    api.go(room);
  };
  const room = (id: RoomId, extra: { trailing?: ReactNode; badge?: number } = {}) => (
    <NavItem
      key={id}
      label={ROOMS[id].name}
      current={state.room === id}
      held={locked && id === "inbox"}
      onClick={go(id)}
      icon={<RoomIcon room={id} />}
      activeIcon={<RoomIcon room={id} filled />}
      {...(extra.badge ? { badge: extra.badge, badgeLabel: `${String(extra.badge)} need you` } : {})}
      {...(extra.trailing ? { trailing: extra.trailing } : {})}
    />
  );

  return (
    <aside aria-label="Liberty" className="flex w-(--container-sidebar) shrink-0 flex-col ps-3.5 pe-3 pt-2 pb-1.5 max-sheet:hidden">
      <div className="flex h-10 items-center gap-2.25 px-1.5 text-ink">
        <span aria-hidden="true" className="size-5">
          <Mark brand="liberty" />
        </span>
        <span className="text-body font-medium tracking-tight">Liberty</span>
      </div>
      <div className="mt-2.5 mb-3.5">
        <CommandBar
          label="Commands"
          placeholder="Jump somewhere, lock in, or tell Liber"
          groups={commands}
          trailing={{ heading: "Liber", label: (text) => `Tell Liber: ${text}`, onSelect: api.tell, icon: <Presence size="sm" /> }}
        >
          <CommandBarField size="sm">Search or tell Liber</CommandBarField>
        </CommandBar>
      </div>
      <nav aria-label="Rooms" className="flex flex-col gap-px">
        {room("today")}
        {room("inbox", locked ? { trailing: "Held" } : { badge: unread })}
        {room("learn")}
        {room("lockdown", { trailing: locked ? <Lamp /> : "Off" })}
      </nav>
      <div className="mt-5.5 mb-1.5 flex items-center justify-between ps-2.5 text-caption font-medium text-ink-3">
        <h2 className="font-medium">Spaces</h2>
        <IconButton
          label="Add a space"
          icon={<PlusIcon size={14} />}
          className="size-6.5"
          onClick={() => {
            toast("Spaces are built in for this preview.");
          }}
        />
      </div>
      <nav aria-label="Spaces" className="flex flex-col gap-px">
        {SPACE_RAIL.map((id) => {
          const focus = locked && id === "minecraft";
          return (
            <NavItem
              key={id}
              label={ROOMS[id].name}
              current={state.room === id}
              held={locked && !focus}
              onClick={go(id)}
              icon={<SpaceOrb space={id} size="sm" lit={state.room === id} dim={locked && !focus} />}
              {...(focus ? { trailing: "In focus" } : {})}
            />
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-px">
        <NavItem
          label="Settings"
          icon={<GearSixIcon size={17} />}
          onClick={() => {
            toast("Settings are not built in this preview.");
          }}
        />
      </div>
    </aside>
  );
}
