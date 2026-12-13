import type { Tone } from "@liberty/ds";
import type { Urgency } from "@liberty/domain";

/** How soon a card wants you, as its tag's tone. */
export const URGENCY_TONE: Readonly<Record<Urgency, Tone>> = { now: "pink", soon: "amber", fyi: "blue" };
