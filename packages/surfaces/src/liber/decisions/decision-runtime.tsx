import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { createDecisionsApi } from "./api";
import type { DecisionsApi } from "./api";
import type { ActionResult, DecisionWire } from "./types";
import { settle } from "./use-decisions";
import type { Settled } from "./use-decisions";

/**
 * The decisions the conversation is showing, shared by every card so the same request never reads two ways. It asks
 * the server only while a card or the feed is on screen, and more often while something is on its way out.
 */
export interface DecisionsSnapshot {
  readonly byId: ReadonlyMap<string, DecisionWire>;
  /** Asked for, and the server has none. */
  readonly missing: ReadonlySet<string>;
  /** The last read failed: any copy shown is old, and nothing can be approved from it. */
  readonly unreachable: ReadonlySet<string>;
  readonly busy: ReadonlySet<string>;
  /** What the server said when an action did not simply work. */
  readonly notes: ReadonlyMap<string, string>;
  /** Every request seen waiting on the owner in this session, oldest first, so an answered one keeps its line. */
  readonly feed: readonly string[];
}

export interface DecisionStore {
  readonly api: DecisionsApi;
  subscribe(listener: () => void): () => void;
  snapshot(): DecisionsSnapshot;
  watch(id: string): () => void;
  watchFeed(): () => void;
  load(id: string): Promise<void>;
  /** Reads everything on screen once. */
  refresh(): Promise<void>;
  run(id: string, action: () => Promise<ActionResult<DecisionWire>>): Promise<Settled | null>;
}

const SLOW_MS = 10_000;
const FAST_MS = 1_500;

const moving = (d: DecisionWire | undefined): boolean => d?.state.key === "queued" || d?.state.key === "sending";
const withId = (set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => {
  if (set.has(id) === on) return set;
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};
const withNote = (notes: ReadonlyMap<string, string>, id: string, note: string | null): ReadonlyMap<string, string> => {
  const next = new Map(notes);
  if (note === null) next.delete(id);
  else next.set(id, note);
  return next;
};

export function createDecisionStore(api: DecisionsApi): DecisionStore {
  const listeners = new Set<() => void>();
  const watched = new Map<string, number>();
  let feedWatchers = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let state: DecisionsSnapshot = { byId: new Map(), missing: new Set(), unreachable: new Set(), busy: new Set(), notes: new Map(), feed: [] };

  const publish = (patch: Partial<DecisionsSnapshot>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  /** A slow answer never overwrites a newer one. */
  function adopt(decision: DecisionWire): void {
    const held = state.byId.get(decision.id);
    if (held && held.updatedAt > decision.updatedAt) return;
    publish({
      byId: new Map(state.byId).set(decision.id, decision),
      missing: withId(state.missing, decision.id, false),
      unreachable: withId(state.unreachable, decision.id, false),
    });
  }

  async function load(id: string): Promise<void> {
    try {
      const decision = await api.get(id);
      if (decision === null) publish({ missing: withId(state.missing, id, true), unreachable: withId(state.unreachable, id, false) });
      else adopt(decision);
    } catch {
      publish({ unreachable: withId(state.unreachable, id, true) });
    }
  }

  async function refresh(): Promise<void> {
    const seen = new Set<string>();
    if (feedWatchers > 0) {
      try {
        const attention = await api.list("attention");
        for (const decision of attention) {
          adopt(decision);
          seen.add(decision.id);
        }
        const added = attention
          .filter((d) => !state.feed.includes(d.id))
          .toSorted((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
          .map((d) => d.id);
        if (added.length > 0) publish({ feed: [...state.feed, ...added] });
      } catch {
        // The cards on screen each report their own reads.
      }
    }
    const ids = new Set([...watched.keys(), ...(feedWatchers > 0 ? state.feed : [])]);
    await Promise.all([...ids].filter((id) => !seen.has(id) && state.byId.get(id)?.state.terminal !== true).map(load));
  }

  const active = () => watched.size > 0 || feedWatchers > 0;

  function schedule(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!active()) return;
    const delay = [...watched.keys(), ...state.feed].some((id) => moving(state.byId.get(id))) ? FAST_MS : SLOW_MS;
    timer = setTimeout(() => {
      const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
      void (hidden ? Promise.resolve() : refresh()).finally(schedule);
    }, delay);
  }

  return {
    api,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => state,
    watch(id) {
      watched.set(id, (watched.get(id) ?? 0) + 1);
      if (state.byId.get(id)?.state.terminal !== true) void load(id).finally(schedule);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const left = (watched.get(id) ?? 1) - 1;
        if (left > 0) watched.set(id, left);
        else watched.delete(id);
        if (!active()) schedule();
      };
    },
    watchFeed() {
      feedWatchers += 1;
      void refresh().finally(schedule);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        feedWatchers -= 1;
        if (!active()) schedule();
      };
    },
    load,
    refresh,
    async run(id, action) {
      if (state.busy.has(id)) return null;
      publish({ busy: withId(state.busy, id, true), notes: withNote(state.notes, id, null) });
      try {
        const result = await action();
        const settled = settle(result);
        if (settled.decision !== null) adopt(settled.decision);
        // A refusal without the decision may mean the card is out of date: read it again before anything else is pressed.
        else await load(id);
        const already = result.ok && result.note === "already";
        publish({ notes: withNote(state.notes, id, settled.ok && !already ? null : settled.message) });
        return settled;
      } finally {
        publish({ busy: withId(state.busy, id, false) });
        schedule();
      }
    },
  };
}

let shared: DecisionStore | null = null;
const sharedStore = (): DecisionStore => (shared ??= createDecisionStore(createDecisionsApi()));

const StoreContext = createContext<DecisionStore | null>(null);

/** Gives the cards below it one store. Without it they share the app-wide one. */
export function DecisionsRuntime({ children, store }: { readonly children: ReactNode; readonly store?: DecisionStore }) {
  return <StoreContext value={store ?? sharedStore()}>{children}</StoreContext>;
}

export const useDecisionStore = (): DecisionStore => useContext(StoreContext) ?? sharedStore();
