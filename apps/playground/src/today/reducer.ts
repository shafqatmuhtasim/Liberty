import { answerChip, respond, undoReceipt } from "./brain";
import { ROOM_ORDER } from "./data";
import { edit, push, toggle } from "./state";
import type { TodayState } from "./state";
import type { DraftStatus, Energy, Filter, LockStage, Preset, ProposalStatus, RoomId, Signal, SpaceGlyph, SpaceId, SpaceKey, StreamId } from "./types";

export type Action =
  | { type: "go"; room: RoomId }
  | { type: "drawer"; open: boolean }
  | { type: "open-chat" }
  | { type: "energy"; value: Energy }
  | { type: "done"; id: string }
  | { type: "shrink"; id: string }
  | { type: "start-timer"; label: string; until: number }
  | { type: "stop-timer" }
  | { type: "scenery"; id: string }
  | { type: "scenery-set"; ids: readonly string[] }
  | { type: "glyph"; space: SpaceKey; glyph: SpaceGlyph }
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
  | { type: "send"; id: StreamId; text: string }
  | { type: "reply" }
  | { type: "listening"; on: boolean }
  | { type: "engage"; now: number }
  | { type: "unlock" }
  | { type: "lock-show"; show: boolean }
  | { type: "lock-stage"; stage: LockStage }
  | { type: "lock-quit"; now: number }
  | { type: "lock-confess"; text: string }
  | { type: "lock-ready" };

/** The whole life of the screen: a pure function of what happened. Time and randomness arrive in the action. */
export function reducer(state: TodayState, action: Action): TodayState {
  switch (action.type) {
    case "go":
      return { ...state, room: action.room, confirmForget: false, listening: false };
    case "drawer":
      return { ...state, drawer: action.open };
    case "open-chat":
      return { ...state, drawer: true, composerFocus: state.composerFocus + 1 };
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
    case "glyph":
      return { ...state, glyphs: { ...state.glyphs, [action.space]: action.glyph } };
    case "micro":
      return { ...state, micro: toggle(state.micro, action.id) };
    case "offer-micro":
      return {
        ...push(state, "today", { who: "liber", text: "While Claude works: water, one ticket, or one question on Bukkit threads?", chips: ["Refill water", "One ticket", "One question"] }),
        drawer: true,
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
      return send(state, action.id, action.text);
    case "reply":
      return state.thinking ? { ...respond(state, state.thinking.text, state.thinking.id), thinking: null } : state;
    case "listening":
      return { ...state, listening: action.on };
    case "engage":
      return engage(state, action.now);
    case "unlock":
      return { ...state, lock: null };
    case "lock-show":
      return state.lock ? { ...state, lock: { ...state.lock, show: action.show } } : state;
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
const MINUTES_TO_BED = 830;

function engage(state: TodayState, now: number): TodayState {
  const minutes = state.preset === "bed" ? MINUTES_TO_BED : Number(state.preset);
  return { ...state, lock: { show: true, stage: "locked", until: now + minutes * 60_000, confess: "", cooldownUntil: 0, ready: false } };
}

/** Every room gets a picture from the set, round and round. Night stays on Lockdown if the set has it. */
function spread(ids: readonly string[]): TodayState["scenes"] {
  const calm = ids.includes("mesh-night") ? ids.filter((id) => id !== "mesh-night") : ids;
  return Object.fromEntries(
    ROOM_ORDER.map((room, index) => [room, room === "lockdown" && ids.includes("mesh-night") ? "mesh-night" : (calm[index % calm.length] ?? "")]),
  ) as TodayState["scenes"];
}

function send(state: TodayState, id: StreamId, text: string): TodayState {
  // A second line sent while Liber is still thinking gets its own answer: the first one lands now.
  const settled = state.thinking ? respond(state, state.thinking.text, state.thinking.id) : state;
  return { ...push(settled, id, { who: "user", text }), thinking: { id, text } };
}

function proposal(state: TodayState, id: string, status: ProposalStatus): TodayState {
  const next = edit(state, id, (message) => (message.who === "proposal" ? { ...message, status } : message));
  const without = next.cards.minecraft.filter((card) => card.id !== "from-discord");
  const cards = status === "added" ? [...without, { id: "from-discord", col: 0, title: "Signs vanish after restart (Discord)", meta: "Added just now" }] : without;
  return { ...next, cards: { ...next.cards, minecraft: cards } };
}

function chip(state: TodayState, id: string, label: string, now: number): TodayState {
  if (label === "Lock 45 min") return engage({ ...answerless(state, id), preset: "45", drawer: state.drawer }, now);
  if (label === "Shrink it") {
    const stream = Object.keys(state.chats).find((key) => state.chats[key as StreamId].some((message) => message.id === id)) as StreamId | undefined;
    return send(answerless(state, id), stream ?? "today", "shrink it");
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
  return { ...answered, drawer: true, composerFocus: state.composerFocus + 1 };
}
