import { GearSixIcon, GraduationCapIcon, LockSimpleIcon, SquaresFourIcon, SunHorizonIcon, TrayIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import type { ActiveRoom } from "./context";

const ROOM_ICONS: Readonly<Record<ActiveRoom, Icon>> = {
  today: SunHorizonIcon,
  space: SquaresFourIcon,
  learn: GraduationCapIcon,
  inbox: TrayIcon,
  lockdown: LockSimpleIcon,
  settings: GearSixIcon,
};

/** A room's icon: regular, or fill while it is the room you are in. */
export function RoomIcon({ room, filled = false, size = 17 }: { room: ActiveRoom; filled?: boolean; size?: number }) {
  const Glyph = ROOM_ICONS[room];
  return <Glyph size={size} weight={filled ? "fill" : "regular"} />;
}
