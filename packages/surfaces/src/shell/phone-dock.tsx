import { useCards } from "@liberty/client";
import { Button, NavItem } from "@liberty/ds";
import type { Presence } from "@liberty/domain";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import { RoomIcon } from "./icons";
import { LiberAvatar } from "./presence";

/** At the foot of a phone: a way to ramble to Liber, then the five rooms as tabs. */
export function PhoneDock({ presence, locked }: { presence: Presence; locked: boolean }) {
  const { room, go, openLiber } = useShell();
  const urgent = useCards().filter((card) => card.urgency === "now").length;
  return (
    <div className="absolute inset-x-0 bottom-0 z-5 bg-linear-to-b from-transparent to-canvas to-25% px-3 pt-7.5">
      <div className="rounded-2xl bg-raised p-2.5 border border-line">
        <Button
          variant="secondary"
          size="lg"
          icon={<LiberAvatar presence={presence} size="md" />}
          onClick={() => {
            openLiber();
          }}
          className="h-12 w-full justify-start"
        >
          <span className="flex-1 text-start font-normal text-ink-3">{locked ? "Tell Liber what’s pulling you" : "Ramble to Liber"}</span>
        </Button>
      </div>
      <nav aria-label="Rooms" className="flex h-18 justify-around pt-2 pb-[max(1.125rem,env(safe-area-inset-bottom))]">
        {RAIL_ROOMS.map((id) => (
          <NavItem
            key={id}
            layout="tab"
            label={ROOM_NAME[id]}
            current={room === id}
            icon={<RoomIcon room={id} size={22} />}
            activeIcon={<RoomIcon room={id} size={22} filled />}
            {...(id === "inbox" && urgent > 0 && !locked ? { badge: urgent, badgeLabel: `${String(urgent)} need you now` } : {})}
            onClick={() => {
              go(id);
            }}
          />
        ))}
      </nav>
    </div>
  );
}
