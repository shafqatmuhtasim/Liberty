import type { DeviceAuth } from '../ports';
import type {
  ClaimResult, DecisionFilter, DecisionView, EffectOutcome, GrantRequest, GrantResult, GrantView, ProposalInput, ProposeResult, ProviderId, ReadbackResult, Risk,
  TransitionResult, WorkItem,
} from './model';
import type { ApproveOptions, EditOptions } from './owner';

export type { ApproveOptions, EditOptions };

export interface OfferedAccount {
  readonly id: string;
  readonly label: string;
  readonly provider: ProviderId;
  readonly operations: readonly { readonly name: string; readonly label: string; readonly risk: Risk }[];
}

/** What the signed-in owner may do. Reached only through `engine.decisions.owner(auth)`. */
export interface DecisionsOwnerPort {
  list(filter?: DecisionFilter): Promise<readonly DecisionView[]>;
  get(id: string): Promise<DecisionView | null>;
  /** The owner's own request (for example a CRM draft they wrote). It is still a pending decision until approved. */
  propose(input: Omit<ProposalInput, 'origin'>): Promise<ProposeResult>;
  approve(id: string, options: ApproveOptions): Promise<TransitionResult>;
  edit(id: string, options: EditOptions): Promise<TransitionResult>;
  deny(id: string, hash?: string): Promise<TransitionResult>;
  retry(id: string): Promise<TransitionResult>;
  grants(limit?: number): Promise<readonly GrantView[]>;
  createGrant(request: GrantRequest): Promise<GrantResult>;
  revokeGrant(id: string): Promise<GrantView | null>;
  offered(): readonly OfferedAccount[];
}

/** What Liber, the pipeline or a skill may do: ask. There is no method here that approves, edits or grants. */
export interface DecisionsAgentPort {
  propose(input: ProposalInput): Promise<ProposeResult>;
}

/** The server's delivery worker. It can claim only what an owner or a live grant approved, and it can only report back. */
export interface DecisionsExecutorPort {
  existingFollowUp(requestId: string, itemId: string, leadId: string): Promise<string | null>;
  sweep(): Promise<{ readonly expired: number; readonly interrupted: number }>;
  queued(limit: number): Promise<readonly WorkItem[]>;
  watched(quietMs: number, limit: number): Promise<readonly WorkItem[]>;
  item(id: string): Promise<WorkItem | null>;
  claim(id: string, hash: string, observedRevision: string | undefined): Promise<ClaimResult>;
  settle(id: string, token: string, outcome: EffectOutcome): Promise<DecisionView | null>;
  readback(id: string, result: ReadbackResult): Promise<DecisionView | null>;
}

export interface DecisionsService {
  owner(auth: DeviceAuth): DecisionsOwnerPort;
  agent(): DecisionsAgentPort;
  executor(): DecisionsExecutorPort;
}
