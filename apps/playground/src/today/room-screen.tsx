import { BOARD_SPACES } from "./data";
import { InboxRoom } from "./inbox-room";
import { LearnRoom } from "./learn-room";
import { LifeRoom } from "./life-room";
import { LockdownRoom } from "./lockdown-room";
import { PlainHead, RoomHeader } from "./room-header";
import { SpaceRoom } from "./space-room";
import { TodayHeader } from "./today-header";
import { TodayRoom } from "./today-room";
import { useToday } from "./today-context";

/** The body of whichever room you are in. */
function RoomBody() {
  const { state } = useToday();
  const { room } = state;
  if (room === "today") return <TodayRoom />;
  if (room === "life") return <LifeRoom />;
  if (room === "learn") return <LearnRoom />;
  if (room === "inbox") return <InboxRoom />;
  return BOARD_SPACES.includes(room as never) ? <SpaceRoom space={room as (typeof BOARD_SPACES)[number]} /> : null;
}

/** A room: its picture and greeting feathered into the page, then what is in it. Lockdown is the same page after dark, with its own shape. */
export function RoomScreen() {
  const { state } = useToday();
  if (state.room === "lockdown") return <LockdownRoom />;
  return (
    <>
      {state.room === "today" ? <TodayHeader /> : <RoomHeader head={<PlainHead />} />}
      <div className="mx-auto w-full max-w-room px-9 pt-5.5 pb-24 @max-room-narrow/horizon:px-4 max-sheet:pb-72">
        <RoomBody />
      </div>
    </>
  );
}
