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
