import type { LedgerId, LedgerMessage } from "@liberty/domain";
import { Message, Thought } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import { UserWords } from "./composer-context";
import { FormattedReply } from "./formatted-reply";
import { useMessageCitations } from "./reply-citations";
import type { CitationMap } from "./reply-citations";
import { groupReplyParts } from "./reply-groups";
import type { ReplyGroup } from "./reply-groups";
import { PartView } from "./reply-parts";
import { useSplit } from "./split-context";
import type { RunTraceStep, SplitController } from "./split-context";
import type { FinishedThought } from "./turns";
import { WidgetGrid } from "./widgets/widget-grid";

function TextGroup({ group, from, citations }: { readonly group: Extract<ReplyGroup, { kind: "text" }>; readonly from: "user" | "liber"; readonly citations: CitationMap }) {
  if (group.text.trim() === "") return null;
  return (
    <Message from={from}>
      {from === "liber" ? <FormattedReply text={group.text} citations={citations} /> : <UserWords text={group.text} {...(group.inline ? { inline: group.inline } : {})} />}
    </Message>
  );
}

interface GroupProps {
  readonly group: ReplyGroup;
  readonly from: "user" | "liber";
  readonly citations: CitationMap;
  readonly ledgerId: LedgerId;
}

function ImagesGroup({
  group,
  from,
  ledgerId,
}: {
  readonly group: Extract<ReplyGroup, { kind: "images" }>;
  readonly from: "user" | "liber";
  readonly ledgerId: LedgerId;
}) {
  return (
    <div className={from === "user" ? "arrive flex max-w-[78%] flex-wrap justify-end gap-2 self-end" : "arrive flex max-w-full flex-wrap gap-2"}>
      {group.images.map((image, idx) => (
        <PartView key={`${group.key}-${String(idx)}`} part={image} ledgerId={ledgerId} partIndex={group.start + idx} />
      ))}
    </div>
  );
}

function Group({ group, from, citations, ledgerId }: GroupProps) {
  switch (group.kind) {
    case "text":
      return <TextGroup group={group} from={from} citations={citations} />;
    case "images":
      return <ImagesGroup group={group} from={from} ledgerId={ledgerId} />;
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

/** Opens a turn's trace beside the chat. The trace filed when the turn ran says more than the pill does, so it stays. */
export function openRunTrace(split: SplitController, streamKey: string, id: LedgerId, thought: FinishedThought): void {
  if (!split.getRunTrace(streamKey, id)) split.publishRunTrace({ id, streamKey, seconds: thought.seconds, steps: thought.steps.map(traceStep) });
  split.openSplitTab({ kind: "run", id, streamKey }, "Run trace");
}

/** The split view, where there is one: a chat drawn outside it has nowhere to put a trace. */
function useTraceSplit(): SplitController | null {
  try {
    return useSplit();
  } catch {
    return null;
  }
}

/**
 * "Worked for 12s". With a split view and a conversation to file it under, pressing it opens the run trace beside the
 * chat; without them the steps open in place.
 */
export function ReplyThought({ id, thought, streamKey }: { readonly id: LedgerId; readonly thought: FinishedThought; readonly streamKey: string | undefined }) {
  const split = useTraceSplit();
  const traced = split !== null && streamKey !== undefined && thought.steps.length > 0;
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
