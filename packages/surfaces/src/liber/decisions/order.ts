import type { StreamRef } from "@liberty/domain";
import type { DecisionWire } from "./types";

/**
 * The reference the server leaves on a decision to say which conversation it came from. Only the fields that name a
 * conversation take part, so a chat that also carries its Space still matches its own requests.
 */
export function streamRefOf(stream: StreamRef): string {
  switch (stream.stream) {
    case "companion":
      return `stream:${JSON.stringify({ stream: "companion" })}`;
    case "space":
      return `stream:${JSON.stringify({ stream: "space", spaceId: stream.spaceId })}`;
    case "thread":
      return `stream:${JSON.stringify({ stream: "thread", threadId: stream.threadId })}`;
  }
}

/** Decisions from the conversation being looked at first, then the rest in their given order. Nothing is hidden. */
export function prioritize(decisions: readonly DecisionWire[], stream: StreamRef): readonly DecisionWire[] {
  const mine = streamRefOf(stream);
  const here = decisions.filter((d) => d.origin.ref === mine);
  return [...here, ...decisions.filter((d) => d.origin.ref !== mine)];
}
