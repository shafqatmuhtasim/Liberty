import { InboxIcon, LearnIcon, LockdownIcon, Mark, SettingsIcon, SpacesIcon, TodayIcon, useIconSize } from "@liberty/ds";
import type { IconComponent } from "@liberty/ds";
import type { ActiveRoom } from "./context";

/** Liber's room is its own bare three-petal mark, drawn like an icon. */
const LiberRoomIcon: IconComponent = ({ size }) => {
  const px = useIconSize(size) ?? 20;
  return (
    <span aria-hidden="true" className="inline-block shrink-0" style={{ width: px, height: px }}>
      <Mark brand="liber" />
    </span>
  );
};

const ROOM_ICONS: Readonly<Record<ActiveRoom, IconComponent>> = {
  today: TodayIcon,
  space: SpacesIcon,
  learn: LearnIcon,
  inbox: InboxIcon,
  lockdown: LockdownIcon,
  liber: LiberRoomIcon,
  settings: SettingsIcon,
};

/** A room's drawn icon. */
export function RoomIcon({ room, filled = false, size }: { room: ActiveRoom; filled?: boolean; size?: number }) {
  const Glyph = ROOM_ICONS[room];
  return <Glyph {...(size === undefined ? {} : { size })} filled={filled} />;
}
