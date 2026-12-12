import { useLiberty } from "@liberty/client";
import { Button, Card, Check, IconButton, Message, PlayIcon, ShieldAlertIcon, Thought, TrashIcon, cn, toast } from "@liberty/ds";
import type { LedgerMessage, Outcome } from "@liberty/domain";
import { UserWords } from "./composer-context";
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

type Part = LedgerMessage["parts"][number];

/** Everything under a message's words: blocks, what the turn did, and the state of a plan. */
function Beneath({ message, rest, outcomes, onStart }: { message: LedgerMessage; rest: readonly Part[]; outcomes: MessageRowProps["outcomes"]; onStart: MessageRowProps["onStart"] }) {
  // When the turn already rendered a live widget block, keep the commit receipt compact so items aren't listed twice.
  const hasBlock = rest.some((part) => part.part === "block");
  return (
    <>
      {rest.map((part, index) => (
        <PartView key={String(index)} part={part} />
      ))}
      {outcomes?.map(({ key: id, outcome }) => (
        <OutcomeView key={id} outcome={outcome} compact={hasBlock} />
      ))}
      {message.interrupted ? <p className="text-caption text-ink-3">Stopped early.</p> : null}
      {canStart(message) && onStart ? <PlanFooter onStart={onStart} /> : null}
      {message.plan === "started" ? <p className="text-caption text-ink-3">Plan started.</p> : null}
    </>
  );
}

function ForgetButton({ message, from }: { message: LedgerMessage; from: "user" | "liber" }) {
  const store = useLiberty();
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
      className={cn(
        "-mt-3 -mb-6 flex h-6 items-center opacity-0 transition-opacity duration-hover ease-out group-hover/line:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
        from === "user" ? "justify-end" : "justify-start",
      )}
    >
      <IconButton label="Forget this message" icon={<TrashIcon />} size="xs" shape="square" onClick={forget} />
    </div>
  );
}

/** A message's words, the thought behind them, and a note when they rest on outside content. */
function Words({ message, thought, text, from }: { message: LedgerMessage; thought: FinishedThought | undefined; text: string; from: "user" | "liber" }) {
  return (
    <>
      {thought ? <Thought seconds={thought.seconds} steps={thought.steps} /> : null}
      {text ? <Message from={from}>{from === "liber" ? <FormattedReply text={text} /> : <UserWords text={text} />}</Message> : null}
      {message.label === "external" && from === "liber" ? (
        <p className="flex items-center gap-1.5 text-caption text-ink-3">
          <ShieldAlertIcon size={14} />
          Based on external content
        </p>
      ) : null}
    </>
  );
}

/** One line of the ledger: words in a Message, and any block, confirm, quote or turn outcome under it. */
export function MessageRow({ message, thought, outcomes, picking, onStart, marked = false }: MessageRowProps) {
  const from = message.principal === "user" ? "user" : "liber";
  const words = message.parts.filter((part): part is Extract<typeof part, { part: "text" }> => part.part === "text");
  const rest = message.parts.filter((part) => part.part !== "text");
  const combinedText = words.map((part) => part.text).join("");
  const durable = !String(message.id).startsWith("pending-");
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
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Words message={message} thought={thought} text={combinedText} from={from} />
        <Beneath message={message} rest={rest} outcomes={outcomes} onStart={onStart} />
        {durable && !picking ? <ForgetButton message={message} from={from} /> : null}
      </div>
    </div>
  );
}
