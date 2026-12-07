import { useLiberty, useProposals } from "@liberty/client";
import { ProposalCard, Receipt, toast } from "@liberty/ds";
import type { Proposal, ProposalId, ProposalReason } from "@liberty/domain";
import { BookmarkSimpleIcon, GitMergeIcon, QuestionIcon, ShieldWarningIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { undoCommand } from "./actions";
import { setAnswer, useAnswers } from "./answers";
import type { ProposalViews } from "./views";
import { changeDetail, changeTitle, rejectionWords } from "./words";

interface ReasonLook {
  readonly source: string;
  readonly icon: ReactNode;
  readonly accept: string;
  readonly added: string;
}

const LOOK: Readonly<Record<ProposalReason, ReasonLook>> = {
  tainted: { source: "From outside words, so I’m asking first", icon: <ShieldWarningIcon size={14} />, accept: "Accept", added: "Accepted" },
  hedged: { source: "You sounded unsure, so I’m checking", icon: <QuestionIcon size={14} />, accept: "Yes, do it", added: "Done" },
  remember: { source: "You implied this. Want me to remember it?", icon: <BookmarkSimpleIcon size={14} />, accept: "Remember", added: "Remembered" },
  conflict: { source: "This changed while we were talking", icon: <GitMergeIcon size={14} />, accept: "Use this", added: "Updated" },
};

/** Dismissing waits a moment before it reaches the server, so Undo on a dismissal really does bring it back. */
const DISMISS_GRACE_MS = 6000;
const dismissals = new Map<ProposalId, number>();

function LiveProposal({ proposal }: { proposal: Proposal }) {
  const store = useLiberty();
  const answer = useAnswers().get(proposal.id)?.answer ?? null;
  const look = LOOK[proposal.reason];
  const [first, ...more] = proposal.preview;
  const title = `${changeTitle(first, store, "propose")}${more.length > 0 ? ` and ${String(more.length)} more` : ""}`;
  const detail = changeDetail(first);

  const accept = () => {
    setAnswer(proposal, { state: "added", commandId: null });
    void store.decide(proposal.id, { accept: true }).settled.then((outcome) => {
      if (outcome.kind === "committed") {
        setAnswer(proposal, { state: "added", commandId: outcome.receipt.commandId });
      } else if (outcome.kind === "rejected") {
        setAnswer(proposal, null);
        toast(rejectionWords(outcome.rejection));
      }
    });
  };

  const dismiss = () => {
    setAnswer(proposal, { state: "dismissed" });
    const timer = window.setTimeout(() => {
      dismissals.delete(proposal.id);
      void store.decide(proposal.id, { accept: false });
    }, DISMISS_GRACE_MS);
    dismissals.set(proposal.id, timer);
  };

  const undo = () => {
    if (answer?.state === "dismissed") {
      const timer = dismissals.get(proposal.id);
      if (timer === undefined) {
        toast("Already dismissed. Ask Liber again if you change your mind.");
        return;
      }
      window.clearTimeout(timer);
      dismissals.delete(proposal.id);
      setAnswer(proposal, null);
      return;
    }
    if (answer?.state === "added") {
      if (answer.commandId === null) {
        toast("Still saving. Try Undo again in a moment.");
        return;
      }
      void undoCommand(store, answer.commandId).then((outcome) => {
        if (outcome.kind !== "rejected") setAnswer(proposal, { state: "undone" });
      });
    }
  };

  if (answer?.state === "undone") {
    return (
      <Receipt state="undone" undoneText="Undone. Nothing changed.">
        {title}
      </Receipt>
    );
  }
  return (
    <ProposalCard
      source={look.source}
      sourceIcon={look.icon}
      title={title}
      {...(detail ? { detail } : {})}
      state={answer?.state ?? "open"}
      acceptLabel={look.accept}
      addedText={look.added}
      onAccept={accept}
      onDismiss={dismiss}
      onUndo={undo}
    />
  );
}

/** One view per reason, so a new reason does not compile until it has words and an icon. */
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
