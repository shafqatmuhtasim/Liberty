import type { ActiveStep, ChatChannel, ViewContext } from "@liberty/client";
import { classifyDelegation, threadKey } from "@liberty/domain";
import type { ChatMentionData, ChatRef, LedgerId, LedgerMessage, Outcome, TurnEvent, UserInput } from "@liberty/domain";
import { toast } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import { useRef, useState } from "react";
import { splitAttached } from "./attachments";
import { EMPTY_DRAFT, draftFromInline } from "./chat-draft";
import type { ChatDraft } from "./chat-draft";
import { useOptionalShell } from "./context";
import { useOperatorSlots } from "./operator-slots";
import { useOptionalSplit } from "./split-context";
import type { RunTraceStep } from "./split-context";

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

/** What the owner chose to send beyond the words they typed: attached files, structured @refs, explicit /skill, inline mentions, and view context. */
export interface Composed {
  /** The words as they go to Liber, with any attached file text under them. */
  readonly text: string;
  /** The view context to send; null when the owner removed all of it. */
  readonly context: ViewContext | null;
  readonly attached: boolean;
  readonly refs?: readonly ChatRef[];
  readonly skillId?: string;
  readonly inline?: ChatMentionData;
}

/** What a message needs to be sent again exactly as it was: the words, the id the server counts them under, and what rode along. */
export interface Attempt {
  /** What the owner typed. Only these words are ever read as a possible assignment. */
  readonly text: string;
  readonly clientMessageId: string;
  readonly mode?: "plan";
  readonly composed?: Composed;
  readonly sourceDraft?: ChatDraft;
  /** Set when the attempt is pressing Start on this plan rather than saying something. */
  readonly start?: LedgerId;
}

/** A turn that did not get through, and what to send again. */
export interface TurnFailure {
  readonly attempt: Attempt;
  readonly line: string;
}

/**
 * Whether the operator may read this message as an assignment. Only plain typed words can be: plan mode never asks,
 * attached files are read-only reference, and structured `/skill` or `@ref` mentions go directly to chat with their
 * validated metadata intact.
 */
export const mayBeAssignment = (attempt: Pick<Attempt, "mode" | "composed">): boolean =>
  attempt.mode !== "plan" &&
  !attempt.composed?.attached &&
  !attempt.composed?.skillId &&
  !(attempt.composed?.refs && attempt.composed.refs.length > 0);

/** The words that go to Liber and the view context they go with: the owner's choice for a composed message, else what is on screen. */
export function outgoing(attempt: Pick<Attempt, "text" | "composed">, onScreen: ViewContext): { readonly text: string; readonly view: ViewContext | null } {
  return attempt.composed ? { text: attempt.composed.text, view: attempt.composed.context } : { text: attempt.text, view: onScreen };
}

export type KeyedOutcome = { readonly key: string; readonly outcome: Outcome };

export type TryAgainResult =
  | { readonly status: "replayed" }
  | { readonly status: "restored"; readonly draft: ChatDraft; readonly mode: "chat" | "plan" }
  | { readonly status: "unavailable" };

export interface UseTurnsOptions {
  readonly onRestoreDraft?: (draft: ChatDraft, mode: "chat" | "plan") => void;
}

export interface RecordedTurn {
  readonly attempt: Attempt;
  readonly outcomes: readonly KeyedOutcome[];
}

interface Live {
  readonly started: number;
  readonly steps: Map<string, ThoughtStep>;
  readonly traceSteps: Map<string, RunTraceStep>;
  readonly outcomes: KeyedOutcome[];
  failed: string | null;
}

const newId = (): string => crypto.randomUUID();

const interruptedLine = (why: Extract<TurnEvent, { ev: "interrupted" }>["why"]): string =>
  why === "backend_lost" ? "Connection to the model dropped." : "Liber stopped before it finished.";

function findTurnPair(
  messages: readonly LedgerMessage[],
  messageId: LedgerId,
): { readonly user: LedgerMessage | null; readonly assistant: LedgerMessage | null } | null {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index < 0) return null;
  const target = messages[index]!;
  if (target.principal === "assistant") {
    for (let i = index - 1; i >= 0; i -= 1) {
      const candidate = messages[i];
      if (candidate?.principal === "user") return { user: candidate, assistant: target };
    }
    return { user: null, assistant: target };
  }
  const next = messages[index + 1];
  return { user: target, assistant: next?.principal === "assistant" ? next : null };
}

function hasUnsafeAssistantState(assistant: LedgerMessage | null, outcomes: readonly KeyedOutcome[] | undefined): boolean {
  if (outcomes?.some((each) => each.outcome.kind === "committed" || each.outcome.kind === "proposed")) return true;
  if (!assistant) return false;
  if (assistant.plan === "started") return true;
  return assistant.parts.some((part) => part.part === "confirm" || part.part === "external_decision" || part.part === "skill_draft");
}

function textPartOf(message: LedgerMessage | null): Extract<LedgerMessage["parts"][number], { part: "text" }> | null {
  if (!message) return null;
  return message.parts.find((part): part is Extract<typeof part, { part: "text" }> => part.part === "text") ?? null;
}

export interface ClassifiedTryAgain {
  readonly safe: boolean;
  readonly mode: "chat" | "plan";
  readonly draft: ChatDraft;
  readonly replayAttempt: Omit<Attempt, "clientMessageId"> | null;
}

/** Whether a turn this view ran only talked: no plan start, attached file, job delegation, change or approval. */
function onlyTalked({ attempt, outcomes }: RecordedTurn, assistant: LedgerMessage | null): boolean {
  if (attempt.start || attempt.composed?.attached) return false;
  if (mayBeAssignment(attempt) && classifyDelegation(attempt.text, attempt.mode ?? "chat") !== null) return false;
  return !hasUnsafeAssistantState(assistant, outcomes);
}

/** What the composer is given back when a turn is not replayed: what was typed, or the saved message with its mentions. */
function draftOf(attempt: Attempt | undefined, user: LedgerMessage | null): ChatDraft {
  if (attempt?.sourceDraft) return attempt.sourceDraft;
  const part = textPartOf(user);
  return part ? draftFromInline(splitAttached(part.text).words, part.inline) : EMPTY_DRAFT;
}

/**
 * Determines whether replaying `messageId` is safe to do automatically or must instead restore an editable draft.
 * Only a turn this view saw through can be replayed: a saved message alone does not say whether it changed anything.
 */
export function classifyTryAgain(params: {
  readonly messageId: LedgerId;
  readonly messages: readonly LedgerMessage[];
  /** Turns this view ran, keyed by Liber's reply. */
  readonly recorded: ReadonlyMap<LedgerId, RecordedTurn>;
}): ClassifiedTryAgain | null {
  const pair = findTurnPair(params.messages, params.messageId);
  if (!pair) return null;

  const turn = pair.assistant ? params.recorded.get(pair.assistant.id) : undefined;
  const mode: "chat" | "plan" = turn?.attempt.mode === "plan" || pair.assistant?.plan !== undefined ? "plan" : "chat";
  const draft = draftOf(turn?.attempt, pair.user);
  if (!turn || !onlyTalked(turn, pair.assistant)) return { safe: false, mode, draft, replayAttempt: null };

  const { clientMessageId: _used, ...replayAttempt } = turn.attempt;
  return { safe: true, mode, draft, replayAttempt };
}

/** Talks to Liber and keeps what each turn produced: its steps, outcomes anchored to its reply, run trace, and any failure. */
export function useTurns(channel: ChatChannel, context: ViewContext, options?: UseTurnsOptions) {
  const operator = useOperatorSlots();
  const split = useOptionalSplit();
  const shell = useOptionalShell();
  const openPanel = shell?.openPanel ?? (() => undefined);
  const [thoughts, setThoughts] = useState<ReadonlyMap<LedgerId, FinishedThought>>(new Map());
  const [messageOutcomes, setMessageOutcomes] = useState<ReadonlyMap<LedgerId, readonly KeyedOutcome[]>>(new Map());
  const [pendingOutcomes, setPendingOutcomes] = useState<readonly KeyedOutcome[]>([]);
  const [failure, setFailure] = useState<TurnFailure | null>(null);
  const recordedRef = useRef(new Map<LedgerId, RecordedTurn>());

  const onStep = (ev: Extract<TurnEvent, { ev: "step" }>, live: Live) => {
    const activeStep: ActiveStep = {
      id: ev.id,
      label: ev.label,
      status: ev.status,
      ...(ev.source ? { source: ev.source } : {}),
      ...(ev.detail ? { detail: ev.detail } : {}),
    };
    live.steps.set(ev.id, thoughtStep(activeStep));
    const reasoning = isReasoning(activeStep);
    live.traceSteps.set(ev.id, {
      label: reasoning ? "Reasoning" : ev.label,
      status: ev.status,
      ...(ev.detail ? { detail: ev.detail } : {}),
      ...(ev.source && !reasoning ? { source: ev.source } : {}),
    });
    if (isTurnFailure(ev)) live.failed = ev.detail ?? "Liber couldn’t reach a model.";
  };

  const onDone = (id: LedgerId, live: Live, attempt: Attempt) => {
    const seconds = Math.max(1, Math.round((Date.now() - live.started) / 1000));
    const steps = [...live.steps.values()];
    const completedOutcomes = [...live.outcomes];
    recordedRef.current.set(id, { attempt, outcomes: completedOutcomes });
    setThoughts((map) => new Map(map).set(id, { steps, seconds }));
    if (completedOutcomes.length > 0) setMessageOutcomes((map) => new Map(map).set(id, completedOutcomes));
    setPendingOutcomes([]);

    const traceSteps: RunTraceStep[] = [...live.traceSteps.values()].map((step) =>
      step.status === "running" ? { ...step, status: "done" } : step,
    );
    // The attempt's own words already read as the owner saw them, mentions by name.
    const title = attempt.text.trim();
    split.publishRunTrace({
      id,
      streamKey: threadKey(channel.stream),
      seconds,
      steps: traceSteps,
      ...(title ? { title } : {}),
    });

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
    const live: Live = { started: Date.now(), steps: new Map(), traceSteps: new Map(), outcomes: [], failed: null };
    setFailure(null);
    setPendingOutcomes([]);
    try {
      for await (const ev of events) onEvent(ev, live, attempt);
    } catch (err) {
      setPendingOutcomes([]);
      // Refused sends (e.g. disabled/unreviewed skill 403 or invalid ref 400) never stored a message: drop the optimistic row.
      void channel.reload().catch(() => undefined);
      const reason = err instanceof Error && err.message ? err.message : "Couldn’t reach Liber. Check your connection.";
      setFailure({ attempt, line: reason });
    }
  };

  /**
   * One owner message. Plain typed words may be taken by the operator as an assignment; plan mode, attached files,
   * and structured `/skill` or `@ref` prompts always stay conversational with their metadata intact. Every failure
   * retry reuses `clientMessageId` so the server deduplicates it.
   */
  const deliver = async (attempt: Attempt) => {
    const key = threadKey(channel.stream);
    const onJobStarted = (jobId: string) => {
      operator.registerAutoOpenJob(jobId, key, attempt.clientMessageId);
    };
    if (attempt.start) {
      await run(channel.start(attempt.start, context, (page, prompt) => openPanel(page, null, prompt), onJobStarted), attempt);
      return;
    }
    if (mayBeAssignment(attempt)) {
      try {
        const handled = await operator.submitDelegation({
          text: attempt.text,
          stream: channel.stream,
          clientMessageId: attempt.clientMessageId,
          openDraft: (page, prompt) => openPanel(page, null, prompt),
          onJobStarted,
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
    const { text, view } = outgoing(attempt, context);
    const refs = attempt.composed?.refs;
    const skillId = attempt.composed?.skillId;
    const inline = attempt.composed?.inline;
    const input: UserInput = {
      text,
      via: "typed",
      clientMessageId: attempt.clientMessageId as never,
      ...(attempt.mode ? { mode: attempt.mode } : {}),
      ...(refs && refs.length > 0 ? { refs } : {}),
      ...(skillId ? { skillId } : {}),
      ...(inline && inline.mentions.length > 0 ? { inline } : {}),
    };
    await run(view ? channel.send(input, view) : channel.send(input), attempt);
  };

  const tryAgain = async (messageId: LedgerId): Promise<TryAgainResult> => {
    if (channel.activeTurn().running) return { status: "unavailable" };
    const classified = classifyTryAgain({ messageId, messages: channel.messages(), recorded: recordedRef.current });
    if (!classified) return { status: "unavailable" };
    if (!classified.safe || !classified.replayAttempt) {
      options?.onRestoreDraft?.(classified.draft, classified.mode);
      return { status: "restored", draft: classified.draft, mode: classified.mode };
    }
    await deliver({ ...classified.replayAttempt, clientMessageId: newId() });
    return { status: "replayed" };
  };

  return {
    thoughts,
    messageOutcomes,
    pendingOutcomes,
    // Every message carries what you are looking at, so Liber answers about the room, space, tab or doc in front of you.
    send: (text: string, mode?: "plan", composed?: Composed, sourceDraft?: ChatDraft) =>
      deliver({ text, clientMessageId: newId(), ...(mode ? { mode } : {}), ...(composed ? { composed } : {}), ...(sourceDraft ? { sourceDraft } : {}) }),
    /** Presses Start on a plan Liber wrote. A second press, here or on another device, starts nothing. */
    start: (plan: LedgerId) => deliver({ text: "Start", clientMessageId: newId(), start: plan }),
    tryAgain,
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
