import {
  CalendarBlankIcon,
  DiscordLogoIcon,
  EnvelopeSimpleIcon,
  GithubLogoIcon,
  GraduationCapIcon,
  LockSimpleIcon,
  SunHorizonIcon,
  TrayIcon,
  BriefcaseIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import type { RoomId, SignalIcon } from "./types";

/** The rooms that are not a space. A space has its own orb. */
const ROOM_ICONS: Readonly<Partial<Record<RoomId, Icon>>> = {
  today: SunHorizonIcon,
  learn: GraduationCapIcon,
  inbox: TrayIcon,
  lockdown: LockSimpleIcon,
};

const SIGNAL_ICONS: Readonly<Record<SignalIcon, Icon>> = {
  github: GithubLogoIcon,
  discord: DiscordLogoIcon,
  mail: EnvelopeSimpleIcon,
  briefcase: BriefcaseIcon,
  calendar: CalendarBlankIcon,
};

/** A room's icon: regular, or fill while it is the room you are in. */
export function RoomIcon({ room, filled = false, size = 17 }: { room: RoomId; filled?: boolean; size?: number }) {
  const Glyph = ROOM_ICONS[room];
  return Glyph ? <Glyph size={size} weight={filled ? "fill" : "regular"} /> : null;
}

export function SignalGlyph({ icon, size = 17 }: { icon: SignalIcon; size?: number }) {
  const Glyph = SIGNAL_ICONS[icon];
  return <Glyph size={size} />;
}
