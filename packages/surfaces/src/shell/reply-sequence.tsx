import type { ChatMentionData, LedgerId, LedgerMessage } from "@liberty/domain";
import { Message, Thought } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import { splitAttached } from "./attachments";
import { draftFromInline } from "./chat-draft";
import { UserWords } from "./composer-context";
import { InlineEntityToken } from "./entity-navigation";
import { FormattedReply } from "./formatted-reply";
import { useMessageCitations } from "./reply-citations";
import type { CitationMap } from "./reply-citations";
import { groupReplyParts } from "./reply-groups";
import type { ReplyGroup } from "./reply-groups";
import { PartView } from "./reply-parts";
import { useOptionalSplit } from "./split-context";
import type { RunTraceStep, SplitController } from "./split-context";
import type { FinishedThought } from "./turns";
import { WidgetGrid } from "./widgets/widget-grid";

/** The owner's words, with each @ or / mention drawn as the thing it names. Attached file lines stay underneath. */
export function UserText({ text, inline }: { readonly text: string; readonly inline?: ChatMentionData | undefined }) {
  if (!inline || inline.mentions.length === 0) return <UserWords text={text} />;
  // Mention offsets count from the start of the message, and attached files are only ever appended after the words.
  const { words, attached } = splitAttached(text);
  return (
    <>
      {draftFromInline(words, inline).map((segment, index) =>
        segment.type === "text" ? (
          <span key={`text-${String(index)}`}>{segment.text}</span>
        ) : (
          <InlineEntityToken key={segment.key} token={segment.token} variant="link" />
        ),
      )}
      {attached.length > 0 ? <UserWords text={text.slice(words.length)} /> : null}
    </>
  );
}

function TextGroup({ group, from, citations }: { readonly group: Extract<ReplyGroup, { kind: "text" }>; readonly from: "user" | "liber"; readonly citations: CitationMap }) {
  if (group.text.trim() === "") return null;
  return (
    <Message from={from}>
      {from === "liber" ? <FormattedReply text={group.text} citations={citations} /> : <UserText text={group.text} inline={group.inline} />}
    </Message>
  );
}

interface GroupProps {
  readonly group: ReplyGroup;
  readonly from: "user" | "liber";
  readonly citations: CitationMap;
  readonly ledgerId: LedgerId;
}

function Group({ group, from, citations, ledgerId }: GroupProps) {
  switch (group.kind) {
    case "text":
      return <TextGroup group={group} from={from} citations={citations} />;
    case "grid":
      return (
        <WidgetGrid variant={group.variant}>
          {group.blocks.map((block, index) => (
            <PartView key={`${group.key}-${String(index)}`} part={{ part: "block", block }} />
          ))}
        </WidgetGrid>
      );
    case "part":
      return <PartView part={group.part} ledgerId={ledgerId} partIndex={group.index} />;
  }
}

/** A message's parts in the order they were written: prose, then a table, then more prose, never prose first. */
export function ReplySequence({ message, from }: { readonly message: LedgerMessage; readonly from: "user" | "liber" }) {
  const citations = useMessageCitations(message);
  return groupReplyParts(message.parts).map((group) => <Group key={group.key} group={group} from={from} citations={citations} ledgerId={message.id} />);
}

const TRACE_STATUS: Readonly<Record<ThoughtStep["status"], RunTraceStep["status"]>> = { done: "done", active: "running", pending: undefined };

function traceStep(step: ThoughtStep): RunTraceStep {
  const status = TRACE_STATUS[step.status];
  return {
    label: step.label,
    ...(status ? { status } : {}),
    ...(step.detail ? { detail: step.detail } : {}),
    ...(step.source ? { source: step.source } : {}),
  };
}

export function openRunTrace(split: SplitController, streamKey: string, id: LedgerId, thought: FinishedThought): void {
  split.publishRunTrace({ id, streamKey, seconds: thought.seconds, steps: thought.steps.map(traceStep) });
  split.openSplitTab({ kind: "run", id, streamKey }, "Run trace");
}

/**
 * "Worked for 12s". With a stream to file it under, pressing it opens the run trace beside the chat; without one the
 * steps open in place.
 */
export function ReplyThought({ id, thought, streamKey }: { readonly id: LedgerId; readonly thought: FinishedThought; readonly streamKey: string | undefined }) {
  const split = useOptionalSplit();
  const traced = streamKey !== undefined && thought.steps.length > 0;
  return (
    <Thought
      seconds={thought.seconds}
      steps={thought.steps}
      {...(traced
        ? {
            onOpenTrace: () => {
              openRunTrace(split, streamKey, id, thought);
            },
          }
        : {})}
    />
  );
}
