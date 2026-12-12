import type { LedgerId, SkillDraftPayload, StreamRef } from "@liberty/domain";
import { createContext, useContext } from "react";
import type { ComponentType, ReactNode } from "react";
import type { OperatorPage } from "./operator-pages";
import type { OperatorSplitTarget } from "./split-model";

/** The live count beside a page's name in the sidebar, such as the jobs running on Activity. */
export type OperatorCounts = Readonly<Partial<Record<OperatorPage, number>>>;

export interface DelegationRequest {
  readonly openDraft: (page: "responsibilities" | "automations", prompt: string) => void;
  readonly text: string;
  readonly stream: StreamRef;
  /** The id of this send. A retry carries the same one, so a delegation that already went through is not made twice. */
  readonly clientMessageId: string;
  /** Called with the started job id when a background job is accepted for session-only Split View auto-open. */
  readonly onJobStarted?: (jobId: string) => void;
}

/**
 * What the operator surface plugs into the shell. The shell never imports it: `app.tsx` hands these in, so the
 * conversation can show the operator feed, the room can show a page, and an ordinary message can be offered for
 * delegation, while the operator code lives in `liber/` and can change without touching the shell.
 */
export interface OperatorSlots {
  readonly Panel: ComponentType<{ page: OperatorPage; stream: StreamRef }>;
  /** A hook: how much is waiting on each page, for the end of its sidebar row. A page with nothing to show has no entry. */
  readonly useCounts: () => OperatorCounts;
  /** `receiptMessageIds` are the messages on screen that carry a `JobReceipt`, so their jobs are not announced twice. */
  readonly Feed: ComponentType<{ readonly stream: StreamRef; readonly receiptMessageIds?: ReadonlySet<LedgerId> }>;
  /** True when the operator took the message, so it is not also sent to chat. Never called for plans or temporary chats. */
  submitDelegation(request: DelegationRequest): Promise<boolean>;
  readonly SplitContent: ComponentType<{ readonly target: OperatorSplitTarget; readonly stream: StreamRef }>;
  readonly DecisionFeed: ComponentType<{ readonly stream: StreamRef; readonly renderedIds: ReadonlySet<string> }>;
  readonly DecisionPart: ComponentType<{ readonly id: string }>;
  readonly SkillDraftPart: ComponentType<{ readonly draft: SkillDraftPayload; readonly stream: StreamRef }>;
  readonly JobReceipt: ComponentType<{ readonly messageId: LedgerId; readonly stream: StreamRef }>;
  readonly registerAutoOpenJob: (jobId: string, streamKey: string, clientMessageId?: string) => void;
  readonly Runtime: ComponentType<{ readonly children: ReactNode }>;
}

const NO_COUNTS: OperatorCounts = {};

const NONE: OperatorSlots = {
  Panel: () => null,
  useCounts: () => NO_COUNTS,
  Feed: () => null,
  submitDelegation: () => Promise.resolve(false),
  SplitContent: () => null,
  DecisionFeed: () => null,
  DecisionPart: () => null,
  SkillDraftPart: () => null,
  JobReceipt: () => null,
  registerAutoOpenJob: () => undefined,
  Runtime: ({ children }) => <>{children}</>,
};

const Slots = createContext<OperatorSlots>(NONE);

export const OperatorSlotsProvider = Slots.Provider;
export const useOperatorSlots = (): OperatorSlots => useContext(Slots);
