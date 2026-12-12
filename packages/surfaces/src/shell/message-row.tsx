import { Button, Card, Check, PlayIcon, ShieldAlertIcon, cn } from "@liberty/ds";
import type { LedgerMessage, Outcome, StreamRef } from "@liberty/domain";
import { useOptionalShell } from "./context";
import { canStart } from "./conversation-model";
import { MessageActions, readableMessageText } from "./message-actions";
import { useOperatorSlots } from "./operator-slots";
import { OutcomeView } from "./outcomes";
import { ReplySequence, ReplyThought } from "./reply-sequence";
import type { FinishedThought } from "./turns";

export interface Picking {
  readonly checked: boolean;
  readonly toggle: () => void;
}

export interface MessageRowProps {
  readonly message: LedgerMessage;
  readonly thought: FinishedThought | undefined;
  readonly outcomes: readonly { readonly key: string; readonly outcome: Outcome }[] | undefined;
  /** Set while choosing messages to split into a thread: each row shows a tick. */
  readonly picking?: Picking | undefined;
  /** Presses Start on this message, a plan. */
  readonly onStart?: (() => void) | undefined;
  /** The message a link back from a thread lands on. */
  readonly marked?: boolean;
  /** This conversation's registry key. With it, "Worked for …" opens the run trace beside the chat. */
  readonly streamKey?: string | undefined;
  /** Asks for this reply again. Without it no Try again is offered. */
  readonly onTryAgain?: (() => void) | undefined;
}

const COMPANION: StreamRef = { stream: "companion" };

/** The note under a plan that has not been started. Nothing it describes has happened. */
function PlanFooter({ onStart }: { onStart: () => void }) {
  return (
    <Card variant="inset" padding="none">
      <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
        <p className="min-w-0 flex-1 text-label text-ink-2">This is a plan. Nothing has started.</p>
        <Button variant="primary" size="xs" icon={<PlayIcon />} onClick={onStart}>
          Start
        </Button>
      </div>
    </Card>
  );
}

/** Under a reply's words: a note on outside content, the background work it started, and what the turn did. */
function Beneath({ message, outcomes, onStart, durable }: { message: LedgerMessage; outcomes: MessageRowProps["outcomes"]; onStart: MessageRowProps["onStart"]; durable: boolean }) {
  const { JobReceipt } = useOperatorSlots();
  const stream = useOptionalShell()?.stream ?? COMPANION;
  const mine = message.principal === "user";
  // When the turn already rendered a live widget block, keep the commit receipt compact so items aren't listed twice.
  const hasBlock = message.parts.some((part) => part.part === "block");
  return (
    <>
      {message.label === "external" && !mine ? (
        <p className="flex items-center gap-1.5 text-caption text-ink-3">
          <ShieldAlertIcon size={14} />
          Based on external content
        </p>
      ) : null}
      {durable && !mine ? <JobReceipt messageId={message.id} stream={stream} /> : null}
      {outcomes?.map(({ key: id, outcome }) => (
        <OutcomeView key={id} outcome={outcome} compact={hasBlock} />
      ))}
      {message.interrupted ? <p className="text-caption text-ink-3">Stopped early.</p> : null}
      {canStart(message) && onStart ? <PlanFooter onStart={onStart} /> : null}
      {message.plan === "started" ? <p className="text-caption text-ink-3">Plan started.</p> : null}
    </>
  );
}

/** One line of the ledger: its parts in order, then what the turn did and what you can do with the reply. */
export function MessageRow({ message, thought, outcomes, picking, onStart, marked = false, streamKey, onTryAgain }: MessageRowProps) {
  const from = message.principal === "user" ? "user" : "liber";
  const durable = !String(message.id).startsWith("pending-");
  return (
    <div
      id={`m-${String(message.id)}`}
      data-marked={marked ? "" : undefined}
      className={cn("group/line relative flex gap-2.5", marked && "-mx-2 rounded-sm bg-accent-soft px-2 py-1.5")}
    >
      {picking && durable ? (
        <span className="pt-1.5">
          <Check label={`Choose this message: ${readableMessageText(message).slice(0, 40)}`} checked={picking.checked} onCheckedChange={picking.toggle} />
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {thought ? <ReplyThought id={message.id} thought={thought} streamKey={streamKey} /> : null}
        <ReplySequence message={message} from={from} />
        <Beneath message={message} outcomes={outcomes} onStart={onStart} durable={durable} />
        {picking ? null : <MessageActions message={message} from={from} durable={durable} onTryAgain={onTryAgain} />}
      </div>
    </div>
  );
}
