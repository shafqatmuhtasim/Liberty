import { SHEET_QUERY } from "@liberty/ds";
import type { SpaceId, StreamRef } from "@liberty/domain";
import { createContext, use, useState } from "react";
import type { ReactNode } from "react";
import { isSceneryId } from "../scenery/images";
import type { SceneryId } from "../scenery/images";

/** The five rooms on the rail. Each is a `RoomId` from the domain's room table. */
export type RailRoom = "today" | "space" | "learn" | "inbox" | "lockdown";

export const RAIL_ROOMS: readonly RailRoom[] = ["today", "space", "learn", "inbox", "lockdown"];

export const ROOM_NAME: Readonly<Record<RailRoom, string>> = {
  today: "Today",
  space: "Spaces",
  learn: "Learn",
  inbox: "Inbox",
  lockdown: "Lockdown",
};

const DEFAULT_SCENERY: Readonly<Record<RailRoom, SceneryId>> = {
  today: "natural-morning",
  space: "natural-cabin",
  learn: "natural-falls",
  inbox: "halftone-peak",
  lockdown: "night",
};

export const COMPANION_STREAM: StreamRef = { stream: "companion" };

export interface Shell {
  readonly room: RailRoom;
  go(room: RailRoom): void;
  /** The space open in the Spaces room. */
  readonly spaceId: SpaceId | null;
  openSpace(id: SpaceId): void;
  closeSpace(): void;
  /** Where Liber's conversation goes: the companion, or a space's own stream. */
  readonly stream: StreamRef;
  talkIn(stream: StreamRef): void;
  readonly drawer: boolean;
  setDrawer(open: boolean): void;
  /** Opens Liber, optionally in a given stream. */
  openLiber(stream?: StreamRef): void;
  /** Opens Liber and sends it these words as your next message. */
  ask(text: string): void;
  /** Words waiting for the companion to send, once. */
  readonly asked: Asked | null;
  takeAsked(asked: Asked): void;
  /** The Ctrl K spotlight. */
  readonly spotlight: boolean;
  setSpotlight(open: boolean): void;
  /** Counts each request to open the System popover from elsewhere, such as the spotlight. */
  readonly systemAsks: number;
  openSystem(): void;
  readonly listening: boolean;
  setListening(on: boolean): void;
  sceneryFor(room: RailRoom): SceneryId;
  setScenery(room: RailRoom, id: string): void;
  setSceneryEverywhere(id: string): void;
}

/** A message handed to Liber from outside the composer. `n` keeps two identical asks apart. */
export interface Asked {
  readonly text: string;
  readonly n: number;
}

const ShellContext = createContext<Shell | null>(null);

type Scenes = Partial<Record<RailRoom, SceneryId>>;
const SCENERY_KEY = "liberty.scenery";

function readScenes(): Scenes {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(SCENERY_KEY) ?? "{}");
    if (typeof raw !== "object" || raw === null) return {};
    const out: Scenes = {};
    for (const room of RAIL_ROOMS) {
      const id = (raw as Readonly<Record<string, unknown>>)[room];
      if (typeof id === "string" && isSceneryId(id)) out[room] = id;
    }
    return out;
  } catch {
    return {};
  }
}

function writeScenes(scenes: Scenes) {
  try {
    window.localStorage.setItem(SCENERY_KEY, JSON.stringify(scenes));
  } catch {
    // A convenience only: the choice still holds for this visit.
  }
}

/** What the frame around the rooms remembers: where you are, where Liber is talking, and each room's picture. */
export function ShellProvider({ children }: { children: ReactNode }) {
  const [room, setRoom] = useState<RailRoom>("today");
  const [spaceId, setSpaceId] = useState<SpaceId | null>(null);
  const [stream, setStream] = useState<StreamRef>(COMPANION_STREAM);
  const [drawer, setDrawer] = useState(() => !window.matchMedia(SHEET_QUERY).matches);
  const [listening, setListening] = useState(false);
  const [scenes, setScenes] = useState(readScenes);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [spotlight, setSpotlight] = useState(false);
  const [systemAsks, setSystemAsks] = useState(0);

  const changeScenes = (next: Scenes) => {
    setScenes(next);
    writeScenes(next);
  };

  const shell: Shell = {
    room,
    go(next) {
      if (next === "space") setSpaceId(null);
      setRoom(next);
    },
    spaceId,
    openSpace(id) {
      setSpaceId(id);
      setRoom("space");
    },
    closeSpace() {
      setSpaceId(null);
    },
    stream,
    talkIn: setStream,
    drawer,
    setDrawer,
    openLiber(next) {
      if (next) setStream(next);
      setDrawer(true);
    },
    ask(text) {
      setDrawer(true);
      setAsked((last) => ({ text, n: (last?.n ?? 0) + 1 }));
    },
    asked,
    takeAsked(taken) {
      setAsked((last) => (last === taken ? null : last));
    },
    spotlight,
    setSpotlight,
    systemAsks,
    openSystem() {
      setSystemAsks((n) => n + 1);
    },
    listening,
    setListening,
    sceneryFor: (which) => scenes[which] ?? DEFAULT_SCENERY[which],
    setScenery(which, id) {
      if (isSceneryId(id)) changeScenes({ ...scenes, [which]: id });
    },
    setSceneryEverywhere(id) {
      if (isSceneryId(id)) changeScenes(Object.fromEntries(RAIL_ROOMS.map((each) => [each, id])));
    },
  };

  return <ShellContext value={shell}>{children}</ShellContext>;
}

export function useShell(): Shell {
  const shell = use(ShellContext);
  if (!shell) throw new Error("useShell() must be used inside <LibertyApp>");
  return shell;
}
