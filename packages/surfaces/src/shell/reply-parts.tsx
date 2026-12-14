import { useLiberty } from "@liberty/client";
import { Button, Card, CheckIcon, DocIcon, PermissionCard, PermissionReceipt, ShieldIcon, XIcon, toast } from "@liberty/ds";
import type { PermissionField } from "@liberty/ds";
import type { AnyBlock, ConfirmRef, CoreBlock, LedgerId, LiberDraftable, ReplyPart, TighteningEdit } from "@liberty/domain";
import { ARTIFACT_KIND_LABEL, clampRemoteTighten, isCoreBlockName } from "@liberty/domain";
import { useState } from "react";
import type { ReactNode } from "react";
import { CoreBlockWidget } from "./chat-widgets";
import { useOptionalShell } from "./context";
import { FormattedReply } from "./formatted-reply";
import { InertText } from "./inert-text";
import { ModuleBlockSlot } from "./modules";
import { useOperatorSlots } from "./operator-slots";
import { useOptionalSplit } from "./split-context";
import { hhmm, nowInstant } from "./time";
import type { PartViews } from "./views";
import { rejectionWords, valueWords } from "./words";

function BlockCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="arrive">
      <Card padding="md">
        <h3 className="mb-2.5 text-section">{title}</h3>
        {children}
      </Card>
    </div>
  );
}

function BlockView({ block }: { block: AnyBlock }) {
  if (block.type === "unverified") {
    return (
      <BlockCard title="Unverified block">
        <p className="text-caption text-ink-3">{block.reason}. Shown as plain text.</p>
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
            <h3 className="mb-2.5 text-section">From {moduleId || "a module"}</h3>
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
      return "Tighten exit gauntlet";
  }
}

interface Ask {
  readonly question: string;
  readonly consequence: string;
  readonly fields: readonly PermissionField[];
  /** The same thing in one line, kept with the answer. */
  readonly summary: string;
}

/** What a card asks, field by field, before anything privileged happens. */
function askOf(intent: LiberDraftable): Ask {
  switch (intent.do) {
    case "lock.tighten": {
      const lines = intent.edits.map(editWords);
      return {
        question: "Tighten your lock?",
        consequence: "It takes effect as soon as you allow it",
        fields: lines.map((value, i) => ({ key: String(i), label: "Lock", value })),
        summary: lines.join(", "),
      };
    }
    case "trigger.put":
      return {
        question: "Add this reminder?",
        consequence: "Liber brings it up when the moment comes",
        fields: [
          { key: "when", label: "When", value: String(intent.trigger.when) },
          { key: "say", label: "Say", value: intent.trigger.say },
        ],
        summary: `When ${String(intent.trigger.when)}, say “${intent.trigger.say}”`,
      };
    case "trigger.remove":
      return { question: "Remove this reminder?", consequence: "Liber stops bringing it up", fields: [], summary: "Remove a reminder" };
    case "outbox.send":
      return {
        question: "Send this message?",
        consequence: "It goes out as soon as you allow it",
        fields: [{ key: "message", label: "Message", value: intent.message.text }],
        summary: `Send “${intent.message.text}”`,
      };
    case "policy.put":
      return {
        question: "Change this setting?",
        consequence: "It applies as soon as you allow it",
        fields: [
          { key: "key", label: "Setting", value: valueWords(intent.key) },
          { key: "value", label: "New value", value: valueWords(intent.value) },
        ],
        summary: `Change ${valueWords(intent.key)}`,
      };
  }
}

type ConfirmPartData = Extract<ReplyPart, { part: "confirm" }>;

/** Where a saved message holds this card, so the answer is remembered and reads the same everywhere. */
interface PartPlace {
  readonly ledgerId?: LedgerId | undefined;
  readonly partIndex?: number | undefined;
}

/** Something only you can do, drafted by Liber: it waits for your press and goes nowhere without it. */
function ConfirmPart({ part, ledgerId, partIndex }: { readonly part: ConfirmPartData } & PartPlace) {
  const store = useLiberty();
  const [local, setLocal] = useState<"open" | "busy" | "confirmed" | "skipped">("open");
  const ask = askOf(part.intent);
  const status = part.status ?? (local === "confirmed" || local === "skipped" ? local : null);
  const ref: ConfirmRef | null = ledgerId === undefined || partIndex === undefined ? null : { ledgerId, partIndex };
  const busy = local === "busy";

  const unreachable = () => {
    setLocal("open");
    toast("Couldn’t reach the server. Try again.");
  };

  const allow = async () => {
    setLocal("busy");
    try {
      const { intent } = part;
      const bridge = store.lockdown;
      if (intent.do === "lock.tighten" && ref === null) {
        if (bridge.role === "remote") {
          const result = await bridge.tighten(clampRemoteTighten(intent.edits, nowInstant()));
          toast(result === "applied" ? "Locked in." : "Queued for your PC.");
        } else {
          await bridge.apply(intent.edits);
          toast("Locked in.");
        }
        setLocal("confirmed");
        return;
      }
      const sent: LiberDraftable =
        intent.do === "lock.tighten" && bridge.role === "remote" ? { ...intent, edits: clampRemoteTighten(intent.edits, nowInstant()) } : intent;
      const result = ref === null ? await store.confirm(sent) : await store.confirm(sent, ref, ask.summary);
      if ("applied" in result) {
        // This PC enforces the lock itself, so it hears at once rather than on its next sync.
        if (intent.do === "lock.tighten" && ref !== null && bridge.role !== "remote" && result.alreadyResolved !== true) await bridge.apply(intent.edits);
        setLocal(result.status ?? "confirmed");
      } else {
        setLocal("open");
        toast(rejectionWords(result));
      }
    } catch {
      unreachable();
    }
  };

  const skip = async () => {
    if (ref === null) {
      setLocal("skipped");
      return;
    }
    setLocal("busy");
    try {
      const result = await store.skipConfirm(ref, ask.summary);
      setLocal(result.status);
    } catch {
      unreachable();
    }
  };

  if (status !== null) {
    const done = status === "confirmed";
    return (
      <PermissionReceipt
        maxWidth
        role="status"
        icon={done ? <CheckIcon /> : <XIcon />}
        tone={done ? "accent" : "neutral"}
        summary={done ? `Confirmed: ${part.summary ?? ask.summary}` : "Skipped, nothing changed"}
      />
    );
  }
  return (
    <PermissionCard
      role="group"
      aria-label={ask.question}
      question={ask.question}
      consequence={ask.consequence}
      fields={ask.fields}
      attribution={
        <>
          <ShieldIcon size={16} />
          <span className="min-w-0">Liber drafted this. Only you can allow it</span>
        </>
      }
      busy={busy}
      actions={
        <>
          <Button variant="primary" loading={busy} onClick={() => void allow()}>
            Allow
          </Button>
          <Button disabled={busy} onClick={() => void skip()}>
            Skip
          </Button>
        </>
      }
    />
  );
}

/** A request to act outside Liberty, drawn by whoever can reach the server's copy of it. */
function ExternalDecisionPart({ part }: { readonly part: Extract<ReplyPart, { part: "external_decision" }> }) {
  const { DecisionPart } = useOperatorSlots();
  return <DecisionPart id={part.id} />;
}

function SkillDraftView({ part }: { readonly part: Extract<ReplyPart, { part: "skill_draft" }> }) {
  const { SkillDraftPart } = useOperatorSlots();
  const stream = useOptionalShell()?.stream ?? { stream: "companion" as const };
  return <SkillDraftPart draft={part.draft} stream={stream} />;
}

export function ImagePartView({ part }: { readonly part: Extract<ReplyPart, { part: "image" }> }) {
  const alt = part.caption ? `${part.name}: ${part.caption}` : part.name;
  return (
    <figure className="inline-flex max-w-full flex-col gap-1">
      <img
        src={`data:${part.mime};base64,${part.data}`}
        alt={alt}
        loading="lazy"
        className="max-h-64 max-w-full rounded-control bg-sunken object-contain"
      />
      {part.caption ? <figcaption className="text-caption text-ink-3">{part.caption}</figcaption> : null}
    </figure>
  );
}

export function ArtifactPartView({ part }: { readonly part: Extract<ReplyPart, { part: "artifact" }> }) {
  const split = useOptionalSplit();
  const verb = part.action === "created" ? "Created" : "Updated";
  return (
    <div className="arrive">
      <Card padding="sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span aria-hidden="true" className="mt-0.5 shrink-0 text-ink-2">
              <DocIcon />
            </span>
            <div className="min-w-0">
              <p className="truncate text-body-sm text-ink">{part.title}</p>
              <p className="text-caption text-ink-3">
                {ARTIFACT_KIND_LABEL[part.kind]} · {verb} · rev {String(part.rev)}
              </p>
              {part.summary ? <p className="mt-1 line-clamp-2 text-caption text-ink-2">{part.summary}</p> : null}
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => split.openSplitTab({ kind: "artifact", id: part.artifactId }, part.title)}
          >
            Open
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** Each kind of reply part has exactly one renderer. Quoted words are sealed until InertText puts them on screen. */
export const PART_VIEWS: PartViews = {
  text: ({ part }) => <FormattedReply text={part.text} />,
  block: ({ part }) => <BlockView block={part.block} />,
  confirm: ConfirmPart,
  quoted: ({ part }) => <InertText text={part.text} source="Quoted from an inbox card" />,
  external_decision: ExternalDecisionPart,
  skill_draft: SkillDraftView,
  image: ImagePartView,
  artifact: ArtifactPartView,
};

/** `ledgerId` and `partIndex` place a card in its saved message, so answering it is durable. */
export function PartView({ part, ledgerId, partIndex }: { part: ReplyPart } & PartPlace) {
  switch (part.part) {
    case "text":
      return <PART_VIEWS.text part={part} />;
    case "block":
      return <PART_VIEWS.block part={part} />;
    case "confirm":
      return <ConfirmPart part={part} ledgerId={ledgerId} partIndex={partIndex} />;
    case "quoted":
      return <PART_VIEWS.quoted part={part} />;
    case "external_decision":
      return <PART_VIEWS.external_decision part={part} />;
    case "skill_draft":
      return <PART_VIEWS.skill_draft part={part} />;
    case "image":
      return <PART_VIEWS.image part={part} />;
    case "artifact":
      return <PART_VIEWS.artifact part={part} />;
  }
}

