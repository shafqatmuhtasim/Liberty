import {
  BriefcaseIcon,
  CalendarBlankIcon,
  CubeIcon,
  DiscordLogoIcon,
  EnvelopeSimpleIcon,
  GithubLogoIcon,
  GraduationCapIcon,
  LeafIcon,
  LockSimpleIcon,
  RocketLaunchIcon,
  SunIcon,
  TrayIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import type { RoomId, SignalIcon } from "./types";

const ROOM_ICONS: Readonly<Record<RoomId, Icon>> = {
  today: SunIcon,
  zitemaker: BriefcaseIcon,
  minecraft: CubeIcon,
  startup: RocketLaunchIcon,
  life: LeafIcon,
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
export function RoomIcon({ room, filled = false }: { room: RoomId; filled?: boolean }) {
  const Glyph = ROOM_ICONS[room];
  return <Glyph weight={filled ? "fill" : "regular"} />;
}

export function SignalGlyph({ icon, size = 17 }: { icon: SignalIcon; size?: number }) {
  const Glyph = SIGNAL_ICONS[icon];
  return <Glyph size={size} />;
}
