import { useLiberty } from "@liberty/client";
import { Button, Card, CheckCircleIcon, toast } from "@liberty/ds";
import type { AnyBlock, CoreBlock, LiberDraftable, ReplyPart, TighteningEdit } from "@liberty/domain";
import { clampRemoteTighten, isCoreBlockName } from "@liberty/domain";
import { useState } from "react";
import type { ReactNode } from "react";
import { CoreBlockWidget } from "./chat-widgets";
import { FormattedReply } from "./formatted-reply";
import { InertText } from "./inert-text";
import { ModuleBlockSlot } from "./modules";
import { hhmm, nowInstant } from "./time";
import type { PartViews } from "./views";
import { rejectionWords, valueWords } from "./words";

function BlockCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="arrive">
      <Card padding="md">
        <h3 className="mb-2.5 text-label font-medium">{title}</h3>
        {children}
      </Card>
    </div>
  );
}

function BlockView({ block }: { block: AnyBlock }) {
  if (block.type === "unverified") {
    return (
      <BlockCard title="Something I couldn’t check">
        <p className="text-caption text-ink-3">{block.reason}. It is shown as plain words and does nothing.</p>
        <p className="mt-2 line-clamp-4 border-t border-line pt-2 text-caption wrap-break-word text-ink-2">{block.raw}</p>
      </BlockCard>
    );
  }
  if (isCoreBlockName(block.type)) return <CoreBlockWidget block={block as CoreBlock} />;
  return <ModuleBlockPart block={block as Extract<AnyBlock, { params: Readonly<Record<string, unknown>> }>} />;
}

/** A module's block, drawn live by its module when this build has it, and named plainly when it doesn't. */
function ModuleBlockPart({ block }: { block: { readonly type: string; readonly params: Readonly<Record<string, unknown>> } }) {
  const slash = block.type.indexOf("/");
  const moduleId = block.type.slice(0, slash);
  const blockId = block.type.slice(slash + 1);
  return (
    <div className="arrive">
      <ModuleBlockSlot
        moduleId={moduleId}
        blockId={blockId}
        space={null}
        params={block.params}
        live
        fallback={
          <Card padding="md">
            <h3 className="mb-2.5 text-label font-medium">From {moduleId || "a module"}</h3>
            <p className="text-label text-ink-3">This block opens in its module.</p>
          </Card>
        }
      />
    </div>
  );
}

function editWords(edit: TighteningEdit): string {
  switch (edit.edit) {
    case "lock.start":
      return `Lock in until ${hhmm(Date.parse(edit.until))}${edit.why ? `: ${edit.why}` : ""}`;
    case "lock.extend":
      return `Keep the lock until ${hhmm(Date.parse(edit.until))}`;
    case "block.add":
      return `Block ${edit.rule.value}`;
    case "allow.remove":
      return `Stop allowing ${edit.rule.value}`;
    case "schedule.add":
      return `Lock on a schedule, ${edit.schedule.from} to ${edit.schedule.to}`;
    case "gauntlet.tighten":
      return "Make the way out harder";
  }
}

function intentWords(intent: LiberDraftable): readonly string[] {
  switch (intent.do) {
    case "lock.tighten":
      return intent.edits.map(editWords);
    case "trigger.put":
      return [`When ${intent.trigger.when}, say “${intent.trigger.say}”`];
    case "trigger.remove":
      return ["Remove a reminder"];
    case "outbox.send":
      return [`Send “${intent.message.text}”`];
    case "policy.put":
      return [`Change ${valueWords(intent.key)}`];
  }
}

/** Something only you can do, drafted by Liber: it waits for your press and goes nowhere without it. */
function ConfirmPart({ part }: { readonly part: Extract<ReplyPart, { part: "confirm" }> }) {
  const store = useLiberty();
  const [state, setState] = useState<"open" | "busy" | "done" | "declined">("open");
  const confirm = async () => {
    setState("busy");
    try {
      const intent = part.intent;
      if (intent.do === "lock.tighten") {
        const bridge = store.lockdown;
        if (bridge.role === "remote") {
          const result = await bridge.tighten(clampRemoteTighten(intent.edits, nowInstant()));
          toast(result === "applied" ? "Locked in." : "Queued for your PC.");
        } else {
          await bridge.apply(intent.edits);
          toast("Locked in.");
        }
        setState("done");
        return;
      }
      const result = await store.confirm(intent);
      if ("applied" in result) {
        setState("done");
        toast("Done.");
      } else {
        setState("open");
        toast(rejectionWords(result));
      }
    } catch {
      setState("open");
      toast("That didn’t reach the server. Try again.");
    }
  };
  return (
    <BlockCard title="Liber drafted this for you">
      <ul className="flex flex-col gap-1 text-body-sm">
        {intentWords(part.intent).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {state === "done" || state === "declined" ? (
        <p className="mt-3 flex items-center gap-1.5 text-label text-ink-3">
          {state === "done" ? <CheckCircleIcon size={14} /> : null}
          {state === "done" ? "Confirmed" : "Left alone"}
        </p>
      ) : (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" size="sm" loading={state === "busy"} onClick={() => void confirm()}>
            Confirm
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setState("declined");
            }}
          >
            Not now
          </Button>
        </div>
      )}
    </BlockCard>
  );
}

/** Each kind of reply part has exactly one renderer. Quoted words are sealed until InertText puts them on screen. */
export const PART_VIEWS: PartViews = {
  text: ({ part }) => <FormattedReply text={part.text} />,
  block: ({ part }) => <BlockView block={part.block} />,
  confirm: ConfirmPart,
  quoted: ({ part }) => <InertText text={part.text} source="Quoted from an inbox card" />,
};

export function PartView({ part }: { part: ReplyPart }) {
  switch (part.part) {
    case "text":
      return <PART_VIEWS.text part={part} />;
    case "block":
      return <PART_VIEWS.block part={part} />;
    case "confirm":
      return <PART_VIEWS.confirm part={part} />;
    case "quoted":
      return <PART_VIEWS.quoted part={part} />;
  }
}

