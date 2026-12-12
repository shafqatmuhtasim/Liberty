import { InboxIcon, LearnIcon, LockdownIcon, SettingsIcon, SparkIcon, SpacesIcon, TodayIcon } from "@liberty/ds";
import type { IconComponent } from "@liberty/ds";
import type { ActiveRoom } from "./context";

const ROOM_ICONS: Readonly<Record<ActiveRoom, IconComponent>> = {
  today: TodayIcon,
  space: SpacesIcon,
  learn: LearnIcon,
  inbox: InboxIcon,
  lockdown: LockdownIcon,
  liber: SparkIcon,
  settings: SettingsIcon,
};

/** A room's drawn icon: the outline, or its solid twin while it is the room you are in. */
export function RoomIcon({ room, filled = false, size }: { room: ActiveRoom; filled?: boolean; size?: number }) {
  const Glyph = ROOM_ICONS[room];
  return <Glyph {...(size === undefined ? {} : { size })} filled={filled} />;
}
