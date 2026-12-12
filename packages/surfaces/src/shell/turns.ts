import type { ActiveStep, ChatChannel, ViewContext } from "@liberty/client";
import { toast } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import type { LedgerId, Outcome, TurnEvent } from "@liberty/domain";
import { useState } from "react";
import { useOperatorSlots } from "./operator-slots";
import { useShell } from "./context";

/** Liber's own reasoning, streamed as one step that keeps its id while the latest line of thought replaces its detail. */
export const isReasoning = (step: Pick<ActiveStep, "id" | "source">): boolean => step.id === "reasoning" || step.id === "thinking" || step.source === "reasoning";

/** A provider that could not be reached, or a brief that could not be read: the turn itself failed, not one tool in it. */
const isTurnFailure = (step: Pick<ActiveStep, "id" | "status">): boolean => step.status === "error" && (step.id.startsWith("backend-") || step.id === "context");

/** The client's live step, in the words the Thought pill uses. A failed step is finished, with what went wrong under it. */
export function thoughtStep(step: ActiveStep): ThoughtStep {
  const reasoning = isReasoning(step);
  return {
    id: step.id,
    label: reasoning ? "Reasoning" : step.label,
    status: step.status === "running" ? "active" : "done",
    ...(step.source && !reasoning ? { source: step.source } : {}),
    ...(step.status === "error" ? { detail: step.detail ?? "Didn’t finish" } : step.detail ? { detail: step.detail } : {}),
  };
}

export interface FinishedThought {
  readonly steps: readonly ThoughtStep[];
  readonly seconds: number;
}

export type Via = "typed" | "voice";

/** What a message needs to be sent again exactly as it was: the words, how they were said, and the id the server counts them under. */
export interface Attempt {
  readonly text: string;
  readonly via: Via;
  readonly clientMessageId: string;
  readonly mode?: "plan";
  /** Set when the attempt is pressing Start on this plan rather than saying something. */
  readonly start?: LedgerId;
}

/** A turn that did not get through, and what to send again. */
export interface TurnFailure {
  readonly attempt: Attempt;
  readonly line: string;
}

export type KeyedOutcome = { readonly key: string; readonly outcome: Outcome };

interface Live {
  readonly started: number;
  readonly steps: Map<string, ThoughtStep>;
  readonly outcomes: KeyedOutcome[];
  failed: string | null;
}

const newId = (): string => crypto.randomUUID();

const interruptedLine = (why: Extract<TurnEvent, { ev: "interrupted" }>["why"]): string =>
  why === "backend_lost" ? "Connection to the model dropped." : "Liber stopped before it finished.";

/** Talks to Liber and keeps what each turn produced: its steps, outcomes anchored to its reply, and any failure. */
export function useTurns(channel: ChatChannel, context: ViewContext) {
  const operator = useOperatorSlots();
  const { openPanel } = useShell();
  const [thoughts, setThoughts] = useState<ReadonlyMap<LedgerId, FinishedThought>>(new Map());
  const [messageOutcomes, setMessageOutcomes] = useState<ReadonlyMap<LedgerId, readonly KeyedOutcome[]>>(new Map());
  const [pendingOutcomes, setPendingOutcomes] = useState<readonly KeyedOutcome[]>([]);
  const [failure, setFailure] = useState<TurnFailure | null>(null);

  const onStep = (ev: Extract<TurnEvent, { ev: "step" }>, live: Live) => {
    live.steps.set(ev.id, thoughtStep({ id: ev.id, label: ev.label, status: ev.status, ...(ev.source ? { source: ev.source } : {}), ...(ev.detail ? { detail: ev.detail } : {}) }));
    if (isTurnFailure(ev)) live.failed = ev.detail ?? "Liber couldn’t reach a model.";
  };

  const onDone = (id: LedgerId, live: Live, attempt: Attempt) => {
    const seconds = Math.max(1, Math.round((Date.now() - live.started) / 1000));
    setThoughts((map) => new Map(map).set(id, { steps: [...live.steps.values()], seconds }));
    if (live.outcomes.length > 0) setMessageOutcomes((map) => new Map(map).set(id, [...live.outcomes]));
    setPendingOutcomes([]);
    if (live.failed !== null) setFailure({ attempt, line: live.failed });
  };

  const onInterrupted = (why: Extract<TurnEvent, { ev: "interrupted" }>["why"], attempt: Attempt) => {
    setPendingOutcomes([]);
    if (why === "cancelled") toast("Stopped.");
    else setFailure({ attempt, line: interruptedLine(why) });
  };

  const onEvent = (ev: TurnEvent, live: Live, attempt: Attempt) => {
    switch (ev.ev) {
      case "backend":
        // The last provider error stands unless a later provider took the turn over.
        live.failed = null;
        break;
      case "step":
        onStep(ev, live);
        break;
      case "outcome":
        live.outcomes.push({ key: `${String(live.started)}-${String(live.outcomes.length)}`, outcome: ev.outcome });
        setPendingOutcomes([...live.outcomes]);
        break;
      case "done":
        onDone(ev.message.id, live, attempt);
        break;
      case "interrupted":
        onInterrupted(ev.why, attempt);
        break;
      case "part":
        break;
    }
  };

  const run = async (events: AsyncIterable<TurnEvent>, attempt: Attempt) => {
    const live: Live = { started: Date.now(), steps: new Map(), outcomes: [], failed: null };
    setFailure(null);
    setPendingOutcomes([]);
    try {
      for await (const ev of events) onEvent(ev, live, attempt);
    } catch {
      setPendingOutcomes([]);
      setFailure({ attempt, line: "Couldn’t reach Liber. Check your connection." });
    }
  };

  /**
   * One owner message. The operator may take an ordinary one as an assignment before it is sent as chat. Plan mode
   * never asks it. Every retry reuses the attempt's id, so the server counts the message and any assignment once.
   */
  const deliver = async (attempt: Attempt) => {
    if (attempt.start) {
      await run(channel.start(attempt.start, context, (page, prompt) => openPanel(page, null, prompt)), attempt);
      return;
    }
    if (attempt.mode !== "plan") {
      try {
        const handled = await operator.submitDelegation({
          text: attempt.text, stream: channel.stream, clientMessageId: attempt.clientMessageId,
          openDraft: (page, prompt) => openPanel(page, null, prompt),
        });
        if (handled) {
          setFailure(null);
          await channel.reload().catch(() => undefined);
          return;
        }
      } catch {
        setFailure({ attempt, line: "Couldn’t confirm the assignment. Retry to check or submit it once." });
        return;
      }
    }
    const input = { text: attempt.text, via: attempt.via, clientMessageId: attempt.clientMessageId as never, ...(attempt.mode ? { mode: attempt.mode } : {}) };
    await run(channel.send(input, context), attempt);
  };

  return {
    thoughts,
    messageOutcomes,
    pendingOutcomes,
    // Every message carries what you are looking at, so Liber answers about the room, space, tab or doc in front of you.
    send: (text: string, via: Via, mode?: "plan") => deliver({ text, via, clientMessageId: newId(), ...(mode ? { mode } : {}) }),
    /** Presses Start on a plan Liber wrote. A second press, here or on another device, starts nothing. */
    start: (plan: LedgerId) => deliver({ text: "Start", via: "typed", clientMessageId: newId(), start: plan }),
    failure,
    retry: () => (failure ? deliver(failure.attempt) : Promise.resolve()),
    dismissFailure: () => {
      setFailure(null);
    },
    clear: () => {
      setMessageOutcomes(new Map());
      setPendingOutcomes([]);
      setFailure(null);
    },
  };
}
