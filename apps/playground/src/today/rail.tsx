import { CommandBar, Mark, Presence, RailItem, useSheet } from "@liberty/ds";
import type { CommandGroup } from "@liberty/ds";
import { MagnifyingGlassIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { RoomIcon } from "./icons";
import { ROOMS, SPACE_RAIL } from "./data";
import { SpaceGlyphView, isSpaceKey } from "./space-glyph";
import { useToday } from "./today-context";
import type { RoomId } from "./types";

function Rule() {
  return <span aria-hidden="true" className="my-1.25 h-px w-5.5 bg-line-2 max-sheet:hidden" />;
}

/** The rooms down the left edge; at 640px and below, along the bottom of the screen, with Liber as the last item. */
export function Rail({ commands }: { commands: readonly CommandGroup[] }) {
  const { state, api } = useToday();
  const phone = useSheet();
  const urgent = state.signals.filter((signal) => signal.urgent).length;

  const room = (id: RoomId) => (
    <RailItem
      key={id}
      label={ROOMS[id].name}
      current={state.room === id}
      icon={<RoomIcon room={id} />}
      activeIcon={<RoomIcon room={id} filled />}
      badge={id === "inbox" && urgent ? urgent : undefined}
      badgeLabel={`${urgent} need you`}
      onClick={() => {
        api.go(id);
      }}
    >
      {isSpaceKey(id) ? <SpaceGlyphView space={id} /> : undefined}
    </RailItem>
  );

  return (
    <nav
      aria-label="Rooms"
      className="z-10 flex flex-col items-center gap-1.25 py-1.5 max-sheet:flex-row max-sheet:justify-between max-sheet:gap-0 max-sheet:px-1 max-sheet:py-0"
    >
      <span aria-hidden="true" className="mb-1 grid size-9.5 place-items-center max-sheet:hidden">
        <Mark brand="liberty" faceted />
      </span>
      {room("today")}
      <Rule />
      {SPACE_RAIL.map(room)}
      <Rule />
      {room("learn")}
      {room("inbox")}
      {room("lockdown")}
      <span aria-hidden="true" className="flex-1 max-sheet:hidden" />
      <CommandBar
        label="Commands"
        placeholder="Jump somewhere, lock in, or tell Liber"
        groups={commands}
        trailing={{ heading: "Liber", label: (text) => `Tell Liber: ${text}`, onSelect: api.tell, icon: <Presence size="sm" /> }}
      >
        <RailItem label="Search and commands" shortcut="Ctrl K" tile={false} icon={<MagnifyingGlassIcon />} />
      </CommandBar>
      {phone ? (
        <RailItem label="Liber" tile={false} icon={<Presence size="sm" />} onClick={api.openChat} />
      ) : (
        <RailItem label="Show or hide Liber" pressed={state.drawer} tile={false} icon={<SidebarSimpleIcon />} onClick={api.toggleDrawer} />
      )}
    </nav>
  );
}
