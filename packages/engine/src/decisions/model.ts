import type { Taint } from '@liberty/domain';

export type ProviderId = 'zitemaker' | 'github' | 'gmail' | 'discord' | 'mcp';
/** `fresh` covers money, destructive deletion and permission changes: a human decides every single time. */
export type Risk = 'standard' | 'fresh';
export type OriginKind = 'owner_ui' | 'pipeline' | 'liber';

export interface Origin {
  readonly kind: OriginKind;
  /** Anything that read external content is `tainted`; it can never ride a standing grant. */
  readonly taint: Taint;
  readonly ref?: string | null;
}

export type DecisionStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'stale' | 'cancelled';
export type EffectState = 'none' | 'in_flight' | 'applied' | 'existing' | 'awaiting_review' | 'provider_pending' | 'uncertain' | 'not_applied' | 'failed';
export type RemoteStage = 'awaiting_review' | 'approved' | 'sent' | 'rejected' | 'withdrawn' | 'unknown';

export interface Evidence {
  readonly label: string;
  readonly url?: string | null;
  readonly note?: string | null;
}

export interface TargetRef {
  readonly kind: string;
  readonly id: string;
}
export type TargetWithRevision = TargetRef & { readonly revision: string | null };

export interface PreviewField {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly multiline: boolean;
  readonly editable: boolean;
}
export interface Preview {
  readonly title: string;
  readonly destination: string;
  readonly recipients: readonly string[];
  readonly fields: readonly PreviewField[];
}

export interface McpPropertyConfig {
  readonly type: 'string' | 'number' | 'boolean';
  readonly required?: boolean;
  readonly maxLength?: number;
  readonly multiline?: boolean;
}
/** One tool of a configured MCP server. A listed tool grants nothing: the owner must mark it eligible. */
export interface McpToolConfig {
  readonly tool: string;
  readonly label: string;
  readonly eligible: boolean;
  readonly risk?: 'standard' | 'money' | 'delete' | 'permission';
  readonly targetProperty: string;
  readonly recipientsProperty?: string;
  readonly properties: Readonly<Record<string, McpPropertyConfig>>;
}
/** An owner-configured account. Only what is listed here can ever be proposed, approved or dispatched. */
export interface AccountConfig {
  readonly id: string;
  readonly provider: ProviderId;
  readonly label: string;
  readonly enabled?: boolean;
  /** Enabled operation names. For `mcp`, these are tool names from `mcp`. */
  readonly operations: readonly string[];
  readonly mcp?: readonly McpToolConfig[];
}

export interface ReceiptInput {
  readonly remoteId?: string | null;
  readonly remoteUrl?: string | null;
  readonly remoteStatus?: string | null;
  readonly approvalId?: string | null;
  readonly summary?: string | null;
}
export interface Receipt extends ReceiptInput {
  readonly operationKey: string;
  readonly observedAt: string;
}

/** What a provider adapter reports back. `uncertain` is the only outcome that may have changed the world. */
export type EffectOutcome =
  | { readonly kind: 'applied'; readonly receipt: ReceiptInput }
  | { readonly kind: 'existing'; readonly receipt: ReceiptInput }
  | { readonly kind: 'pending_approval'; readonly approvalId: string; readonly receipt?: ReceiptInput }
  | { readonly kind: 'denied'; readonly message: string; readonly reason?: 'dashboard' | 'authorization' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'uncertain'; readonly message: string };

/** What a provider read says about a remote record. `absent` is authoritative only if the provider can look it up by key. */
export type ReadbackResult =
  | { readonly kind: 'present'; readonly receipt: ReceiptInput; readonly stage: RemoteStage; readonly attributed: boolean }
  | { readonly kind: 'absent' }
  | { readonly kind: 'approval'; readonly status: 'pending' | 'approved' | 'rejected' | 'failed'; readonly receipt?: ReceiptInput; readonly message?: string }
  /** `retrySafe`: sending the same operation key again cannot create a second effect. */
  | { readonly kind: 'unknown'; readonly reason: string; readonly retrySafe?: boolean };

export interface Failure {
  readonly code: 'denied' | 'invalid' | 'unavailable' | 'interrupted' | 'uncertain' | 'rejected_by_dashboard' | 'authorization';
  readonly message: string;
  readonly retryable: boolean;
}

export interface HistoryEntry {
  readonly at: string;
  readonly kind: string;
  readonly actor: string;
  readonly detail: Readonly<Record<string, unknown>>;
}

export type StateKey =
  | 'needs_decision'
  | 'queued'
  | 'sending'
  | 'done'
  | 'existing'
  | 'awaiting_review'
  | 'provider_pending'
  | 'needs_verification'
  | 'not_applied'
  | 'failed'
  | 'denied'
  | 'expired'
  | 'stale'
  | 'cancelled';

export interface StateView {
  readonly key: StateKey;
  readonly label: string;
  readonly detail: string | null;
  /** The owner has something to do. */
  readonly attention: boolean;
  readonly terminal: boolean;
}

export interface DecisionActions {
  readonly approve: boolean;
  readonly edit: boolean;
  readonly deny: boolean;
  readonly retry: boolean;
  readonly verify: boolean;
  readonly grant: boolean;
}

export interface DecisionView {
  readonly id: string;
  readonly requestId: string;
  readonly account: { readonly id: string; readonly label: string; readonly provider: ProviderId };
  readonly operation: string;
  readonly target: TargetWithRevision;
  readonly hash: string;
  readonly revision: number;
  readonly preview: Preview;
  readonly reason: string;
  readonly evidence: readonly Evidence[];
  readonly origin: Origin;
  readonly risk: Risk;
  readonly status: DecisionStatus;
  readonly effect: EffectState;
  readonly remoteStage: RemoteStage | null;
  readonly state: StateView;
  readonly actions: DecisionActions;
  readonly approval: { readonly kind: 'once' | 'grant'; readonly by: string | null; readonly grantId: string | null } | null;
  readonly receipt: Receipt | null;
  readonly failure: Failure | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly approvedAt: string | null;
  readonly decidedAt: string | null;
  readonly updatedAt: string;
  readonly history: readonly HistoryEntry[];
}

export interface GrantScope {
  readonly targets: readonly string[] | null;
  readonly recipients: readonly string[] | null;
}

export interface GrantView {
  readonly id: string;
  readonly account: { readonly id: string; readonly label: string };
  readonly operation: string;
  readonly scope: GrantScope;
  readonly maxUses: number | null;
  readonly uses: number;
  readonly note: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly active: boolean;
}

export interface ProposalInput {
  /** The proposer's idempotency key. Re-sending the same content under it returns the same decision. */
  readonly requestId: string;
  readonly account: string;
  readonly operation: string;
  readonly payload: unknown;
  /** What the proposer read the target as. Required for operations whose target can change underneath them. */
  readonly targetRevision?: string | null;
  readonly reason?: string;
  readonly evidence?: readonly Evidence[];
  readonly origin: Origin;
  readonly ttlMs?: number;
}

export type Refusal =
  | 'unknown_account'
  | 'unknown_operation'
  | 'invalid'
  | 'conflict'
  | 'missing'
  | 'not_pending'
  | 'changed'
  | 'expired'
  | 'unavailable'
  | 'retarget'
  | 'not_allowed';

export type ProposeResult =
  | { readonly kind: 'created' | 'replayed'; readonly decision: DecisionView }
  | { readonly kind: 'refused'; readonly why: Refusal; readonly issues: readonly string[] };

export type TransitionResult =
  | { readonly kind: 'done' | 'already'; readonly decision: DecisionView }
  | { readonly kind: 'refused'; readonly why: Refusal; readonly decision: DecisionView | null; readonly issues: readonly string[] };

export interface GrantRequest {
  readonly account: string;
  readonly operation: string;
  readonly targets?: readonly string[] | null;
  readonly recipients?: readonly string[] | null;
  readonly maxUses?: number | null;
  readonly expiresAt: string;
  readonly note?: string;
}
export type GrantResult =
  | { readonly kind: 'created'; readonly grant: GrantView }
  | { readonly kind: 'refused'; readonly why: Refusal; readonly issues: readonly string[] };

export interface ClaimedRun {
  readonly id: string;
  readonly attempt: number;
  readonly token: string;
  readonly hash: string;
  readonly account: string;
  readonly provider: ProviderId;
  readonly operation: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly operationKey: string;
  readonly target: TargetWithRevision;
}
export type ClaimRefusal = 'missing' | 'not_approved' | 'in_progress' | 'changed' | 'expired' | 'lapsed' | 'grant_revoked' | 'unavailable';
export type ClaimResult = { readonly kind: 'claimed'; readonly run: ClaimedRun } | { readonly kind: 'refused'; readonly why: ClaimRefusal };

/** A decision as the executor sees it: everything needed to check, dispatch or read back, nothing to approve with. */
export interface WorkItem {
  readonly id: string;
  readonly hash: string;
  readonly account: string;
  readonly provider: ProviderId;
  readonly operation: string;
  readonly target: TargetWithRevision;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly operationKey: string;
  readonly status: DecisionStatus;
  readonly effect: EffectState;
  readonly receipt: Receipt | null;
  readonly attempt: number;
}

export interface DecisionFilter {
  readonly scope?: 'attention' | 'open' | 'recent' | 'all';
  readonly limit?: number;
}
