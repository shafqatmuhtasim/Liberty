import type { CommandId, Proposal, ProposalId } from "@liberty/domain";
import { useSyncExternalStore } from "react";

/** How you answered a proposal in this visit. It only keeps the folded line in view after the server moves on. */
export type Answer =
  /** Allowed, and the server has not yet said what happened. */
  | { readonly state: "saving" }
  | { readonly state: "added"; readonly commandId: CommandId | null }
  /** `final` once the server has it, so there is nothing left to take back. */
  | { readonly state: "dismissed"; readonly final?: true }
  | { readonly state: "undone" };

export interface Answered {
  readonly proposal: Proposal;
  readonly answer: Answer;
}

let answered: ReadonlyMap<ProposalId, Answered> = new Map();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => answered;

export function setAnswer(proposal: Proposal, answer: Answer | null): void {
  const next = new Map(answered);
  if (answer) next.set(proposal.id, { proposal, answer });
  else next.delete(proposal.id);
  answered = next;
  for (const listener of listeners) listener();
}

export function useAnswers(): ReadonlyMap<ProposalId, Answered> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
