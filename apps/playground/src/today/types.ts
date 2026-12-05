import type { SpaceIconId } from "./space-icons";
export type RoomId = "today" | "zitemaker" | "minecraft" | "startup" | "life" | "learn" | "inbox" | "lockdown";
export type SpaceId = "zitemaker" | "minecraft" | "startup";
/** The rooms that are a place of your own and have a tile in the rail: the three boards and Life. */
export type SpaceKey = SpaceId | "life";
/** What a space's tile shows: the first letter of its name, or an icon the owner picked. */
export type SpaceGlyph = { kind: "letter" } | { kind: "icon"; icon: SpaceIconId };
export type StreamId = "today" | "zitemaker" | "minecraft" | "startup" | "life";
export type Energy = "low" | "normal" | "full";
export type SignalSource = "github" | "discord" | "gmail" | "zitemaker";
export type SignalIcon = "github" | "discord" | "mail" | "briefcase" | "calendar";
export type Filter = "all" | "urgent" | SignalSource;
export type Preset = "45" | "120" | "bed";

export interface Priority {
  title: string;
  space: SpaceKey;
  meta: string;
  first: string;
}

export interface Signal {
  id: string;
  src: SignalSource;
  icon: SignalIcon;
  source: string;
  time: string;
  title: string;
  text: string;
  urgent?: boolean;
}

export interface BoardCard {
  id: string;
  col: number;
  title: string;
  meta: string;
}

export interface Skill {
  id: string;
  label: string;
  x: number;
  y: number;
  level: number;
}

export type Effect = "gym" | "energy" | "shrink";
export type BlockKind = "sleep" | "release" | "plan";
export type ProposalStatus = "open" | "added" | "dismissed";
export type DraftStatus = "draft" | "confirm" | "sent";

export type Message =
  | { id: string; who: "liber"; text: string; chips?: readonly string[] }
  | { id: string; who: "user"; text: string }
  | { id: string; who: "thought"; secs: number }
  | { id: string; who: "receipt"; text: string; effect?: Effect; prev?: Energy; next?: Energy; undone?: boolean }
  | { id: string; who: "proposal"; text: string; source: string; status: ProposalStatus }
  | { id: string; who: "quote"; icon: SignalIcon; source: string; text: string }
  | { id: string; who: "draft"; to: string; text: string; status: DraftStatus }
  | { id: string; who: "block"; kind: BlockKind };

/** A line before it has a number. Omit does not distribute over a union, so this does. */
export type NewMessage = Message extends infer Each ? (Each extends { id: string } ? Omit<Each, "id"> : never) : never;

/** The gauntlet that stands between you and an early unlock. */
export type LockStage = "locked" | "cooldown" | "confess" | "roast" | "hold";

export interface Lock {
  /** The takeover covers the app. False when you chose Back to work and only a chip remains. */
  show: boolean;
  stage: LockStage;
  until: number;
  confess: string;
  cooldownUntil: number;
  ready: boolean;
}

export interface Timer {
  label: string;
  until: number;
}
