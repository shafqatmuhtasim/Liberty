import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { toast } from "@liberty/ds";
import type { AnyOp, CommandId, Outcome } from "@liberty/domain";
import { rejectionWords } from "./words";

export function undoCommand(store: LibertyStore, commandId: CommandId): Promise<Outcome> {
  return store.undo(commandId).settled.then((outcome) => {
    toast(outcome.kind === "rejected" ? rejectionWords(outcome.rejection) : "Undone");
    return outcome;
  });
}

/** Says what happened to a change once the server has answered, with Undo when it landed. */
export function announce(store: LibertyStore, outcome: Outcome, done: string, commandId: CommandId): void {
  switch (outcome.kind) {
    case "committed":
      toast(done, {
        action: {
          label: "Undo",
          onAction: () => {
            void undoCommand(store, commandId);
          },
        },
      });
      return;
    case "proposed":
      toast("Liber will ask before this lands.");
      return;
    case "diary_only":
      return;
    case "rejected":
      toast(rejectionWords(outcome.rejection));
  }
}

/**
 * Commits one atomic change set through the store. The replica shows it at once; the toast follows the server's
 * answer, with Undo on a commit.
 */
export function useCommit(): (done: string, op: AnyOp, ...rest: AnyOp[]) => Promise<Outcome> {
  const store = useLiberty();
  return (done, op, ...rest) => {
    const { commandId, settled } = store.submit(op, ...rest);
    return settled.then((outcome) => {
      announce(store, outcome, done, commandId);
      return outcome;
    });
  };
}
