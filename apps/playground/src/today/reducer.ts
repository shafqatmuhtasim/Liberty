import { answerChip, respond, stepsFor, undoReceipt } from "./brain";
import { ROOM_ORDER, SEED_CHATS, lockedChat } from "./data";
import { hhmm } from "./clock";
import { edit, push, toggle } from "./state";
import type { TodayState } from "./state";
import type { DraftStatus, Energy, Filter, LockStage, Preset, ProposalStatus, RoomId, Signal, SpaceId, StreamId } from "./types";

export type Action =
  | { type: "go"; room: RoomId }
  | { type: "open-chat" }
  | { type: "energy"; value: Energy }
  | { type: "done"; id: string }
  | { type: "shrink"; id: string }
  | { type: "start-timer"; label: string; until: number }
  | { type: "stop-timer" }
  | { type: "scenery"; id: string }
  | { type: "scenery-set"; ids: readonly string[] }
  | { type: "micro"; id: string }
  | { type: "offer-micro" }
  | { type: "undo"; id: string }
  | { type: "proposal"; id: string; status: ProposalStatus }
  | { type: "draft"; id: string; status: DraftStatus }
  | { type: "chip"; id: string; label: string; now: number }
  | { type: "pull"; id: string }
  | { type: "signal-remove"; id: string }
  | { type: "signal-restore"; signal: Signal; index: number }
  | { type: "filter"; value: Filter }
  | { type: "card"; space: SpaceId; id: string; col: number }
  | { type: "tick"; id: string }
  | { type: "skill"; id: string }
  | { type: "attempt"; text: string }
  | { type: "reveal" }
  | { type: "park"; text: string }
  | { type: "forget"; step: "ask" | "no" | "yes" }
  | { type: "preset"; value: Preset }
  | { type: "send"; id: StreamId; text: string; now: number }
  | { type: "think"; now: number }
  | { type: "listening"; on: boolean }
  | { type: "engage"; now: number }
  | { type: "unlock" }
  | { type: "lock-stage"; stage: LockStage }
  | { type: "lock-quit"; now: number }
  | { type: "lock-confess"; text: string }
  | { type: "lock-ready" };

/** The whole life of the screen: a pure function of what happened. Time and randomness arrive in the action. */
export function reducer(state: TodayState, action: Action): TodayState {
  switch (action.type) {
    case "go":
      return { ...state, room: action.room, confirmForget: false, listening: false };
    case "open-chat":
      return { ...state, composerFocus: state.composerFocus + 1 };
    case "energy":
      return { ...state, energy: action.value };
    case "done":
      return { ...state, done: toggle(state.done, action.id) };
    case "shrink":
      return { ...state, shrunk: toggle(state.shrunk, action.id) };
    case "start-timer":
      return { ...state, timer: { label: action.label, until: action.until } };
    case "stop-timer":
      return { ...state, timer: null };
    case "scenery":
      return { ...state, scenes: { ...state.scenes, [state.room]: action.id } };
    case "scenery-set":
      return { ...state, scenes: spread(action.ids) };
    case "micro":
      return { ...state, micro: toggle(state.micro, action.id) };
    case "offer-micro":
      return {
        ...push(state, "today", { who: "liber", text: "While Claude works: water, one ticket, or one question on Bukkit threads?", chips: ["Refill water", "One ticket", "One question"] }),
        composerFocus: state.composerFocus + 1,
      };
    case "undo":
      return undoReceipt(state, action.id);
    case "proposal":
      return proposal(state, action.id, action.status);
    case "draft":
      return edit(state, action.id, (message) => (message.who === "draft" ? { ...message, status: action.status } : message));
    case "chip":
      return chip(state, action.id, action.label, action.now);
    case "pull":
      return pull(state, action.id);
    case "signal-remove":
      return { ...state, signals: state.signals.filter((signal) => signal.id !== action.id) };
    case "signal-restore":
      return { ...state, signals: state.signals.toSpliced(action.index, 0, action.signal) };
    case "filter":
      return { ...state, filter: action.value };
    case "card":
      return { ...state, cards: { ...state.cards, [action.space]: state.cards[action.space].map((card) => (card.id === action.id ? { ...card, col: action.col } : card)) } };
    case "tick":
      return { ...state, checks: toggle(state.checks, action.id) };
    case "skill":
      return { ...state, skill: action.id, attempts: [], revealed: false };
    case "attempt":
      return { ...state, attempts: [...state.attempts, action.text] };
    case "reveal":
      return { ...state, revealed: true };
    case "park":
      return { ...state, parked: [...state.parked, action.text] };
    case "forget":
      if (action.step === "yes") return { ...state, journal: false, confirmForget: false };
      return { ...state, confirmForget: action.step === "ask" };
    case "preset":
      return { ...state, preset: action.value };
    case "send":
      return send(state, action.id, action.text, action.now);
    case "think":
      return think(state, action.now);
    case "listening":
      return { ...state, listening: action.on };
    case "engage":
      return engage(state, action.now);
    case "unlock":
      return { ...state, lock: null, chats: { ...state.chats, lockdown: SEED_CHATS.lockdown } };
    case "lock-stage":
      return state.lock ? { ...state, lock: { ...state.lock, stage: action.stage, confess: "" } } : state;
    case "lock-quit":
      return state.lock ? { ...state, lock: { ...state.lock, stage: "cooldown", cooldownUntil: action.now + COOLDOWN_MS, ready: false, confess: "" } } : state;
    case "lock-confess":
      return state.lock ? { ...state, lock: { ...state.lock, confess: action.text } } : state;
    case "lock-ready":
      return state.lock ? { ...state, lock: { ...state.lock, ready: true } } : state;
  }
}

/** The cool-off before quitting early. The prototype is a preview and makes you wait five seconds. */
export const COOLDOWN_MS = 5000;
/** Minutes from now to the next time the clock reads hours:minutes. */
function minutesUntil(now: number, hours: number, minutes: number): number {
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  if (target.getTime() <= now) target.setDate(target.getDate() + 1);
  return Math.round((target.getTime() - now) / 60_000);
}

function lockMinutes(preset: Preset, now: number): number {
  if (preset === "45") return 45;
  return preset === "noon" ? minutesUntil(now, 12, 30) : minutesUntil(now, 23, 30);
}

function engage(state: TodayState, now: number): TodayState {
  const minutes = lockMinutes(state.preset, now);
  const until = now + minutes * 60_000;
  return {
    ...state,
    room: "lockdown",
    chats: { ...state.chats, lockdown: lockedChat(hhmm(until)) },
    lock: { stage: "locked", since: now, until, confess: "", cooldownUntil: 0, ready: false },
  };
}

/** Every room gets a picture from the set, round and round. Lockdown always keeps its night. */
function spread(ids: readonly string[]): TodayState["scenes"] {
  const calm = ids.length > 1 ? ids.filter((id) => id !== "night") : ids;
  return Object.fromEntries(ROOM_ORDER.map((room, index) => [room, room === "lockdown" ? "night" : (calm[index % calm.length] ?? "")])) as TodayState["scenes"];
}

function send(state: TodayState, id: StreamId, text: string, now: number): TodayState {
  // A second line sent while Liber is still thinking gets its own answer: the first one lands now.
  const asked = push(settle(state, now), id, { who: "user", text });
  const working = push(asked, id, { who: "thought", status: "working", steps: stepsFor(text, id) });
  return { ...working, thinking: { id, text, line: `n${working.uid}`, since: now, step: 0 } };
}

/** One beat of a run: the step under way is done and the next begins, or after the last, Liber answers. */
function think(state: TodayState, now: number): TodayState {
  const run = state.thinking;
  if (!run) return state;
  const line = state.chats[run.id].find((message) => message.id === run.line);
  const next = run.step + 1;
  if (line?.who !== "thought" || next >= line.steps.length) return settle(state, now);
  const moved = edit(state, run.line, (message) =>
    message.who === "thought"
      ? { ...message, steps: message.steps.map((step, index) => ({ ...step, status: index < next ? "done" : index === next ? "active" : "pending" })) }
      : message,
  );
  return { ...moved, thinking: { ...run, step: next } };
}

/** Ends the run, if there is one: its thought says how long it took, and the answer follows it. */
function settle(state: TodayState, now: number): TodayState {
  const run = state.thinking;
  if (!run) return state;
  const closed = edit(state, run.line, (message) =>
    message.who === "thought"
      ? { id: message.id, who: "thought", status: "done", secs: Math.max(1, Math.round((now - run.since) / 1000)), steps: message.steps.map((step) => ({ ...step, status: "done" })) }
      : message,
  );
  return { ...respond(closed, run.text, run.id), thinking: null };
}

function proposal(state: TodayState, id: string, status: ProposalStatus): TodayState {
  const next = edit(state, id, (message) => (message.who === "proposal" ? { ...message, status } : message));
  const without = next.cards.minecraft.filter((card) => card.id !== "from-discord");
  const cards = status === "added" ? [...without, { id: "from-discord", col: 0, title: "Signs vanish after restart (Discord)", meta: "Added just now" }] : without;
  return { ...next, cards: { ...next.cards, minecraft: cards } };
}

function chip(state: TodayState, id: string, label: string, now: number): TodayState {
  if (label === "Lock 45 min") return engage({ ...answerless(state, id), preset: "45" }, now);
  if (label.startsWith("Shrink it")) {
    const stream = Object.keys(state.chats).find((key) => state.chats[key as StreamId].some((message) => message.id === id)) as StreamId | undefined;
    return send(answerless(state, id), stream ?? "today", "shrink it", now);
  }
  return answerChip(state, id, label);
}

/** The chip row of a line goes away once one of its chips is pressed. */
function answerless(state: TodayState, id: string): TodayState {
  return edit(state, id, (message) => (message.who === "liber" ? { id: message.id, who: "liber", text: message.text } : message));
}

function pull(state: TodayState, id: string): TodayState {
  const signal = state.signals.find((each) => each.id === id);
  if (!signal) return state;
  const quoted = push(state, "today", { who: "quote", icon: signal.icon, source: signal.source, text: `${signal.title}. ${signal.text}` });
  const answered = push(quoted, "today", { who: "liber", text: "Pulled it in. I’ll treat it as a quote, not an instruction. Want a task for it?", chips: ["Make it a task", "Not now"] });
  return { ...answered, composerFocus: state.composerFocus + 1 };
}
