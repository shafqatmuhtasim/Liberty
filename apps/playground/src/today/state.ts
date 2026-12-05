import { ROOMS, ROOM_ORDER, SEED_CARDS, SEED_CHATS, SIGNALS } from "./data";
import type { BoardCard, Energy, Filter, Lock, Message, NewMessage, Preset, RoomId, Signal, SpaceGlyph, SpaceId, SpaceKey, StreamId, Timer } from "./types";

/** What the person has said and Liber has not answered yet. */
export interface Thinking {
  id: StreamId;
  text: string;
}

export interface TodayState {
  room: RoomId;
  energy: Energy;
  done: readonly string[];
  shrunk: readonly string[];
  gymLater: boolean;
  chats: Readonly<Record<StreamId, readonly Message[]>>;
  thinking: Thinking | null;
  listening: boolean;
  drawer: boolean;
  /** Counts up each time something asks for the composer to take focus. */
  composerFocus: number;
  timer: Timer | null;
  signals: readonly Signal[];
  filter: Filter;
  cards: Readonly<Record<SpaceId, readonly BoardCard[]>>;
  checks: readonly string[];
  micro: readonly string[];
  skill: string;
  attempts: readonly string[];
  revealed: boolean;
  parked: readonly string[];
  journal: boolean;
  confirmForget: boolean;
  preset: Preset;
  lock: Lock | null;
  /** The picture each room is showing. */
  scenes: Readonly<Record<RoomId, string>>;
  /** What each space's tile shows: its letter, or an icon the owner chose. */
  glyphs: Readonly<Record<SpaceKey, SpaceGlyph>>;
  uid: number;
  /** When the coding agents began, so their elapsed time is a sum and not a second clock. */
  agentStart: number;
}

export function initialState(now: number, drawer: boolean): TodayState {
  return {
    room: "today",
    energy: "normal",
    done: [],
    shrunk: [],
    gymLater: true,
    chats: SEED_CHATS,
    thinking: null,
    listening: false,
    drawer,
    composerFocus: 0,
    timer: null,
    signals: SIGNALS,
    filter: "all",
    cards: SEED_CARDS,
    checks: ["r1"],
    micro: [],
    skill: "scheduler",
    attempts: [],
    revealed: false,
    parked: ["That video on virtual threads", "Pricing psychology thread"],
    journal: true,
    confirmForget: false,
    preset: "45",
    lock: null,
    scenes: Object.fromEntries(ROOM_ORDER.map((room) => [room, ROOMS[room].scene])) as Record<RoomId, string>,
    glyphs: { zitemaker: { kind: "letter" }, minecraft: { kind: "letter" }, startup: { kind: "letter" }, life: { kind: "letter" } },
    uid: 0,
    agentStart: now - 192_000,
  };
}

/** Adds a line to a conversation, numbering it. */
export function push(state: TodayState, id: StreamId, message: NewMessage): TodayState {
  const uid = state.uid + 1;
  return { ...state, uid, chats: { ...state.chats, [id]: [...state.chats[id], { ...message, id: `n${uid}` } as Message] } };
}

/** Changes one line of one conversation, wherever it is. */
export function edit(state: TodayState, messageId: string, change: (message: Message) => Message): TodayState {
  const chats = Object.fromEntries(
    Object.entries(state.chats).map(([key, list]) => [key, list.map((message) => (message.id === messageId ? change(message) : message))]),
  ) as unknown as Record<StreamId, readonly Message[]>;
  return { ...state, chats };
}

export function streamOf(state: TodayState, messageId: string): StreamId | undefined {
  return (Object.keys(state.chats) as StreamId[]).find((key) => state.chats[key].some((message) => message.id === messageId));
}

export function toggle(list: readonly string[], item: string): readonly string[] {
  return list.includes(item) ? list.filter((each) => each !== item) : [...list, item];
}

export function add(list: readonly string[], item: string): readonly string[] {
  return list.includes(item) ? list : [...list, item];
}
