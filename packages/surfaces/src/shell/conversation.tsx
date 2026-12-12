import { useChat, useItem, useLiberty, useThreads } from "@liberty/client";
import { Button, Card, ChipButton, Composer, Mark, Message, RefreshIcon, ResetIcon, ShieldAlertIcon, Thought, segmentsLength, toast } from "@liberty/ds";
import type { EditorSelection, InlineEditorHandle } from "@liberty/ds";
import { displayChatText } from "@liberty/domain";
import type { LedgerId, LedgerMessage, Outcome, SerializedChatDocument, SpaceId, StreamRef } from "@liberty/domain";
import { Fragment, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { EMPTY_DRAFT, draftToWire } from "./chat-draft";
import type { ChatDraft, ComposerToken } from "./chat-draft";
import { useShell } from "./context";
import type { Asked } from "./context";
import { newestReadable, unreadAnchor, withSeparators } from "./conversation-model";
import { ComposerContext, useComposerContext } from "./composer-context";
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
      .catch(() => undefined);
  }, [active, key, channel]);
  return messageCount > 0 || ready.has(key);
}

/** The composer's own draft: it lives with the conversation, so moving between New Chat and the docked chat keeps it. */
function useDraftLifecycle(key: string, active: boolean, setPlan: (plan: boolean) => void) {
  const { draftPrefill, consumeDraftPrefill } = useShell();
  const [draft, setDraft] = useState<ChatDraft>(EMPTY_DRAFT);
  const [focusPending, setFocusPending] = useState(false);
  const editorRef = useRef<InlineEditorHandle<ComposerToken> | null>(null);

  // A draft handed over from elsewhere is applied once, to the conversation it was made for, and left editable.
  useEffect(() => {
    if (!active || !draftPrefill || draftPrefill.streamKey !== key) return;
    setDraft(draftPrefill.value);
    if (draftPrefill.mode === "plan") setPlan(true);
    consumeDraftPrefill(draftPrefill.id);
    if (draftPrefill.focus) setFocusPending(true);
  }, [active, key, draftPrefill, consumeDraftPrefill, setPlan]);

  return {
    draft,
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
export function composedOf(wire: SerializedChatDocument, chosen: ReturnType<Compose["take"]>): Composed {
  return {
    text: chosen.text,
    context: chosen.context ?? null,
    attached: chosen.attached,
    ...(wire.refs && wire.refs.length > 0 ? { refs: wire.refs } : {}),
    ...(wire.skillId ? { skillId: wire.skillId } : {}),
    ...(wire.inline ? { inline: wire.inline } : {}),
  };
}

/** Everything one conversation view needs: its messages, turns, plan and selection state, and where it is scrolled. */
export function useConversation(stream: StreamRef, active: boolean) {
  const shell = useShell();
  const store = useLiberty();
  const { asked, takeAsked, temporary, temporaryChat } = shell;
  const { channel, messages, activeTurn, taint } = useChat(stream);
  const key = streamKey(stream);
  const [plan, setPlan] = useState(false);
  const lifecycle = useDraftLifecycle(key, active, setPlan);
  const { draft, setDraft, requestFocus } = lifecycle;
  const turns = useTurns(channel, shell.viewContext, {
    onRestoreDraft: (restored, mode) => {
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

  const compose = useComposerContext(key);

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
      void temporaryChat.chat.send(compose.take(shown).text);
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

/** Scrolls the conversation: to a message a link points at, to the first unread, or to the newest, and remembers where you were. */
function useScroller(convo: Conversation, body: React.RefObject<HTMLDivElement | null>) {
  const { jump, clearJump } = useShell();
  const [away, setAway] = useState(false);
  const placed = useRef<string | null>(null);
  const { key, anchorId, messages } = convo;

  const scroller = () => body.current?.parentElement ?? null;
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
  const count = messages.length + convo.proposals.length + convo.turns.pendingOutcomes.length + convo.activeTurn.steps.length + convo.activeTurn.streamingText.length;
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
          marked={jump?.id === message.id}
        />
      </Fragment>
    );
  });
}

/** What Liber is doing right now: the work so far, and the reply as it is written. */
function LiveTurn({ convo }: { convo: Conversation }) {
  const { activeTurn } = convo;
  if (!activeTurn.running) return null;
  return (
    <>
      <Thought status="working" reveal={activeTurn.steps.some(isReasoning) ? "while-working" : "closed"} steps={activeTurn.steps.map(thoughtStep)} />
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

/** The scrolling part of a conversation: messages with day separators, the unread divider, plans, live work and failures. */
export function ConversationBody({ convo, openSettings }: { convo: Conversation; openSettings: (tab?: "brain") => void }) {
  const { temporary } = useShell();
  const { Feed } = useOperatorSlots();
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
          {visible.length === 0 && !activeTurn.running ? <EmptyChat onAsk={convo.send} /> : null}
          <MessageList convo={convo} />
          {proposals.map((proposal) => (
            <ProposalView key={proposal.id} proposal={proposal} />
          ))}
          <Feed stream={convo.stream} />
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

const COMPOSER_LABEL = { chat: "Message Liber", plan: "Message Liber in Plan mode", temporary: "Message Liber in a temporary chat" } as const;

/**
 * The composer: one white box with the words on top and, under them, the + menu (file, @, /, Plan), the model Liber
 * answers with, a removable chip for each mode that is on, and the send key at the end.
 */
export function ConversationFooter({ convo, locked }: { convo: Conversation; locked: boolean }) {
  const { temporary, setTemporary, temporaryChat } = useShell();
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mentions = useComposerMentions(draft, setDraft);
  const mode = temporary ? "temporary" : convo.plan ? "plan" : "chat";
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
  const busy = temporary ? temporaryChat.state.running : convo.activeTurn.running;
  const submit = (text: string) => {
    const selection = mentions.takeSelection();
    convo.sendComposed(text, selection);
  };

  return (
    <div className="px-4 pt-2 pb-4.5">
      <Composer
        label={COMPOSER_LABEL[mode]}
        placeholder={locked && mode === "chat" ? "What’s distracting you?" : PLACEHOLDER[mode]}
        value={draft}
        onValueChange={setDraft}
        textareaRef={textareaRef}
        onTextareaKeyDown={mentions.onTextareaKeyDown}
        {...(mentions.activeOptionId ? { activeDescendant: mentions.activeOptionId } : {})}
        menu={mentions.menuElement}
        tokens={mentions.tokenElements}
        above={<ComposerContext compose={convo.compose} temporary={temporary} />}
        controls={
          <>
            <PlusMenu compose={convo.compose} mentions={mentions} textarea={textareaRef} busy={busy} temporary={temporary} plan={convo.plan} onPlan={convo.setPlan} />
            {temporary ? null : <ModelPicker />}
          </>
        }
        trailing={
          temporary ? (
            <ModeChip
              label="Leave temporary chat"
              onRemove={() => {
                setTemporary(false);
              }}
            >
              Temporary
            </ModeChip>
          ) : convo.plan ? (
            <ModeChip
              label="Turn off Plan"
              onRemove={() => {
                convo.setPlan(false);
              }}
            >
              Plan
            </ModeChip>
          ) : null
        }
        running={busy}
        disabled={busy}
        onSend={submit}
      />
    </div>
  );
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
