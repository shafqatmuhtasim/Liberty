import { useChat, useItem, useLiberty, useLockdownStatus } from "@liberty/client";
import type { ActiveStep, ChatChannel } from "@liberty/client";
import { Button, Composer, Drawer, IconButton, Message, Segmented, Thought, cn, toast } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import type { LedgerId, LedgerMessage, Outcome, SpaceId, StreamRef, TurnEvent } from "@liberty/domain";
import { EraserIcon, ShieldWarningIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { COMPANION_STREAM, useShell } from "./context";
import type { Asked } from "./context";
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
function useTurns(channel: ChatChannel) {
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
    send: (text: string, via: "typed" | "voice") => run(channel.send({ text, via })),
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

/** Liber: docked at the edge of the frame on a desktop, a sheet you drag away on a phone. */
export function LiberCompanion() {
  const shell = useShell();
  const { stream, drawer, setDrawer, listening, setListening } = shell;
  const { channel, messages, activeTurn, taint } = useChat(stream);
  const presence = useLiberPresence(stream, listening);
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const turns = useTurns(channel);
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

  return (
    <Drawer
      label="Liber"
      open={drawer}
      onOpenChange={setDrawer}
      flush
      glass={locked}
      className="h-full w-(--container-drawer) max-sheet:w-auto"
      header={
        <>
          <div className="flex h-16 items-center gap-2.5 ps-4.5 pe-3.5">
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
            <IconButton
              label="Hide Liber"
              icon={<SidebarSimpleIcon />}
              onClick={() => {
                setDrawer(false);
              }}
              className="max-sheet:hidden"
            />
          </div>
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
  );
}
