import { useChat, useItem, useLiberty, useLockdownStatus } from "@liberty/client";
import type { ActiveStep, ChatChannel, ViewContext } from "@liberty/client";
import { Button, Composer, Drawer, IconButton, Message, Segmented, Thought, Tooltip, cn, toast, trackPointer, useSheet } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import type { LedgerId, LedgerMessage, Outcome, SpaceId, StreamRef, TurnEvent } from "@liberty/domain";
import { EraserIcon, EyeIcon, ShieldWarningIcon, SidebarSimpleIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { COMPANION_STREAM, DEFAULT_DRAWER_WIDTH, MAX_DRAWER_WIDTH, MIN_DRAWER_WIDTH, ROOM_NAME, useShell } from "./context";
import type { ActiveRoom, Asked } from "./context";
import { FormattedReply } from "./formatted-reply";
import { OutcomeView } from "./outcomes";
import { LiberAvatar, PRESENCE_LOOK, useLiberPresence } from "./presence";
import { ProposalView, useProposalFeed } from "./proposals";
import { PartView } from "./reply-parts";
import { useVoice } from "./voice";

const streamKey = (stream: StreamRef): string =>
  stream.stream === "companion" ? "companion" : stream.stream === "space" ? `space:${stream.spaceId}` : `thread:${stream.threadId}`;

const sameStream = (a: StreamRef | null, b: StreamRef): boolean => a !== null && streamKey(a) === streamKey(b);

/** The client's live step, in the words the Thought pill uses. A failed step is finished, with what went wrong under it. */
function thoughtStep(step: ActiveStep): ThoughtStep {
  return {
    id: step.id,
    label: step.label,
    status: step.status === "running" ? "active" : "done",
    ...(step.source ? { source: step.source } : {}),
    ...(step.status === "error" ? { detail: step.detail ?? "Didn’t finish" } : step.detail ? { detail: step.detail } : {}),
  };
}

interface FinishedThought {
  readonly steps: readonly ThoughtStep[];
  readonly seconds: number;
}

/** One line of the ledger: words in a Message, and any block, confirm or quote under it in its own view. */
function MessageRow({ message, thought }: { message: LedgerMessage; thought: FinishedThought | undefined }) {
  const store = useLiberty();
  const from = message.principal === "user" ? "user" : "liber";
  const words = message.parts.filter((part): part is Extract<typeof part, { part: "text" }> => part.part === "text");
  const rest = message.parts.filter((part) => part.part !== "text");
  const combinedText = words.map((part) => part.text).join("");
  const durable = !String(message.id).startsWith("pending-");
  const forget = () => {
    void store
      .forget({ kind: "ledger", id: message.id })
      .then((report) => {
        toast(report.needsReview.length > 0 ? `Forgotten. ${String(report.needsReview.length)} things it shaped are marked for review.` : "Forgotten.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      });
  };
  return (
    <div className="group/line relative flex flex-col gap-2">
      {thought ? <Thought seconds={thought.seconds} steps={thought.steps} /> : null}
      {combinedText ? (
        <Message from={from}>
          {from === "liber" ? <FormattedReply text={combinedText} /> : combinedText}
        </Message>
      ) : null}
      {message.label === "external" && from === "liber" ? (
        <p className="flex items-center gap-1.5 text-caption text-ink-3">
          <ShieldWarningIcon size={13} aria-hidden="true" />
          Written with outside words in view
        </p>
      ) : null}
      {rest.map((part, index) => (
        <PartView key={String(index)} part={part} />
      ))}
      {message.interrupted ? <p className="text-caption text-ink-3">Stopped before it finished.</p> : null}
      {durable ? (
        <span
          className={cn(
            "absolute -top-1.5 opacity-0 transition-opacity duration-hover ease-out group-hover/line:opacity-100 focus-within:opacity-100",
            from === "user" ? "start-0" : "end-0",
          )}
        >
          <IconButton label="Forget this message" icon={<EraserIcon />} onClick={forget} />
        </span>
      ) : null}
    </div>
  );
}

/** Talks to Liber and keeps what the turn produced: its steps and time, and every outcome it reported. */
function useTurns(channel: ChatChannel, context: ViewContext) {
  const [thoughts, setThoughts] = useState<ReadonlyMap<LedgerId, FinishedThought>>(new Map());
  const [outcomes, setOutcomes] = useState<readonly { readonly key: string; readonly outcome: Outcome }[]>([]);

  const run = async (events: AsyncIterable<TurnEvent>) => {
    const started = Date.now();
    const steps = new Map<string, ThoughtStep>();
    try {
      for await (const ev of events) {
        if (ev.ev === "step") {
          steps.set(ev.id, thoughtStep({ id: ev.id, label: ev.label, status: ev.status, ...(ev.source ? { source: ev.source } : {}), ...(ev.detail ? { detail: ev.detail } : {}) }));
        } else if (ev.ev === "outcome") {
          const outcome = ev.outcome;
          setOutcomes((list) => [...list, { key: `${String(started)}-${String(list.length)}`, outcome }]);
        } else if (ev.ev === "done") {
          const id = ev.message.id;
          const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
          setThoughts((map) => new Map(map).set(id, { steps: [...steps.values()], seconds }));
        } else if (ev.ev === "interrupted") {
          toast(ev.why === "backend_lost" ? "Liber lost its connection mid-answer." : "Liber stopped.");
        }
      }
    } catch {
      toast("Liber couldn’t answer. Check the connection and try again.");
    }
  };

  return {
    thoughts,
    outcomes,
    // Every message carries what you are looking at, so Liber answers about the room, space, tab or doc in front of you.
    send: (text: string, via: "typed" | "voice") => run(channel.send({ text, via }, context)),
    clear: () => {
      setOutcomes([]);
    },
  };
}

function StreamSwitch() {
  const { stream, spaceId, talkIn } = useShell();
  const streamSpace = stream.stream === "space" ? stream.spaceId : null;
  const shown = streamSpace ?? spaceId;
  const space = useItem(shown ?? ("" as SpaceId));
  if (!shown || !space || space.kind !== "space") return null;
  return (
    <Segmented
      label="Where Liber talks"
      value={stream.stream === "space" ? "space" : "companion"}
      options={[
        { value: "companion", label: "Companion" },
        { value: "space", label: space.fields.name },
      ]}
      onValueChange={(value) => {
        talkIn(value === "space" ? { stream: "space", spaceId: shown } : COMPANION_STREAM);
      }}
      className="mx-4.5 mb-2"
    />
  );
}

const isActiveRoom = (room: string): room is ActiveRoom => Object.hasOwn(ROOM_NAME, room);

/** A tab id as words: "ai-brain" reads "Ai brain", while a label someone already wrote is kept as it is. */
function crumbWords(value: string): string {
  if (/[A-Z\s]/.test(value)) return value;
  const words = value.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What Liber is shown with each message, as a short trail: room, space or track, tab, then the thing open in it. */
function useContextTrail(): readonly string[] {
  const { viewContext } = useShell();
  const space = useItem((viewContext.spaceId ?? "") as SpaceId);
  const spaceName = viewContext.spaceName ?? (space?.kind === "space" ? space.fields.name : null);
  return [
    isActiveRoom(viewContext.room) ? ROOM_NAME[viewContext.room] : crumbWords(viewContext.room),
    spaceName,
    viewContext.trackGoal ?? null,
    viewContext.tab ? crumbWords(viewContext.tab) : null,
    viewContext.subskillName ?? null,
    viewContext.itemTitle ?? null,
  ].filter((crumb): crumb is string => typeof crumb === "string" && crumb.trim() !== "");
}

/** The live context line under Liber's name: a quiet hairline pill with an eye and the trail of what it sees. */
function ContextIndicator() {
  const trail = useContextTrail();
  return (
    <div className="px-4.5 pb-3">
      <p
        title={`Liber sees ${trail.join(" · ")}`}
        className="inline-flex h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-sunken ps-2 pe-2.5 text-caption text-ink-2 shadow-hairline"
      >
        <EyeIcon size={13} aria-hidden="true" className="shrink-0 text-ink-3" />
        <span className="sr-only">Liber sees: </span>
        {trail.map((crumb, index) => (
          <Fragment key={`${String(index)}-${crumb}`}>
            {index > 0 ? <span aria-hidden="true" className="size-0.75 shrink-0 rounded-full bg-ink-4" /> : null}
            <span className={cn("min-w-0 truncate", index === trail.length - 1 ? "font-medium text-ink" : "max-w-32")}>{crumb}</span>
          </Fragment>
        ))}
      </p>
    </div>
  );
}

const KEY_STEP = 24;

/** The widest Liber may be in this window, so the room beside it always keeps a usable column. */
const widest = () => Math.max(MIN_DRAWER_WIDTH, Math.min(MAX_DRAWER_WIDTH, window.innerWidth - 640));

/**
 * The seam on Liber's start edge. Drag it to set the panel's width (it follows the hand exactly: the frame's glide
 * is off while you hold it), double-click it to go back to 420px, or focus it and use the arrow keys. A hairline
 * firms up along the edge and a grip appears under the pointer; at rest it is invisible.
 */
function ResizeHandle({ onResizingChange }: { onResizingChange?: ((resizing: boolean) => void) | undefined }) {
  const { drawerWidth, setDrawerWidth } = useShell();
  const [resizing, setResizing] = useState(false);

  const begin = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const start = drawerWidth;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const body = document.body.style;
    const before = { cursor: body.cursor, userSelect: body.userSelect };
    let last = start;
    trackPointer(event, {
      threshold: 1,
      onStart: () => {
        setResizing(true);
        onResizingChange?.(true);
        body.cursor = "col-resize";
        body.userSelect = "none";
      },
      onMove: (dx) => {
        last = Math.min(widest(), start + (rtl ? dx : -dx));
        setDrawerWidth(last, false);
      },
      onEnd: ({ moved }) => {
        body.cursor = before.cursor;
        body.userSelect = before.userSelect;
        if (!moved) return;
        setDrawerWidth(last);
        setResizing(false);
        onResizingChange?.(false);
      },
    });
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const wider = rtl ? "ArrowRight" : "ArrowLeft";
    const narrower = rtl ? "ArrowLeft" : "ArrowRight";
    const next =
      event.key === wider
        ? drawerWidth + KEY_STEP
        : event.key === narrower
          ? drawerWidth - KEY_STEP
          : event.key === "Home"
            ? MIN_DRAWER_WIDTH
            : event.key === "End"
              ? widest()
              : event.key === "Enter"
                ? DEFAULT_DRAWER_WIDTH
                : null;
    if (next === null) return;
    event.preventDefault();
    setDrawerWidth(Math.min(widest(), next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Liber"
      aria-valuemin={MIN_DRAWER_WIDTH}
      aria-valuemax={MAX_DRAWER_WIDTH}
      aria-valuenow={drawerWidth}
      aria-valuetext={`${String(drawerWidth)} pixels wide`}
      tabIndex={0}
      data-resizing={resizing ? "" : undefined}
      onPointerDown={begin}
      onDoubleClick={() => {
        setDrawerWidth(DEFAULT_DRAWER_WIDTH);
      }}
      onKeyDown={keys}
      className="group/seam absolute inset-y-0 start-0 z-10 w-2.5 cursor-col-resize touch-none focus-visible:-outline-offset-2 max-sheet:hidden"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 start-0 w-px bg-line-2 opacity-0 transition-opacity duration-hover ease-out group-hover/seam:opacity-100 group-data-resizing/seam:opacity-100"
      />
      <span
        aria-hidden="true"
        className={cn(
          "absolute start-1 top-1/2 h-9 w-1 -translate-y-1/2 rounded-full bg-ink-4 opacity-0",
          "transition-[opacity,scale] duration-hover ease-out group-hover/seam:opacity-100 group-focus-visible/seam:opacity-100",
          "group-data-resizing/seam:scale-y-110 group-data-resizing/seam:bg-ink-3 group-data-resizing/seam:opacity-100",
        )}
      />
    </div>
  );
}

export interface LiberCompanionProps {
  /** Told when a drag on the resize seam starts and ends, so the frame can stop gliding and follow the hand. */
  onResizingChange?: (resizing: boolean) => void;
}

/** Liber: docked at the edge of the frame on a desktop, resizable from its start edge; a sheet you drag away on a phone. */
export function LiberCompanion({ onResizingChange }: LiberCompanionProps = {}) {
  const shell = useShell();
  const { stream, drawer, setDrawer, listening, setListening, openSettings: showSettings } = shell;
  const phone = useSheet();
  const { channel, messages, activeTurn, taint } = useChat(stream);
  const presence = useLiberPresence(stream, listening);
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const turns = useTurns(channel, shell.viewContext);
  const proposals = useProposalFeed((proposal) => sameStream(proposal.stream, stream));
  const loaded = useRef(new Set<string>());
  const body = useRef<HTMLDivElement>(null);

  useVoice(listening, setListening, (text) => {
    void turns.send(text, "voice");
  });

  // Words handed over from elsewhere, such as the spotlight's "Ask Liber", go out once, when Liber is free.
  const { asked, takeAsked } = shell;
  const sent = useRef<Asked | null>(null);
  useEffect(() => {
    if (asked === null || activeTurn.running || sent.current === asked) return;
    sent.current = asked;
    takeAsked(asked);
    void turns.send(asked.text, "typed");
  }, [asked, activeTurn.running, takeAsked, turns]);

  // Each stream's history loads once, the first time it is opened.
  const key = streamKey(stream);
  useEffect(() => {
    if (loaded.current.has(key)) return;
    loaded.current.add(key);
    void channel.loadOlder().catch(() => undefined);
  }, [key, channel]);

  // The newest line (including freshly mounted module blocks) stays in view.
  const partsCount = messages.reduce((sum, m) => sum + m.parts.length, 0);
  const count = messages.length + partsCount + proposals.length + turns.outcomes.length + activeTurn.steps.length + activeTurn.streamingText.length;
  useEffect(() => {
    const scroller = body.current?.parentElement;
    if (!scroller) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = requestAnimationFrame(() => {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [count]);

  const cleanReset = () => {
    void channel
      .cleanReset()
      .then(() => {
        turns.clear();
        toast("Clean slate. Outside words are out of this chat.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      });
  };

  const shownOutcomes = turns.outcomes.filter(({ outcome }) => outcome.kind !== "proposed" || !proposals.some((p) => p.id === outcome.proposal.id));

  const openSettings = () => {
    showSettings();
    if (phone) setDrawer(false);
  };

  return (
    <div className="relative flex h-full max-sheet:contents">
      {drawer ? <ResizeHandle onResizingChange={onResizingChange} /> : null}
      <Drawer
        label="Liber"
        open={drawer}
        onOpenChange={setDrawer}
        flush
        glass={locked}
        className="h-full w-[var(--drawer-width)] max-sheet:w-auto"
        header={
          <>
            <div className="flex h-15 items-center gap-2.5 ps-4.5 pe-2.5">
              <LiberAvatar presence={presence} size="md" />
              <div className="min-w-0 flex-1">
                <p className="text-body-sm leading-tight font-medium">Liber</p>
                <p className="truncate text-caption text-ink-2">{PRESENCE_LOOK[presence].line}</p>
              </div>
              {taint === "tainted" ? (
                <Button variant="secondary" size="xs" onClick={cleanReset}>
                  Clean reset
                </Button>
              ) : null}
              <Tooltip label="Liber Brain & Persona" shortcut="Ctrl ,">
                <IconButton label="Liber Brain & Persona" icon={<SlidersHorizontalIcon />} onClick={openSettings} />
              </Tooltip>
              <Tooltip label="Hide Liber" shortcut="Ctrl L">
                <IconButton
                  label="Hide Liber"
                  icon={<SidebarSimpleIcon mirrored />}
                  aria-keyshortcuts="Control+L"
                  onClick={() => {
                    setDrawer(false);
                  }}
                  className="max-sheet:hidden"
                />
              </Tooltip>
            </div>
            <ContextIndicator />
            <StreamSwitch />
          </>
        }
        footer={
          <div className="px-2.5 pt-1 pb-3">
            <Composer
              label="Message Liber"
              placeholder={locked ? "Tell Liber what’s pulling you" : "Ramble to Liber"}
              disabled={activeTurn.running}
              listening={listening}
              onListeningChange={setListening}
              onSend={(text) => {
                void turns.send(text, "typed");
              }}
            />
          </div>
        }
      >
        <div ref={body} className="flex min-h-full flex-col justify-end gap-3.5 px-4.5 pt-4 pb-3">
          {taint === "tainted" ? (
            <p className="arrive flex items-start gap-2 rounded-sm bg-accent-soft px-3 py-2.5 text-label text-accent-text">
              <ShieldWarningIcon size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              Outside words are in this chat, so I’ll ask before changing anything. A clean reset clears them.
            </p>
          ) : null}
          {messages.length === 0 && !activeTurn.running ? (
            <p className="self-center py-6 text-center text-label text-ink-3">Say anything. A plan, a worry, a half-thought.</p>
          ) : null}
          {messages.map((message) => (
            <MessageRow key={message.id} message={message} thought={turns.thoughts.get(message.id)} />
          ))}
          {proposals.map((proposal) => (
            <ProposalView key={proposal.id} proposal={proposal} />
          ))}
          {shownOutcomes.map(({ key: id, outcome }) => (
            <OutcomeView key={id} outcome={outcome} />
          ))}
          {activeTurn.running ? <Thought status="working" steps={activeTurn.steps.map(thoughtStep)} /> : null}
          {activeTurn.running && activeTurn.streamingText ? (
            <Message from="liber">
              <FormattedReply text={activeTurn.streamingText} streaming />
            </Message>
          ) : null}
        </div>
      </Drawer>
    </div>
  );
}
