import { useLiberty, useProposals } from "@liberty/client";
import { Button, CheckIcon, PermissionCard, PermissionReceipt, ShieldAlertIcon, SparkIcon, Textarea, XIcon, toast } from "@liberty/ds";
import type { PermissionField } from "@liberty/ds";
import type { Proposal, ProposalId, ProposalReason } from "@liberty/domain";
import { useId, useState } from "react";
import { undoCommand } from "./actions";
import { setAnswer, useAnswers } from "./answers";
import type { ProposalViews } from "./views";
import { changeDetail, changeTitle, rejectionWords, valueWords } from "./words";

interface ReasonLook {
  readonly consequence: string;
  readonly accept: string;
}

const LOOK: Readonly<Record<ProposalReason, ReasonLook>> = {
  tainted: { consequence: "Nothing changes until you allow it", accept: "Allow" },
  hedged: { consequence: "Liber wasn’t sure you meant it", accept: "Allow" },
  remember: { consequence: "Liber keeps this only if you allow it", accept: "Remember" },
  conflict: { consequence: "This changed while you were talking. Allowing it applies Liber’s version", accept: "Allow" },
};

/** Dismissing waits a moment before it reaches the server, so Undo on a dismissal really does bring it back. */
const DISMISS_GRACE_MS = 6000;
const dismissals = new Map<ProposalId, number>();

const LAYOUT_FIELDS: ReadonlySet<string> = new Set(["graph", "layout"]);
const SHOWN_FIELDS = 6;

const labelWords = (field: string) => {
  const words = field.replace(/_/g, " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

interface Editable {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

/** Only one new or changed thing can be reworded in place, and only its plain text. */
function editableFields(proposal: Proposal): readonly Editable[] {
  if (proposal.ops.length !== 1) return [];
  const op = proposal.ops[0];
  const values = (op.op === "create" ? op.fields : op.op === "patch" ? op.set : null) as Readonly<Record<string, unknown>> | null;
  if (values === null) return [];
  return proposal.preview[0].changes.flatMap((change) => {
    const value = values[change.field];
    return change.spec.t === "text" && typeof value === "string" ? [{ key: change.field, label: labelWords(change.field), value }] : [];
  });
}

function Editor({ id, fields, onSave }: { id: string; fields: readonly Editable[]; onSave: (changed: Readonly<Record<string, string>>) => void }) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  return (
    <form
      id={id}
      aria-label="Edit before allowing"
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(Object.fromEntries(fields.filter((f) => values[f.key] !== f.value).map((f) => [f.key, values[f.key] ?? ""])));
      }}
    >
      {fields.map((f) => (
        <Textarea
          key={f.key}
          label={f.label}
          rows={1}
          autoGrow
          value={values[f.key] ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            setValues((held) => ({ ...held, [f.key]: value }));
          }}
        />
      ))}
    </form>
  );
}

function LiveProposal({ proposal }: { proposal: Proposal }) {
  const store = useLiberty();
  const answer = useAnswers().get(proposal.id)?.answer ?? null;
  const [editing, setEditing] = useState(false);
  const formId = useId();
  const look = LOOK[proposal.reason];
  const [first, ...more] = proposal.preview;
  const andMore = more.length > 0 ? ` and ${String(more.length)} more` : "";

  const accept = (retyped?: Readonly<Record<string, unknown>>) => {
    setEditing(false);
    setAnswer(proposal, { state: "saving" });
    const failed = (words: string) => {
      setAnswer(proposal, null);
      toast(words);
    };
    store.decide(proposal.id, retyped === undefined ? { accept: true } : { accept: true, retyped }).settled.then(
      (outcome) => {
        if (outcome.kind === "rejected") failed(rejectionWords(outcome.rejection));
        else setAnswer(proposal, { state: "added", commandId: outcome.kind === "committed" ? outcome.receipt.commandId : null });
      },
      () => failed("Couldn’t reach the server. Try again."),
    );
  };

  const dismiss = () => {
    setAnswer(proposal, { state: "dismissed" });
    const timer = window.setTimeout(() => {
      dismissals.delete(proposal.id);
      setAnswer(proposal, { state: "dismissed", final: true });
      const failed = (words: string) => {
        setAnswer(proposal, null);
        toast(words);
      };
      store.decide(proposal.id, { accept: false }).settled.then(
        (outcome) => {
          if (outcome.kind === "rejected") failed(rejectionWords(outcome.rejection));
        },
        () => failed("Couldn’t reach the server. Try again."),
      );
    }, DISMISS_GRACE_MS);
    dismissals.set(proposal.id, timer);
  };

  const undoDismiss = () => {
    const timer = dismissals.get(proposal.id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    dismissals.delete(proposal.id);
    setAnswer(proposal, null);
  };

  const undoAdded = (commandId: Parameters<typeof undoCommand>[1]) => {
    void undoCommand(store, commandId).then((outcome) => {
      if (outcome.kind !== "rejected") setAnswer(proposal, { state: "undone" });
    });
  };

  const did = () => `${changeTitle(first, store, "did")}${andMore}`;
  const receipt = (icon: "did" | "no", summary: string, undo?: () => void) => (
    <PermissionReceipt
      maxWidth
      role="status"
      icon={icon === "did" ? <CheckIcon /> : <XIcon />}
      tone={icon === "did" ? "accent" : "neutral"}
      summary={summary}
      {...(undo === undefined
        ? {}
        : {
            action: (
              <Button size="xs" variant="ghost" onClick={undo}>
                Undo
              </Button>
            ),
          })}
    />
  );

  if (answer?.state === "added") {
    const { commandId } = answer;
    return receipt("did", did(), commandId === null ? undefined : () => undoAdded(commandId));
  }
  if (answer?.state === "dismissed") return receipt("no", "Skipped, nothing changed", answer.final ? undefined : undoDismiss);
  if (answer?.state === "undone") return receipt("no", `Undone: ${did()}`);
  if (answer === null && proposal.status !== "pending") {
    return proposal.status === "accepted" ? receipt("did", did()) : receipt("no", "Skipped, nothing changed");
  }

  const busy = answer?.state === "saving";
  const title = `${changeTitle(first, store, "propose")}${andMore}`;
  const editable = editableFields(proposal);
  const fields: readonly PermissionField[] =
    more.length > 0
      ? []
      : first.changes
          .filter((change) => !LAYOUT_FIELDS.has(change.field))
          .slice(0, SHOWN_FIELDS)
          .map((change) => ({
            key: change.field,
            label: labelWords(change.field),
            value: first.op === "create" ? valueWords(change.after) : `${valueWords(change.before)} to ${valueWords(change.after)}`,
          }));
  const list =
    more.length === 0 ? null : (
      <ul aria-label="What would change" className="grid gap-2 text-body-sm">
        {proposal.preview.map((change) => {
          const detail = changeDetail(change);
          return (
            <li key={change.itemId} className="min-w-0 wrap-break-word">
              {changeTitle(change, store, "propose")}
              {detail === null ? null : <span className="block text-caption text-ink-3">{detail}</span>}
            </li>
          );
        })}
      </ul>
    );

  return (
    <PermissionCard
      role="group"
      aria-label={title}
      question={editing ? `Edit before allowing: ${title}` : `${title}?`}
      consequence={look.consequence}
      fields={editing ? [] : fields}
      attribution={
        <>
          {proposal.reason === "tainted" ? <ShieldAlertIcon size={16} /> : <SparkIcon size={16} />}
          <span className="min-w-0">{proposal.reason === "tainted" ? "From content outside Liberty" : "Suggested by Liber"}</span>
        </>
      }
      {...(editing ? { details: <Editor id={formId} fields={editable} onSave={(changed) => accept(Object.keys(changed).length > 0 ? changed : undefined)} /> } : list ? { details: list } : {})}
      busy={busy}
      actions={
        editing ? (
          <>
            <Button type="submit" form={formId} variant="primary">
              {look.accept}
            </Button>
            <Button onClick={() => setEditing(false)}>Cancel</Button>
          </>
        ) : (
          <>
            <Button variant="primary" loading={busy} onClick={() => accept()}>
              {look.accept}
            </Button>
            <Button disabled={busy} onClick={dismiss}>
              Skip
            </Button>
            {editable.length > 0 ? (
              <Button disabled={busy} onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null}
          </>
        )
      }
    />
  );
}

/** One view per reason, so a new reason does not compile until it has words. */
export const PROPOSAL_VIEWS: ProposalViews = {
  tainted: LiveProposal,
  hedged: LiveProposal,
  remember: LiveProposal,
  conflict: LiveProposal,
};

export function ProposalView({ proposal }: { proposal: Proposal }) {
  const View = PROPOSAL_VIEWS[proposal.reason];
  return <View proposal={proposal} />;
}

/** Proposals still waiting, plus the ones you answered in this visit so their folded line stays in place. */
export function useProposalFeed(keep: (proposal: Proposal) => boolean = () => true): readonly Proposal[] {
  const pending = useProposals();
  const answers = useAnswers();
  const byId = new Map<ProposalId, Proposal>();
  for (const proposal of pending) byId.set(proposal.id, proposal);
  for (const { proposal } of answers.values()) if (!byId.has(proposal.id)) byId.set(proposal.id, proposal);
  return [...byId.values()].filter(keep).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
