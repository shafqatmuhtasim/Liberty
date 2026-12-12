import type { StreamRef } from "@liberty/domain";
import type { DecisionWire } from "./types";

/** The reference a proposer leaves on a decision to say which conversation it came from. */
export const streamRefOf = (stream: StreamRef): string => `stream:${JSON.stringify(stream)}`;

/** Decisions from the conversation being looked at first, then the rest in their given order. Nothing is hidden. */
export function prioritize(decisions: readonly DecisionWire[], stream: StreamRef): readonly DecisionWire[] {
  const mine = streamRefOf(stream);
  const here = decisions.filter((d) => d.origin.ref === mine);
  return [...here, ...decisions.filter((d) => d.origin.ref !== mine)];
}
