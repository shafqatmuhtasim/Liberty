import { useChat, useItem, useLiberty, useThreads } from "@liberty/client";
import {
  AtIcon,
  Button,
  Card,
  CheckCircleIcon,
  ChipButton,
  Composer,
  EyeIcon,
  EyeOffIcon,
  IconButton,
  Mark,
  Message,
  RefreshIcon,
  ReplyArrowIcon,
  ShieldAlertIcon,
  Thought,
  ToneTag,
  Tooltip,
  toast,
} from "@liberty/ds";
import type { LedgerId, Outcome, SpaceId, StreamRef } from "@liberty/domain";
import { Fragment, useEffect, useRef, useState } from "react";
import { useShell } from "./context";
import type { Asked } from "./context";
import { newestReadable, unreadAnchor, withSeparators } from "./conversation-model";
import { AttachButton, ComposerContext, useComposerContext } from "./composer-context";
import { useComposerMentions } from "./composer-mentions";
import type { MentionRef, SelectedSkill } from "./composer-mentions";
import { FormattedReply } from "./formatted-reply";
import { MessageRow } from "./message-row";
import { ModelPicker } from "./model-picker";
import { useOperatorSlots } from "./operator-slots";
import { OutcomeView } from "./outcomes";
import { ProposalView, useProposalFeed } from "./proposals";
import { SelectionBar } from "./selection-bar";
import { TemporaryPane } from "./temporary-pane";
import { isReasoning, thoughtStep, useTurns } from "./turns";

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

/** Everything one conversation view needs: its messages, turns, plan and selection state, and where it is scrolled. */
export function useConversation(stream: StreamRef, active: boolean) {
  const shell = useShell();
  const store = useLiberty();
  const { asked, takeAsked, temporary, temporaryChat } = shell;
  const { channel, messages, activeTurn, taint } = useChat(stream);
  const turns = useTurns(channel, shell.viewContext);
  const proposals = useProposalFeed((proposal) => sameStream(proposal.stream, stream));
  const key = streamKey(stream);
  const thread = useThreads().find((t) => t.key === key);
  const [hiddenBefore, setHiddenBefore] = useHiddenHistory(key);
  const [plan, setPlan] = useState(false);
  const [picking, setPicking] = useState<ReadonlySet<LedgerId> | null>(null);
  const loaded = useRef(new Set<string>());
  const [anchor, setAnchor] = useState<{ readonly key: string; readonly id: LedgerId | null }>({ key, id: null });
  const anchored = useRef(new Set<string>());

  // Each stream's history loads once, the first time it is opened.
  useEffect(() => {
    if (!active || loaded.current.has(key)) return;
    loaded.current.add(key);
    void channel.loadOlder().catch(() => undefined);
  }, [active, key, channel]);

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
  /** What you typed in the composer, with structured @refs, explicit /skill, context chips and attached files. */
  const sendComposed = (typed: string, extra?: { readonly refs?: readonly MentionRef[]; readonly skill?: SelectedSkill | null }) => {
    const chosen = compose.take(typed);
    const refs = extra?.refs?.map((ref) => ({ kind: ref.kind, id: ref.id, label: ref.label }));
    const skillId = extra?.skill?.id;
    if (temporary && temporaryChat.chat) void temporaryChat.chat.send(chosen.text);
    else {
      void turns.send(typed, plan ? "plan" : undefined, {
        text: chosen.text,
        context: chosen.context ?? null,
        attached: chosen.attached,
        ...(refs && refs.length > 0 ? { refs } : {}),
        ...(skillId ? { skillId } : {}),
      });
    }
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

/** A fresh chat: calm centered welcome mark, one question, and compact content-width ↳ starter pills (Ref 2). */
function EmptyChat({ onAsk }: { onAsk: (text: string) => void }) {
  return (
    <div className="arrive flex flex-1 flex-col items-start justify-end gap-4 pb-4">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="grid size-7 place-items-center rounded-row bg-sunken text-ink-2">
          <span className="size-4">
            <Mark brand="liber" />
          </span>
        </span>
        <p className="text-subtitle text-ink">What should we work on?</p>
      </div>
      <div className="flex flex-col items-start gap-2">
        {OPENERS.map((opener) => (
          <ChipButton
            key={opener.label}
            variant="line"
            onClick={() => {
              onAsk(opener.ask);
            }}
            className="gap-2"
          >
            <span aria-hidden="true" className="inline-flex shrink-0 text-ink-3">
              <ReplyArrowIcon size={14} />
            </span>
            <span>{opener.label}</span>
          </ChipButton>
        ))}
      </div>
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

function Notices({ convo }: { convo: Conversation }) {
  const { hiddenCount } = convo;
  return (
    <>
      {convo.taint === "tainted" ? (
        <p className="arrive flex items-start gap-2 rounded-xs bg-accent-soft px-3 py-2.5 text-label text-accent-text">
          <span className="inline-grid pt-0.5">
            <ShieldAlertIcon size={16} />
          </span>
          External content is in this chat. Liber will ask before making changes.
        </p>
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
      <Card variant="raised" padding="md" role="alert" className="flex flex-col gap-2.5">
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
    <div ref={body} className="flex min-h-full flex-1 flex-col justify-end gap-4 px-4 pt-4 pb-3">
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

const PLACEHOLDER = { chat: "Ask Liber…", plan: "Talk it through. Nothing starts until you press Start.", temporary: "Temporary chat. Nothing is saved." } as const;

const COMPOSER_LABEL = { chat: "Message Liber", plan: "Message Liber in Plan mode", temporary: "Message Liber in a temporary chat" } as const;

/**
 * Ref 3 composer footer: two-zone floating well with +, /, @, inline provider+model typography left,
 * and a quiet Plan mode toggle right (Temporary moved into the chat header).
 */
export function ConversationFooter({ convo, locked }: { convo: Conversation; locked: boolean }) {
  const { temporary, temporaryChat } = useShell();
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
    <div className="px-4 pt-2 pb-4">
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
            <AttachButton compose={convo.compose} disabled={busy} />
            {temporary ? null : (
              <>
                <Tooltip label="Skills and commands" shortcut="/">
                  <IconButton
                    label="Skills and commands"
                    shape="square"
                    pressed={mentions.mode === "/"}
                    disabled={busy}
                    icon={<span className="text-label leading-none">/</span>}
                    onClick={() => {
                      mentions.openMenu("/");
                      textareaRef.current?.focus();
                    }}
                  />
                </Tooltip>
                <Tooltip label="Mention space, file, or connector" shortcut="@">
                  <IconButton
                    label="Mention context"
                    shape="square"
                    pressed={mentions.mode === "@"}
                    disabled={busy}
                    icon={<AtIcon size={16} />}
                    onClick={() => {
                      mentions.openMenu("@");
                      textareaRef.current?.focus();
                    }}
                  />
                </Tooltip>
                <ModelPicker />
              </>
            )}
          </>
        }
        trailing={
          temporary ? (
            <ToneTag tone="amber" size="xs">
              Temporary
            </ToneTag>
          ) : (
            <Tooltip label="Draft a plan before taking action">
              <Button
                variant={convo.plan ? "secondary" : "ghost"}
                size="xs"
                role="radio"
                aria-checked={convo.plan}
                aria-label="Plan"
                onClick={() => {
                  convo.setPlan(!convo.plan);
                }}
              >
                {convo.plan ? <ToneTag tone="amber" size="xs" dot>Plan</ToneTag> : "Plan"}
              </Button>
            </Tooltip>
          )
        }
        running={busy}
        disabled={busy}
        onSend={submit}
      />
    </div>
  );
}

/** The small tools every conversation header shares: Temporary toggle, choose messages, hide history, and clean reset. */
export function ConversationTools({ convo }: { convo: Conversation }) {
  const { temporary, setTemporary } = useShell();
  const { messages, hiddenCount, taint, picking } = convo;
  const reset = () => {
    void convo.channel
      .cleanReset()
      .then(() => {
        convo.turns.clear();
        toast("Chat reset. External content cleared.");
      })
      .catch(() => {
        toast("Couldn’t reach the server. Try again.");
      });
  };
  return (
    <>
      <Tooltip label={temporary ? "Leave temporary chat" : "Start a temporary chat"}>
        <Button
          variant={temporary ? "secondary" : "ghost"}
          size="xs"
          aria-pressed={temporary}
          onClick={() => {
            setTemporary(!temporary);
          }}
        >
          {temporary ? <ToneTag tone="amber" size="xs" dot>Temporary</ToneTag> : "Temporary"}
        </Button>
      </Tooltip>
      {!temporary && taint === "tainted" ? (
        <Button variant="secondary" size="xs" onClick={reset}>
          Clean reset
        </Button>
      ) : null}
      {!temporary && messages.length > 0 ? (
        <Tooltip label={picking ? "Stop choosing messages" : "Choose messages"}>
          <IconButton
            label={picking ? "Stop choosing messages" : "Choose messages"}
            icon={<CheckCircleIcon />}
            shape="square"
            pressed={picking !== null}
            onClick={() => {
              convo.setPicking(picking ? null : new Set());
            }}
          />
        </Tooltip>
      ) : null}
      {!temporary && messages.length > 0 ? (
        <Tooltip label={hiddenCount > 0 ? "Show chat history" : "Hide chat history"}>
          <IconButton
            label={hiddenCount > 0 ? "Show chat history" : "Hide chat history"}
            icon={hiddenCount > 0 ? <EyeIcon /> : <EyeOffIcon />}
            shape="square"
            onClick={() => {
              if (hiddenCount > 0) {
                convo.setHiddenBefore(null);
                return;
              }
              const latest = messages.at(-1);
              if (!latest) return;
              convo.setHiddenBefore(latest.at);
              toast("Chat history hidden. Liber still remembers it.");
            }}
          />
        </Tooltip>
      ) : null}
    </>
  );
}

/** What the open conversation is called, and the Space it belongs to. */
export function useConversationName(stream: StreamRef): string {
  const key = streamKey(stream);
  const thread = useThreads().find((t) => t.key === key);
  const space = useItem((stream.stream === "space" ? stream.spaceId : "") as SpaceId);
  if (stream.stream === "companion") return "Main chat";
  if (stream.stream === "space") return space?.kind === "space" ? space.fields.name : "Space chat";
  return thread?.title ?? "Thread";
}
