import { useCallback, useEffect, useRef, useState } from "react";
import { createDecisionsApi } from "./api";
import type { DecisionsApi } from "./api";
import type { ActionResult, DecisionWire, GrantWire, OfferedAccount } from "./types";
import { refusalWords } from "./words";

export interface DecisionsModel {
  readonly attention: readonly DecisionWire[];
  readonly recent: readonly DecisionWire[];
  readonly grants: readonly GrantWire[];
  readonly accounts: readonly OfferedAccount[];
  readonly loaded: boolean;
  /** Set when the last read failed: what is shown is then the last good copy, not live. */
  readonly stale: boolean;
}

export const EMPTY: DecisionsModel = { attention: [], recent: [], grants: [], accounts: [], loaded: false, stale: false };

export interface Settled {
  readonly decision: DecisionWire | null;
  readonly message: string;
  readonly ok: boolean;
}

const DONE: Readonly<Record<string, string>> = { done: "Done.", already: "Already done on another screen. Nothing was repeated." };

/** What to show after an action: the decision as the server now has it, and one honest sentence. */
export function settle(result: ActionResult<DecisionWire>): Settled {
  if (result.ok) return { decision: result.value, message: DONE[result.note ?? ""] ?? "Saved.", ok: true };
  return { decision: result.decision, message: refusalWords(result.error, result.issues), ok: false };
}

/** Puts a fresh copy of one decision into whichever list it now belongs in. */
export function mergeDecision(model: DecisionsModel, decision: DecisionWire): DecisionsModel {
  const without = (list: readonly DecisionWire[]) => list.filter((d) => d.id !== decision.id);
  const attention = decision.state.attention ? [decision, ...without(model.attention)] : without(model.attention);
  return { ...model, attention, recent: [decision, ...without(model.recent)].slice(0, 30) };
}

const POLL_MS = 10_000;

export interface DecisionsHandle {
  readonly model: DecisionsModel;
  readonly busy: ReadonlySet<string>;
  readonly message: string | null;
  readonly api: DecisionsApi;
  reload(): Promise<void>;
  /** Loads a single decision by id and merges it into the model (used when a deep link points to an unlisted item). */
  loadOne(id: string): Promise<DecisionWire | null>;
  /** Runs one owner action. Only one action per decision at a time; a second tap while one runs does nothing. */
  run(id: string, action: () => Promise<ActionResult<DecisionWire>>): Promise<Settled | null>;
  say(message: string | null): void;
}

export function useDecisions(api: DecisionsApi = defaultApi): DecisionsHandle {
  const [model, setModel] = useState<DecisionsModel>(EMPTY);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [message, say] = useState<string | null>(null);
  const running = useRef(new Set<string>());

  const reload = useCallback(async () => {
    try {
      const [attention, recent, grants, accounts] = await Promise.all([api.list("attention"), api.list("recent"), api.grants(), api.offered()]);
      setModel({ attention, recent, grants, accounts, loaded: true, stale: false });
    } catch {
      setModel((current) => ({ ...current, loaded: true, stale: true }));
    }
  }, [api]);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  const loadOne = useCallback(
    async (id: string): Promise<DecisionWire | null> => {
      try {
        const decision = await api.get(id);
        if (decision === null) {
          say("That decision is no longer available.");
          return null;
        }
        setModel((current) => mergeDecision(current, decision));
        return decision;
      } catch {
        return null;
      }
    },
    [api],
  );

  const run = useCallback(
    async (id: string, action: () => Promise<ActionResult<DecisionWire>>): Promise<Settled | null> => {
      if (running.current.has(id)) return null;
      running.current.add(id);
      setBusy(new Set(running.current));
      try {
        const settled = settle(await action());
        if (settled.decision !== null) setModel((current) => mergeDecision(current, settled.decision as DecisionWire));
        say(settled.message);
        void reload();
        return settled;
      } finally {
        running.current.delete(id);
        setBusy(new Set(running.current));
      }
    },
    [reload],
  );

  return { model, busy, message, api, reload, loadOne, run, say };
}

const defaultApi = createDecisionsApi();
