import { createContext, use } from "react";
import type { Dispatch } from "react";
import type { Action } from "./reducer";
import type { TodayState } from "./state";
import type { RoomId, SpaceId, StreamId } from "./types";

/** What the screen can do. Every one is an event handler: it may read the clock and show a toast. */
export interface TodayApi {
  go: (room: RoomId) => void;
  toggleDrawer: () => void;
  closeDrawer: () => void;
  openChat: () => void;
  send: (text: string, id: StreamId) => void;
  /** Opens Liber's drawer and says this to it, in the stream of the room you are in. */
  tell: (text: string) => void;
  setListening: (on: boolean, id: StreamId) => void;
  toggleDone: (id: string) => void;
  startTimer: (label: string) => void;
  moveCard: (space: SpaceId, id: string, col: number) => void;
  clearSignal: (id: string) => void;
  pullSignal: (id: string) => void;
  answerChip: (id: string, label: string) => void;
  engage: () => void;
  unlock: () => void;
  quit: () => void;
  forget: (step: "ask" | "no" | "yes") => void;
  reviewLater: () => void;
  whileIWait: () => void;
  sceneryEverywhere: (ids: readonly string[]) => void;
  setSceneryOpen: (open: boolean) => void;
  sceneryOpen: boolean;
}

/** Whether Liber's drawer is open. It lives apart from the rest of the state: it moves the whole layout, and nothing else should have to render when it does. */
export interface DrawerState {
  open: boolean;
}

export const DrawerContext = createContext<DrawerState | null>(null);

/** The setter, apart from the value, so what only sets the drawer never renders when it changes. */
export const SetDrawerContext = createContext<((open: boolean | ((open: boolean) => boolean)) => void) | null>(null);

export function useSetDrawer(): (open: boolean | ((open: boolean) => boolean)) => void {
  const value = use(SetDrawerContext);
  if (!value) throw new Error("useSetDrawer needs a DrawerHost");
  return value;
}

export function useDrawer(): boolean {
  const value = use(DrawerContext);
  if (!value) throw new Error("useDrawer needs a TodayProvider");
  return value.open;
}

export interface Today {
  state: TodayState;
  dispatch: Dispatch<Action>;
  api: TodayApi;
}

export const TodayContext = createContext<Today | null>(null);

export function useToday(): Today {
  const value = use(TodayContext);
  if (!value) throw new Error("useToday needs a TodayProvider");
  return value;
}
