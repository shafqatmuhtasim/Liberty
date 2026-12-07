import { useLiberty } from "@liberty/client";
import { Receipt } from "@liberty/ds";
import type { Outcome, Proposal, Receipt as ReceiptRecord, Rejection } from "@liberty/domain";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { undoCommand } from "./actions";
import { ProposalView } from "./proposals";
import type { OutcomeViews } from "./views";
import { changeTitle, rejectionWords } from "./words";

/** What Liber did, as one line with Undo while it can still be undone. */
function Committed({ receipt }: { readonly kind: "committed"; readonly receipt: ReceiptRecord }) {
  const store = useLiberty();
  const [undone, setUndone] = useState(receipt.undo === "undone");
  const [first, ...more] = receipt.changes;
  const line = `${changeTitle(first, store, "did")}${more.length > 0 ? ` and ${String(more.length)} more` : ""}`;
  const canUndo = receipt.undo === "available" && !undone;
  return (
    <Receipt
      state={undone ? "undone" : "done"}
      {...(canUndo
        ? {
            onAction: () => {
              void undoCommand(store, receipt.commandId).then((outcome) => {
                if (outcome.kind !== "rejected") setUndone(true);
              });
            },
            actionLabel: "Undo",
          }
        : {})}
    >
      {line}
    </Receipt>
  );
}

function Proposed({ proposal }: { readonly kind: "proposed"; readonly proposal: Proposal }) {
  return <ProposalView proposal={proposal} />;
}

function Rejected({ rejection }: { readonly kind: "rejected"; readonly rejection: Rejection }) {
  return (
    <p className="arrive flex items-center gap-2 text-caption text-ink-3">
      <WarningCircleIcon size={14} aria-hidden="true" />
      {rejectionWords(rejection)}
    </p>
  );
}

/** Every outcome a change can have. A diary-only turn leaves no trace on screen, on purpose. */
export const OUTCOME_VIEWS: OutcomeViews = {
  committed: Committed,
  proposed: Proposed,
  diary_only: "silent",
  rejected: Rejected,
};

export function OutcomeView({ outcome }: { outcome: Outcome }) {
  switch (outcome.kind) {
    case "committed":
      return <Committed {...outcome} />;
    case "proposed":
      return <Proposed {...outcome} />;
    case "diary_only":
      return null;
    case "rejected":
      return <Rejected {...outcome} />;
  }
}
