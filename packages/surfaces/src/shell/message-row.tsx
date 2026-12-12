import { useLiberty } from "@liberty/client";
import { Button, Check, IconButton, Message, PlayIcon, ShieldAlertIcon, Thought, TrashIcon, cn, toast } from "@liberty/ds";
import type { LedgerMessage, Outcome } from "@liberty/domain";
import { canStart } from "./conversation-model";
import { FormattedReply } from "./formatted-reply";
import { OutcomeView } from "./outcomes";
import { PartView } from "./reply-parts";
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
}

/** The note under a plan that has not been started. Nothing it describes has happened. */
function PlanFooter({ onStart, disabled }: { onStart: () => void; disabled: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xs bg-sunken px-3 py-2.5 border border-line">
      <p className="min-w-0 flex-1 text-label text-ink-2">This is a plan. Nothing has started.</p>
      <Button variant="primary" size="xs" icon={<PlayIcon />} disabled={disabled} onClick={onStart}>
        Start
      </Button>
    </div>
  );
}

/** One line of the ledger: words in a Message, and any block, confirm, quote or turn outcome under it. */
export function MessageRow({ message, thought, outcomes, picking, onStart, marked = false }: MessageRowProps) {
  const store = useLiberty();
  const from = message.principal === "user" ? "user" : "liber";
  const words = message.parts.filter((part): part is Extract<typeof part, { part: "text" }> => part.part === "text");
  const rest = message.parts.filter((part) => part.part !== "text");
  const combinedText = words.map((part) => part.text).join("");
  const durable = !String(message.id).startsWith("pending-");
  // When the turn already rendered a live widget block, keep the commit receipt compact so items aren't listed twice.
  const hasBlock = rest.some((part) => part.part === "block");
  const forget = () => {
    void store
      .forget({ kind: "ledger", id: message.id })
      .then((report) => {
        const n = report.needsReview.length;
        toast(n > 0 ? `Forgotten. ${String(n)} ${n === 1 ? "item" : "items"} marked for review.` : "Forgotten.");
      })
      .catch(() => {
        toast("Couldn’t reach the server. Try again.");
      });
  };
  return (
    <div
      id={`m-${String(message.id)}`}
      data-marked={marked ? "" : undefined}
      className={cn("group/line relative flex gap-2.5", marked && "-mx-2 rounded-sm bg-accent-soft px-2 py-1.5")}
    >
      {picking && durable ? (
        <span className="pt-1.5">
          <Check label={`Choose this message: ${combinedText.slice(0, 40)}`} checked={picking.checked} onCheckedChange={picking.toggle} />
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {thought ? <Thought seconds={thought.seconds} steps={thought.steps} /> : null}
        {combinedText ? <Message from={from}>{from === "liber" ? <FormattedReply text={combinedText} /> : combinedText}</Message> : null}
        {message.label === "external" && from === "liber" ? (
          <p className="flex items-center gap-1.5 text-caption text-ink-3">
            <ShieldAlertIcon size={14} />
            Based on external content
          </p>
        ) : null}
        {rest.map((part, index) => (
          <PartView key={String(index)} part={part} />
        ))}
        {outcomes?.map(({ key: id, outcome }) => (
          <OutcomeView key={id} outcome={outcome} compact={hasBlock} />
        ))}
        {message.interrupted ? <p className="text-caption text-ink-3">Stopped early.</p> : null}
        {canStart(message) && onStart ? <PlanFooter onStart={onStart} disabled={false} /> : null}
        {message.plan === "started" ? <p className="text-caption text-ink-3">Plan started.</p> : null}
      </div>
      {durable && !picking ? (
        <span
          className={cn(
            "absolute -top-1.5 opacity-0 transition-opacity duration-hover ease-out group-hover/line:opacity-100 focus-within:opacity-100",
            from === "user" ? "start-0" : "end-0",
          )}
        >
          <IconButton label="Forget this message" icon={<TrashIcon />} onClick={forget} />
        </span>
      ) : null}
    </div>
  );
}
