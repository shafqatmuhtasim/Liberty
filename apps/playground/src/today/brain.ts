import type { ThoughtStep } from "@liberty/ds";
import { PLAN } from "./data";
import { add, edit, push, streamOf } from "./state";
import type { TodayState } from "./state";
import type { Energy, StreamId } from "./types";

/** What Liber does with a line you sent: a few honest, canned answers, as in the prototype. */
export function setEnergy(state: TodayState, next: Energy, id: StreamId): TodayState {
  const prev = state.energy;
  return push({ ...state, energy: next }, id, { who: "receipt", text: "Cut today to two small things", effect: "energy", prev, next });
}

/** What a line you sent is asking for. */
type Intent = "held" | "tired" | "lock" | "shrink" | "plan" | "sleep" | "note";

function intentOf(text: string, id: StreamId): Intent {
  if (id === "lockdown") return "held";
  const t = text.toLowerCase();
  if (/tired|low|exhaust|drained|smaller today/.test(t)) return "tired";
  if (/\block/.test(t)) return "lock";
  if (/shrink|five|5 min|scar|stuck|start/.test(t)) return "shrink";
  if (/plan|today|schedule/.test(t)) return "plan";
  return /sleep|habit|week/.test(t) ? "sleep" : "note";
}

type Look = Pick<ThoughtStep, "label" | "source">;

/** What Liber does before it answers, for each thing you can ask. */
const LOOKS: Readonly<Record<Intent, readonly Look[]>> = {
  held: [
    { label: "Checked what the lock is holding", source: "Lockdown" },
    { label: "Kept the feeds shut" },
  ],
  tired: [
    { label: "Checked sleep log (5h 50m)", source: "Sleep log" },
    { label: "Weighed what can wait", source: "Today’s plan" },
    { label: "Trimmed the day to what matters" },
  ],
  lock: [
    { label: "Looked at what pulls you", source: "Lockdown" },
    { label: "Picked a short session" },
  ],
  shrink: [
    { label: "Read the failing test", source: "GitHub · vaultshop" },
    { label: "Found the smallest way in", source: "ShopSignListener" },
    { label: "Sized it to five minutes" },
  ],
  plan: [
    { label: "Checked sleep log (5h 50m)", source: "Sleep log" },
    { label: "Read what is due", source: "Calendar" },
    { label: "Put the hard one early" },
  ],
  sleep: [
    { label: "Opened the sleep log", source: "Sleep log" },
    { label: "Compared the last seven nights" },
  ],
  note: [
    { label: "Read what you wrote" },
    { label: "Checked it against open tasks", source: "Minecraft" },
  ],
};

/** The steps of a run that has just begun: the first under way, the rest waiting. */
export function stepsFor(text: string, id: StreamId): readonly ThoughtStep[] {
  return LOOKS[intentOf(text, id)].map((look, index) => ({ ...look, id: `s${index}`, status: index === 0 ? "active" : "pending" }));
}

export function respond(state: TodayState, text: string, id: StreamId): TodayState {
  switch (intentOf(text, id)) {
    case "held":
      return push(state, id, { who: "liber", text: "I’m here. Say what you need from it and I’ll bring it to you, no feed attached." });
    case "tired":
      return push(setEnergy(state, "low", id), id, { who: "liber", text: "Done. Two small things. The rest can wait without complaining." });
    case "lock":
      return push(state, id, { who: "liber", text: "Want the 45 minute lock? X, Reddit and games go dark.", chips: ["Lock 45 min", "Not now"] });
    case "shrink": {
      const next = push({ ...state, shrunk: add(state.shrunk, "plugin") }, id, { who: "liber", text: "First five minutes: open ShopSignListener and read only the save method. No fixing yet." });
      return push(next, id, { who: "receipt", text: "Added a five-minute first step", effect: "shrink" });
    }
    case "plan":
      return push(push(state, id, { who: "liber", text: "Here’s the shape of it." }), id, { who: "block", kind: "plan" });
    case "sleep":
      return push(push(state, id, { who: "block", kind: "sleep" }), id, { who: "liber", text: "Friday was the short one. Tonight is the cheap fix." });
    case "note":
      return push(state, id, { who: "liber", text: "Got it. Want that as a task, or just a note?", chips: ["Make it a task", "Just a note"] });
  }
}

const CHIP_REPLIES: Readonly<Record<string, string>> = {
  "Not yet": "Fine. It’ll be here, and so will I.",
  "Not now": "Okay. The breaker stays where it is.",
  "Refill water": "Go. I’ll tell you when Claude finishes.",
  "One ticket": "The sign one. Say you’re on it, that’s the whole reply.",
  "One question": "Your async task writes the sign file. Which thread should read the world, and why?",
};

/** A quick reply: its row goes away and the answer follows. Lock 45 min and Shrink it are handled by the caller. */
export function answerChip(state: TodayState, messageId: string, label: string): TodayState {
  const id = streamOf(state, messageId);
  if (!id) return state;
  const cleared = edit(state, messageId, (message) => (message.who === "liber" ? { id: message.id, who: "liber", text: message.text } : message));
  const asked = push(cleared, id, { who: "user", text: label });
  const reply = CHIP_REPLIES[label];
  if (reply) return push(asked, id, { who: "liber", text: reply });
  return push(asked, id, { who: "receipt", text: label === "Make it a task" ? "Added to your task list" : "Saved as a note" });
}

/** Taking back (or doing again) what a receipt says Liber did. */
export function undoReceipt(state: TodayState, messageId: string): TodayState {
  const found = Object.values(state.chats).flat().find((message) => message.id === messageId);
  if (found?.who !== "receipt") return state;
  const undone = !found.undone;
  const next = edit(state, messageId, (message) => (message.who === "receipt" ? { ...message, undone } : message));
  if (found.effect === "gym") return { ...next, gymLater: !undone };
  if (found.effect === "energy" && found.prev && found.next) return { ...next, energy: undone ? found.prev : found.next };
  if (found.effect === "shrink") return { ...next, shrunk: undone ? next.shrunk.filter((id) => id !== "plugin") : add(next.shrunk, "plugin") };
  return next;
}

export function planIds(energy: Energy): readonly string[] {
  return PLAN[energy];
}
