import { useChat, useItem, useLiberty, useThreads } from "@liberty/client";
import type { ViewContext } from "@liberty/client";
import { Button, Card, ChipButton, Composer, Dot, Field, Mark, Message, RefreshIcon, ResetIcon, ShieldAlertIcon, Thought, ToneTag, hasSubmittableSegments, segmentsLength, toast } from "@liberty/ds";
import type { ComposerMenuPlacement, EditorSelection, InlineEditorHandle } from "@liberty/ds";
import { displayChatText } from "@liberty/domain";
import type { LedgerId, LedgerMessage, Outcome, SerializedChatDocument, SpaceId, StreamRef } from "@liberty/domain";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import { EMPTY_DRAFT, draftToWire } from "./chat-draft";
import type { ChatDraft, ComposerToken } from "./chat-draft";
import { useShell } from "./context";
import type { Asked } from "./context";
import { newestReadable, unreadAnchor, withSeparators } from "./conversation-model";
import { ComposerContext, useComposerContext } from "./composer-context";
import { ComposerQuota } from "./composer-quota";
import type { Compose } from "./composer-context";
import { ModeChip, PlusMenu } from "./composer-plus";
import { useComposerMentions } from "./composer-mentions";
import { InlineEntityToken } from "./entity-navigation";
import { FormattedReply } from "./formatted-reply";
import { MessageRow } from "./message-row";
import { ModelPicker } from "./model-picker";
import { useOperatorSlots } from "./operator-slots";
import { OutcomeView } from "./outcomes";
import { ProposalView, useProposalFeed } from "./proposals";
import { SelectionBar } from "./selection-bar";
import { useOptionalSplit } from "./split-context";
import { TemporaryPane } from "./temporary-pane";
import { isReasoning, thoughtStep, useTurns } from "./turns";
import type { Composed } from "./turns";

export const streamKey = (stream: StreamRef): string =>
  stream.stream === "companion" ? "companion" : stream.stream === "space" ? `space:${stream.spaceId}` : `thread:${stream.threadId}`;

const sameStream = (a: StreamRef | null, b: StreamRef): boolean => a !== null && streamKey(a) === streamKey(b);

/** Where each stream's hide point is kept, on this device. */
const HIDDEN_KEY = "liberty.chat.hiddenBefore";

function readHidden(): Readonly<Record<string, string>> {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? "{}");
    return raw !== null && typeof raw === "object" ? (raw as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * Hiding the chat history only tidies this panel: messages up to the moment you hid them stay out of view,
 * while Liber still reads the whole conversation. New messages show as usual. Kept per stream, on this device.
 */
function useHiddenHistory(key: string): readonly [string | null, (at: string | null) => void] {
  const [hidden, setHidden] = useState(readHidden);
  const set = (at: string | null) => {
    setHidden((prev) => {
      const next = { ...prev };
      if (at === null) delete next[key];
      else next[key] = at;
      try {
        window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      } catch {
        // Private mode or full storage: hiding still works until the page reloads.
      }
      return next;
    });
  };
  return [hidden[key] ?? null, set];
}

/** How far each conversation was scrolled when you left it, for this tab. Nothing about it is stored. */
const SCROLLED = new Map<string, number>();
const NEAR_BOTTOM = 160;

/**
 * Whether each stream's history has arrived. It loads once, the first time the stream is opened, and counts as ready
 * only after that load resolves or messages exist, so a long conversation never flashes as a new chat while it loads.
 */
function useHistoryReady(key: string, active: boolean, channel: { loadOlder(): Promise<unknown> }, messageCount: number): boolean {
  const loaded = useRef(new Set<string>());
  const [ready, setReady] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!active || loaded.current.has(key)) return;
    loaded.current.add(key);
    void channel
      .loadOlder()
      .then(() => {
        setReady((now) => new Set(now).add(key));
      })
      .catch(() => {
        loaded.current.delete(key);
      });
  }, [active, key, channel]);
  return messageCount > 0 || ready.has(key);
}

/**
 * The composer's drafts, one per conversation: they live with the conversation view, so moving between New Chat and the
 * docked chat keeps what you wrote, and words written for one chat are never carried into another.
 */
function useDraftLifecycle(key: string, active: boolean, setPlan: (plan: boolean) => void) {
  const { draftPrefill, consumeDraftPrefill } = useShell();
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ChatDraft>>(() => new Map());
  const [focusPending, setFocusPending] = useState(false);
  const editorRef = useRef<InlineEditorHandle<ComposerToken> | null>(null);
  const setDraft = useCallback(
    (next: ChatDraft) => {
      setDrafts((now) => new Map(now).set(key, next));
    },
    [key],
  );

  // A draft handed over from elsewhere is applied once, to the conversation it was made for, and left editable.
  useEffect(() => {
    if (!active || !draftPrefill || draftPrefill.streamKey !== key) return;
    setDraft(draftPrefill.value);
    if (draftPrefill.mode === "plan") setPlan(true);
    consumeDraftPrefill(draftPrefill.id);
    if (draftPrefill.focus) setFocusPending(true);
  }, [active, key, draftPrefill, consumeDraftPrefill, setDraft, setPlan]);

  return {
    draft: drafts.get(key) ?? EMPTY_DRAFT,
    setDraft,
    editorRef,
    focusPending,
    requestFocus: () => {
      setFocusPending(true);
    },
    clearFocus: () => {
      setFocusPending(false);
    },
  };
}

export interface EmptyChatState {
  readonly historyReady: boolean;
  readonly visibleCount: number;
  readonly hiddenCount: number;
  readonly running: boolean;
  readonly temporary: boolean;
  readonly proposalCount: number;
  readonly pendingCount: number;
  readonly picking: boolean;
  readonly failed: boolean;
  readonly tainted: boolean;
  readonly lineage: boolean;
}

/**
 * Whether this is a chat with nothing in it yet: history has loaded and is empty, and nothing else wants the body
 * (a running turn, a proposal, a failed send, a hide notice, a branch's lineage).
 */
export function isEmptyChat(state: EmptyChatState): boolean {
  return [
    state.historyReady,
    state.visibleCount === 0,
    state.hiddenCount === 0,
    !state.running,
    !state.temporary,
    state.proposalCount === 0,
    state.pendingCount === 0,
    !state.picking,
    !state.failed,
    !state.tainted,
    !state.lineage,
  ].every(Boolean);
}

/** The wire form of one composed message: what you typed with its inline mentions, the chosen context and attached files. */
export function composedOf(
  wire: SerializedChatDocument,
  chosen: Omit<ReturnType<Compose["take"]>, "images"> & { readonly images?: ReturnType<Compose["take"]>["images"] },
): Composed {
  return {
    text: chosen.text,
    context: chosen.context ?? null,
    attached: chosen.attached,
    ...(wire.refs && wire.refs.length > 0 ? { refs: wire.refs } : {}),
    ...(wire.skillId ? { skillId: wire.skillId } : {}),
    ...(wire.inline ? { inline: wire.inline } : {}),
    ...(chosen.images && chosen.images.length > 0 ? { images: chosen.images } : {}),
  };
}

/** Everything one conversation view needs: its messages, turns, plan and selection state, and where it is scrolled. */
export function useConversation(stream: StreamRef, active: boolean) {
  const shell = useShell();
  const split = useOptionalSplit();
  const store = useLiberty();
  const { asked, takeAsked, temporary, temporaryChat } = shell;
  const { channel, messages, activeTurn, taint } = useChat(stream);
  const key = streamKey(stream);
  const [plan, setPlan] = useState(false);
  const lifecycle = useDraftLifecycle(key, active, setPlan);
  const { setDraft, requestFocus } = lifecycle;
  const activeTab = split.activeKey ? split.tabs.find((t) => t.key === split.activeKey) : undefined;
  const activeArtMeta = activeTab?.target.kind === "artifact" ? split.getArtifactMeta?.(activeTab.target.id) : undefined;
  const effectiveViewContext: ViewContext =
    activeTab?.target.kind === "artifact"
      ? {
          ...shell.viewContext,
          activeArtifactId: activeTab.target.id,
          activeArtifactTitle: activeArtMeta?.title ?? activeTab.title,
          ...(activeArtMeta?.kind ? { activeArtifactKind: activeArtMeta.kind } : {}),
          ...(activeArtMeta?.rev !== undefined ? { activeArtifactRev: activeArtMeta.rev } : {}),
        }
      : shell.viewContext;
  const turns = useTurns(channel, effectiveViewContext, {
    onRestoreDraft: (restored, mode) => {
      if (hasSubmittableSegments(lifecycle.draft)) {
        toast("Send or clear your draft first, then try again.");
        requestFocus();
        return;
      }
      setDraft(restored);
      setPlan(mode === "plan");
      requestFocus();
    },
  });
  const proposals = useProposalFeed((proposal) => sameStream(proposal.stream, stream));
  const thread = useThreads().find((t) => t.key === key);
  const [hiddenBefore, setHiddenBefore] = useHiddenHistory(key);
  const [picking, setPicking] = useState<ReadonlySet<LedgerId> | null>(null);
  const historyReady = useHistoryReady(key, active, channel, messages.length);
  const [anchor, setAnchor] = useState<{ readonly key: string; readonly id: LedgerId | null }>({ key, id: null });
  const anchored = useRef(new Set<string>());
  const reconnectedRef = useRef(new Set<string>());

  // Reconnect to any active detached server run when entering or refreshing a conversation.
  useEffect(() => {
    if (!active || temporary || activeTurn.running || typeof channel.reconnect !== "function") return;
    if (reconnectedRef.current.has(key)) return;
    reconnectedRef.current.add(key);
    void turns.reconnect();
  }, [active, temporary, activeTurn.running, channel, key]);

  // The oldest unread message of a conversation is where coming back to it lands. It is fixed when the history first
  // arrives, so the divider stays put after the read mark moves.
  useEffect(() => {
    if (!active || messages.length === 0 || !thread || anchored.current.has(key)) return;
    anchored.current.add(key);
    setAnchor({ key, id: unreadAnchor(messages, thread) });
  }, [active, key, messages, thread]);

  // Reading it is what clears the unread count, a moment after it is on screen, from whichever device is looking.
  const newest = newestReadable(messages);
  const unread = thread?.unread ?? 0;
  useEffect(() => {
    if (!active || unread === 0 || newest === null) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void store.markRead(key, newest).catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [active, key, unread, newest, store]);

  const compose = useComposerContext(key, effectiveViewContext);

  /** Words from a button or another room: Liber is shown the whole of where you are, and nothing is attached. */
  const send = (text: string) => {
    if (temporary && temporaryChat.chat) void temporaryChat.chat.send(text);
    else void turns.send(text, plan ? "plan" : undefined);
  };
  /**
   * What you wrote in the composer, with its inline `/skill` and `@` mentions where you typed them, the context chips
   * and attached files. A temporary chat gets plain words only.
   */
  const sendComposed = (source: ChatDraft) => {
    const wire = draftToWire(source);
    const shown = displayChatText(wire.text, wire.inline);
    setDraft(EMPTY_DRAFT);
    if (temporary && temporaryChat.chat) {
      void temporaryChat.chat.send(compose.take(shown, true).text);
      return;
    }
    void turns.send(shown, plan ? "plan" : undefined, composedOf(wire, compose.take(wire.text)), source);
  };

  /** Puts words in the composer for you to finish: nothing is sent. */
  const prefill = (value: ChatDraft) => {
    setDraft(value);
    requestFocus();
  };

  // Words handed over from elsewhere, such as the spotlight's "Ask Liber", go out once, when Liber is free.
  const sent = useRef<Asked | null>(null);
  useEffect(() => {
    if (!active || asked === null || activeTurn.running || sent.current === asked) return;
    sent.current = asked;
    takeAsked(asked);
    send(asked.text);
  });

  // Instants are ISO strings, so they sort as text.
  const visible = hiddenBefore === null ? messages : messages.filter((message) => message.at > hiddenBefore);
  const empty = isEmptyChat({
    historyReady,
    visibleCount: visible.length,
    hiddenCount: messages.length - visible.length,
    running: activeTurn.running,
    temporary,
    proposalCount: proposals.length,
    pendingCount: turns.pendingOutcomes.length,
    picking: picking !== null,
    failed: turns.failure !== null,
    tainted: taint === "tainted",
    lineage: Boolean(thread?.parentKey),
  });

  return {
    stream,
    key,
    channel,
    messages,
    visible,
    hiddenCount: messages.length - visible.length,
    hiddenBefore,
    setHiddenBefore,
    activeTurn,
    taint,
    turns,
    proposals,
    thread,
    anchorId: anchor.key === key ? anchor.id : null,
    plan,
    setPlan,
    picking,
    setPicking,
    compose,
    send,
    sendComposed,
    prefill,
    historyReady,
    isEmptyChat: empty,
    ...lifecycle,
  };
}

export type Conversation = ReturnType<typeof useConversation>;

const OPENERS: readonly { readonly label: string; readonly ask: string }[] = [
  {
    label: "Set up my Spaces and priorities",
    ask: "Help me set up my Spaces and today's three priorities. Ask me what I'm working on first.",
  },
  {
    label: "Build a learning track",
    ask: "Help me pick something to master, then architect a skill graph for it, create the track, slot it, and start a diagnostic drill.",
  },
  {
    label: "Plan my day",
    ask: "Plan my day with me: read my energy check-in, today's three, my open tasks and my schedule, then propose realistic blocks I can accept.",
  },
];

/**
 * A fresh chat, calm and centred in the pane: Liber's bare mark, one question, and the ways to begin as quiet plain
 * words just above the composer.
 */
function EmptyChat({ onAsk }: { onAsk: (text: string) => void }) {
  return (
    <div className="arrive flex flex-1 flex-col items-center justify-center pb-10 text-center">
      <span aria-hidden="true" className="block w-8 text-accent">
        <Mark brand="liber" />
      </span>
      <h2 className="mt-4 text-title-sm text-balance text-ink">What should we work on?</h2>
      <ul aria-label="Ways to begin" className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {OPENERS.map((opener) => (
          <li key={opener.label}>
            <ChipButton
              variant="quiet"
              onClick={() => {
                onAsk(opener.ask);
              }}
            >
              {opener.label}
            </ChipButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

const filterPending = (list: readonly { readonly key: string; readonly outcome: Outcome }[], proposals: readonly { readonly id: unknown }[]) =>
  list.filter(({ outcome }) => outcome.kind !== "proposed" || !proposals.some((p) => p.id === outcome.proposal.id));

function DaySeparator({ label }: { label: string }) {
  return (
    <div role="separator" aria-label={label} className="flex items-center gap-3 text-caption text-ink-3">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      {label}
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}

function NewDivider() {
  return (
    <div role="separator" aria-label="New messages" className="flex items-center gap-3 text-caption text-accent-text">
      <span aria-hidden="true" className="h-px flex-1 bg-accent" />
      New
      <span aria-hidden="true" className="h-px flex-1 bg-accent" />
    </div>
  );
}

/** Where a split or branch came from, with a way back to the message it was made at. */
function Lineage({ convo }: { convo: Conversation }) {
  const { openThread } = useShell();
  const store = useLiberty();
  const { thread } = convo;
  if (!thread?.parentKey) return null;
  const parent = store.thread(thread.parentKey);
  const name = parent?.kind === "main" || thread.parentKey === "companion" ? "Main chat" : (parent?.title ?? "its source");
  return (
    <p className="flex flex-wrap items-center gap-2 text-caption text-ink-3">
      {thread.origin === "branch" ? "Branched from" : "Split from"}
      <ChipButton
        variant="line"
        onClick={() => {
          openThread(thread.parentKey ?? "companion", thread.originLedgerId);
        }}
      >
        {name}
      </ChipButton>
    </p>
  );
}

/** The message a link or an unread divider points at, when it is on the page. */
const messageElement = (id: string | null): HTMLElement | null => (id === null ? null : document.getElementById(`m-${id}`));

/** Back to where this conversation was left, else to its newest line. */
function restore(key: string, scroller: HTMLElement | null, toBottom: () => void): void {
  const saved = SCROLLED.get(key);
  if (saved !== undefined && scroller) scroller.scrollTop = saved;
  else toBottom();
}

/** The element that scrolls the conversation: the nearest ancestor that overflows, however it is wrapped. */
function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let el = node?.parentElement ?? null; el; el = el.parentElement) {
    const overflow = window.getComputedStyle(el).overflowY;
    if (overflow === "auto" || overflow === "scroll") return el;
  }
  return node?.parentElement ?? null;
}

/** Scrolls the conversation: to a message a link points at, to the first unread, or to the newest, and remembers where you were. */
function useScroller(convo: Conversation, body: React.RefObject<HTMLDivElement | null>) {
  const { jump, clearJump } = useShell();
  const [away, setAway] = useState(false);
  const placed = useRef<string | null>(null);
  const { key, anchorId, messages } = convo;

  const scroller = () => scrollParent(body.current);
  const toBottom = (smooth: boolean) => {
    const el = scroller();
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduced ? "smooth" : "auto" });
  };

  // Track whether the newest line is in view, and remember the position for this conversation.
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const onScroll = () => {
      SCROLLED.set(key, el.scrollTop);
      setAway(el.scrollHeight - el.scrollTop - el.clientHeight > NEAR_BOTTOM);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [key]);

  // Arriving in a conversation: a link's message, else the first unread, else where you left off, else the newest.
  const target = jump?.key === key ? jump.id : anchorId;
  const jumping = jump?.key === key;
  const waiting = messages.length === 0 || (placed.current === key && !jumping) || (target === null && !convo.thread);
  useEffect(() => {
    if (waiting) return;
    const element = messageElement(target);
    if (element) element.scrollIntoView({ block: "center" });
    else restore(key, scroller(), () => {
      toBottom(false);
    });
    placed.current = key;
    if (jumping) clearJump();
  });

  // New lines follow the bottom, unless you scrolled up to read something.
  const count =
    messages.length +
    convo.proposals.length +
    convo.turns.pendingOutcomes.length +
    convo.activeTurn.steps.length +
    (convo.activeTurn.workers?.length ?? 0) +
    convo.activeTurn.streamingText.length;
  useEffect(() => {
    if (placed.current !== key || away) return;
    const id = requestAnimationFrame(() => toBottom(true));
    return () => cancelAnimationFrame(id);
  }, [count]);

  return { away, latest: () => toBottom(true) };
}

/** Forgets the external content in this conversation and starts the next turn clean. Reachable from the ··· menu and from the notice in the chat. */
export function cleanReset(convo: Conversation): void {
  void convo.channel
    .cleanReset()
    .then(() => {
      convo.turns.clear();
      toast("Chat reset. External content cleared.");
    })
    .catch(() => {
      toast("Couldn’t reach the server. Try again.");
    });
}

function Notices({ convo }: { convo: Conversation }) {
  const { hiddenCount } = convo;
  return (
    <>
      {convo.taint === "tainted" ? (
        <div className="arrive flex items-start gap-2.5 rounded-sm bg-tone-amber-bg px-3.5 py-2.5 text-label text-tone-amber-fg">
          <span className="inline-grid pt-0.5">
            <ShieldAlertIcon size={16} />
          </span>
          <p className="min-w-0 flex-1 pt-0.5 text-pretty">External content is in this chat. Liber will ask before making changes.</p>
          <Button
            variant="ghost"
            size="xs"
            icon={<ResetIcon />}
            onClick={() => {
              cleanReset(convo);
            }}
            className="-my-0.5 -me-1.5 shrink-0"
          >
            Clean reset
          </Button>
        </div>
      ) : null}
      {hiddenCount > 0 ? (
        <div className="arrive flex items-center justify-between gap-3">
          <p className="text-caption text-pretty text-ink-3">
            {hiddenCount === 1 ? "1 earlier message hidden." : `${String(hiddenCount)} earlier messages hidden.`} Liber still remembers them.
          </p>
          <ChipButton
            onClick={() => {
              convo.setHiddenBefore(null);
            }}
          >
            Show
          </ChipButton>
        </div>
      ) : null}
    </>
  );
}

/** The messages, with day separators, the unread divider, and what each one carries: its thought, its outcomes and its plan. */
function MessageList({ convo }: { convo: Conversation }) {
  const { jump } = useShell();
  const { turns, activeTurn, proposals, picking } = convo;
  return withSeparators(convo.visible).map((row) => {
    if (row.kind === "day") return <DaySeparator key={row.key} label={row.label} />;
    const message = row.message;
    const attached = turns.messageOutcomes.get(message.id);
    return (
      <Fragment key={row.key}>
        {convo.anchorId === message.id ? <NewDivider /> : null}
        <MessageRow
          message={message}
          thought={turns.thoughts.get(message.id)}
          outcomes={attached ? filterPending(attached, proposals) : undefined}
          picking={picking ? { checked: picking.has(message.id), toggle: () => convo.setPicking((now) => toggleIn(now, message.id)) } : undefined}
          onStart={activeTurn.running ? undefined : () => void turns.start(message.id)}
          streamKey={convo.key}
          onTryAgain={activeTurn.running || message.principal === "user" ? undefined : () => void turns.tryAgain(message.id)}
          marked={jump?.id === message.id}
        />
      </Fragment>
    );
  });
}

/** What Liber is doing right now: the work so far, live parallel helpers, and the reply as it is written. */
function LiveTurn({ convo }: { convo: Conversation }) {
  const { activeTurn } = convo;
  if (!activeTurn.running) return null;
  const workers = activeTurn.workers ?? [];
  const doneCount = workers.filter((w) => w.status === "done" || w.status === "failed").length;
  return (
    <>
      <Thought status="working" reveal={activeTurn.steps.some(isReasoning) ? "while-working" : "closed"} steps={activeTurn.steps.map(thoughtStep)} />
      {workers.length > 0 ? (
        <div aria-label="Parallel helpers" className="arrive flex flex-col gap-1.5 rounded-row bg-sunken px-3.5 py-2.5">
          <p className="text-caption text-ink-3 tabular-nums">{`Parallel helpers · ${String(doneCount)}/${String(workers.length)}`}</p>
          <ul className="flex flex-col gap-1.5">
            {workers.map((w) => {
              const dotVariant = w.status === "done" ? "positive" : w.status === "failed" ? "attention" : "live";
              const tagTone = w.status === "done" ? "emerald" : w.status === "failed" ? "red" : "blue";
              return (
                <li key={w.workerId} className="flex items-center gap-2 text-label">
                  <Dot variant={dotVariant} />
                  <span className="min-w-0 truncate text-ink">{w.label}</span>
                  {w.detail ? <span className="min-w-0 flex-1 truncate text-caption text-ink-3">{w.detail}</span> : <span className="flex-1" />}
                  <ToneTag size="xs" tone={tagTone}>
                    {w.status}
                  </ToneTag>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {activeTurn.streamingText ? (
        <Message from="liber">
          <FormattedReply text={activeTurn.streamingText} streaming />
        </Message>
      ) : null}
    </>
  );
}

/** A message that did not go through, with a retry that sends the same message once more and not a second one. */
function FailureNotice({ convo, openSettings }: { convo: Conversation; openSettings: (tab?: "brain") => void }) {
  const { turns, activeTurn } = convo;
  if (!turns.failure || activeTurn.running) return null;
  return (
    <div className="arrive">
      <Card variant="inset" padding="md" role="alert" className="flex flex-col gap-2.5">
        <p className="text-label text-ink">
          <span>{turns.failure.attempt.start ? "Couldn’t start the plan." : "Couldn’t send message."}</span> <span className="text-ink-2">{turns.failure.line}</span>
        </p>
        <div className="-ms-1 flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="xs"
            icon={<RefreshIcon />}
            onClick={() => {
              void turns.retry();
            }}
          >
            Retry
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              turns.dismissFailure();
              openSettings("brain");
            }}
          >
            Open Models settings
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** The external decisions already shown inside a reply, so the pending feed does not show them twice. */
export function renderedDecisionIds(messages: readonly LedgerMessage[]): ReadonlySet<string> {
  return new Set(messages.flatMap((message) => message.parts.flatMap((part) => (part.part === "external_decision" ? [part.id] : []))));
}

/** The messages `MessageRow` draws a job receipt under, by the same test as there: saved, and not yours. */
export function renderedReceiptIds(messages: readonly LedgerMessage[]): ReadonlySet<LedgerId> {
  return new Set(messages.filter((message) => !String(message.id).startsWith("pending-") && message.principal !== "user").map((message) => message.id));
}

/** The scrolling part of a conversation: messages with day separators, the unread divider, plans, live work and failures. */
export function ConversationBody({ convo, openSettings }: { convo: Conversation; openSettings: (tab?: "brain") => void }) {
  const { temporary } = useShell();
  const { Feed, DecisionFeed } = useOperatorSlots();
  const body = useRef<HTMLDivElement>(null);
  const { turns, activeTurn, proposals, visible } = convo;
  const { away, latest } = useScroller(convo, body);
  const shownPending = filterPending(turns.pendingOutcomes, proposals);

  return (
    <div ref={body} className="flex min-h-full flex-1 flex-col gap-6 px-6 pt-8 pb-4 max-sheet:px-4">
      {temporary ? (
        <TemporaryPane />
      ) : (
        <>
          <Lineage convo={convo} />
          <Notices convo={convo} />
          {convo.historyReady && visible.length === 0 && !activeTurn.running ? <EmptyChat onAsk={convo.send} /> : null}
          <MessageList convo={convo} />
          {proposals.map((proposal) => (
            <ProposalView key={proposal.id} proposal={proposal} />
          ))}
          <DecisionFeed stream={convo.stream} renderedIds={renderedDecisionIds(visible)} />
          <Feed stream={convo.stream} receiptMessageIds={renderedReceiptIds(visible)} />
          {shownPending.map(({ key: id, outcome }) => (
            <OutcomeView key={id} outcome={outcome} />
          ))}
          <LiveTurn convo={convo} />
          <FailureNotice convo={convo} openSettings={openSettings} />
          {away ? (
            <div className="sticky bottom-1 flex justify-center">
              <ChipButton onClick={latest}>Jump to latest</ChipButton>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function toggleIn(now: ReadonlySet<LedgerId> | null, id: LedgerId): ReadonlySet<LedgerId> {
  const next = new Set(now ?? []);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

const PLACEHOLDER = { chat: "Ask Liber", plan: "Talk it through. Nothing starts until you press Start.", temporary: "Temporary chat. Nothing is saved." } as const;

const NEW_CHAT_PLACEHOLDER = "Ask anything. Type / for skills or @ to mention";

const COMPOSER_LABEL = { chat: "Message Liber", plan: "Message Liber in Plan mode", temporary: "Message Liber in a temporary chat" } as const;

const caretAtEnd = (draft: ChatDraft): EditorSelection => {
  const end = segmentsLength(draft);
  return { start: end, end };
};

/**
 * Keeps the rich editor's caret with the draft: it follows edits made in the box, is put back after a change made from
 * outside it (a picked mention), and lands at the end when words are handed to the composer for you to finish.
 */
function useComposerEditor(convo: Conversation) {
  const { draft, setDraft, editorRef, focusPending, clearFocus } = convo;
  const [selection, setSelection] = useState<EditorSelection>(() => caretAtEnd(draft));
  const restore = useRef<EditorSelection | null>(null);
  const placeCaret = (next: EditorSelection) => {
    editorRef.current?.setSelection(next);
    editorRef.current?.focus();
  };

  // The editor reads the new draft in its own effects, which run before these.
  useEffect(() => {
    const next = restore.current;
    if (!next) return;
    restore.current = null;
    placeCaret(next);
  }, [draft]);
  useEffect(() => {
    if (!focusPending) return;
    const end = caretAtEnd(draft);
    setSelection(end);
    placeCaret(end);
    clearFocus();
  }, [focusPending, draft]);

  return {
    selection,
    setSelection,
    change(next: ChatDraft, caret: EditorSelection, focus = false) {
      setDraft(next);
      setSelection(caret);
      if (focus) restore.current = caret;
    },
  };
}

/** The mode that is on, beside the composer's controls: Temporary or Plan, each one press from off. */
function ComposerMode({ convo }: { convo: Conversation }) {
  const { temporary, setTemporary } = useShell();
  if (temporary) {
    return (
      <ModeChip
        label="Leave temporary chat"
        onRemove={() => {
          setTemporary(false);
        }}
      >
        Temporary
      </ModeChip>
    );
  }
  if (!convo.plan) return null;
  return (
    <ModeChip
      label="Turn off Plan"
      onRemove={() => {
        convo.setPlan(false);
      }}
    >
      Plan
    </ModeChip>
  );
}

function placeholderFor(mode: keyof typeof PLACEHOLDER, locked: boolean, tall: boolean): string {
  if (mode !== "chat") return PLACEHOLDER[mode];
  if (locked) return "What’s distracting you?";
  return tall ? NEW_CHAT_PLACEHOLDER : PLACEHOLDER.chat;
}

/** The rich composer: words with their `/skill` and `@` mentions where you typed them. */
function ChatComposer({ convo, locked, menuPlacement, tall }: Required<ConversationFooterProps>) {
  const { temporary, temporaryChat } = useShell();
  const { draft, editorRef, compose } = convo;
  const { selection, setSelection, change } = useComposerEditor(convo);
  const mentions = useComposerMentions({ draft, selection, editorRef, onDraftChange: change, disabled: temporary });
  const mode = temporary ? "temporary" : convo.plan ? "plan" : "chat";
  const busy = temporary ? temporaryChat.state.running : convo.activeTurn.running;
  const canSteer = !temporary && convo.activeTurn.running && Boolean(convo.activeTurn.runId) && typeof convo.channel.steer === "function";
  const [nudge, setNudge] = useState("");
  const [steering, setSteering] = useState(false);

  useEffect(() => {
    if (!convo.activeTurn.running) setNudge("");
  }, [convo.activeTurn.running]);

  const sendNudge = () => {
    const trimmed = nudge.trim();
    if (!trimmed || steering || !convo.turns.steer) return;
    setSteering(true);
    void convo.turns
      .steer(trimmed)
      .then((ok) => {
        if (ok) setNudge("");
      })
      .finally(() => {
        setSteering(false);
      });
  };

  return (
    <div className="px-4 pt-2 pb-4.5">
      {canSteer ? (
        <form
          aria-label="Steer running turn"
          className="mb-2 flex items-center gap-2 rounded-row bg-sunken px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            sendNudge();
          }}
        >
          <Field
            label="Steer Liber mid-turn"
            placeholder="Nudge Liber while it’s working…"
            value={nudge}
            onChange={(event) => setNudge(event.target.value)}
            disabled={steering}
            className="flex-1"
          />
          <Button type="submit" variant="secondary" size="xs" loading={steering} disabled={!nudge.trim() || steering}>
            Nudge
          </Button>
        </form>
      ) : null}
      <Composer<ComposerToken>
        rich
        label={COMPOSER_LABEL[mode]}
        placeholder={placeholderFor(mode, locked, tall)}
        segments={draft}
        onSegmentsChange={change}
        onSelectionChange={setSelection}
        editorRef={editorRef}
        onEditorKeyDown={mentions.onEditorKeyDown}
        renderToken={(token) => {
          const artifactKind = token.kind === "ref" ? mentions.artifactKinds.get(token.ref.id) : undefined;
          return <InlineEntityToken token={token} variant="editor" {...(artifactKind ? { artifactKind } : {})} />;
        }}
        {...(mentions.listboxId ? { controlsId: mentions.listboxId } : {})}
        {...(mentions.activeOptionId ? { activeDescendant: mentions.activeOptionId } : {})}
        menu={mentions.menuElement}
        menuPlacement={menuPlacement}
        tall={tall}
        above={<ComposerContext compose={compose} temporary={temporary} />}
        controls={
          <>
            <PlusMenu compose={compose} mentions={mentions} editor={editorRef} busy={busy} temporary={temporary} plan={convo.plan} onPlan={convo.setPlan} />
            {temporary ? null : <ModelPicker />}
          </>
        }
        trailing={<ComposerMode convo={convo} />}
        running={busy}
        disabled={busy}
        hasAttachments={compose.files.length > 0}
        onPasteFiles={(files) => {
          void compose.add(files);
        }}
        onDropFiles={(files) => {
          void compose.add(files);
        }}
        {...(temporary ? {} : { onStop: convo.turns.stop })}
        onSend={() => {
          convo.sendComposed(draft);
        }}
      />
      {temporary ? null : <ComposerQuota />}
    </div>
  );
}

export interface ConversationFooterProps {
  readonly convo: Conversation;
  readonly locked: boolean;
  /** Where the `/` and `@` menu opens: above the docked composer, below the centred New Chat one. */
  readonly menuPlacement?: ComposerMenuPlacement;
  /** The taller field of the centred New Chat composer. */
  readonly tall?: boolean;
}

/**
 * The composer: one white box with the words on top and, under them, the + menu (file, @, /, Plan), the model Liber
 * answers with, a removable chip for each mode that is on, and the send key at the end.
 */
export function ConversationFooter({ convo, locked, menuPlacement = "top", tall = false }: ConversationFooterProps) {
  const { temporary } = useShell();
  if (convo.picking && !temporary) {
    return (
      <SelectionBar
        stream={convo.stream}
        messages={convo.messages}
        chosen={convo.picking}
        onDone={() => {
          convo.setPicking(null);
        }}
      />
    );
  }
  // Keyed by conversation, so a caret or an open menu never carries over to another chat's draft.
  return <ChatComposer key={convo.key} convo={convo} locked={locked} menuPlacement={menuPlacement} tall={tall} />;
}

/** What the open conversation is called, and the Space it belongs to. */
export function useConversationName(stream: StreamRef): string {
  const key = streamKey(stream);
  const thread = useThreads().find((t) => t.key === key);
  const space = useItem((stream.stream === "space" ? stream.spaceId : "") as SpaceId);
  if (stream.stream === "companion") return "Main chat";
  if (stream.stream === "space") return space?.kind === "space" ? space.fields.name : "Space chat";
  return thread?.title ?? "Chat";
}
