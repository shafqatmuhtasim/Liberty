import { SPACE_RAIL } from "./data";
import type { RoomId, SpaceKey } from "./types";

export function isSpaceKey(room: RoomId): room is SpaceKey {
  return (SPACE_RAIL as readonly RoomId[]).includes(room);
}
