import { useCards } from "@liberty/client";
import { NavItem } from "@liberty/ds";
import type { ActiveRoom } from "./context";
import { ROOM_NAME, useShell } from "./context";
import { RoomIcon } from "./icons";

const PHONE_TABS: readonly ActiveRoom[] = ["today", "space", "liber", "learn", "inbox"];

/** Sleek 52px native-feeling phone bottom tab bar (auto-hidden when the software keyboard is open). */
export function PhoneDock({ locked }: { locked: boolean }) {
  const { room, go } = useShell();
  const urgent = useCards().filter((card) => card.urgency === "now").length;
  return (
    <nav
      aria-label="Rooms"
      className="absolute inset-x-0 bottom-0 z-15 flex h-auto items-center justify-around border-t border-line bg-raised px-1.5 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
    >
      {PHONE_TABS.map((id) => (
        <NavItem
          key={id}
          layout="tab"
          label={ROOM_NAME[id]}
          current={room === id}
          icon={<RoomIcon room={id} size={20} />}
          activeIcon={<RoomIcon room={id} size={20} filled />}
          {...(id === "inbox" && urgent > 0 && !locked ? { badge: urgent, badgeTone: "danger" as const, badgeLabel: `${String(urgent)} urgent` } : {})}
          onClick={() => {
            go(id);
          }}
        />
      ))}
    </nav>
  );
}
