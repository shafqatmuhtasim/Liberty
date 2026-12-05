import { BOARD_SPACES } from "./data";
import { InboxRoom } from "./inbox-room";
import { LearnRoom } from "./learn-room";
import { LifeRoom } from "./life-room";
import { LockdownRoom } from "./lockdown-room";
import { SpaceRoom } from "./space-room";
import { TodayRoom } from "./today-room";
import { useToday } from "./today-context";

/** The body of whichever room you are in. */
export function RoomView() {
  const { state } = useToday();
  const { room } = state;
  if (room === "today") return <TodayRoom />;
  if (room === "life") return <LifeRoom />;
  if (room === "learn") return <LearnRoom />;
  if (room === "inbox") return <InboxRoom />;
  if (room === "lockdown") return <LockdownRoom />;
  return BOARD_SPACES.includes(room) ? <SpaceRoom space={room} /> : null;
}
