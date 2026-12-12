/** What `/api/v1/decisions` sends. A structural copy: the browser never imports the engine. */

export type Risk = "standard" | "fresh";
export type DecisionStatus = "pending" | "approved" | "denied" | "expired" | "stale" | "cancelled";
export type StateKey =
  | "needs_decision"
  | "queued"
  | "sending"
  | "done"
  | "existing"
  | "awaiting_review"
  | "provider_pending"
  | "needs_verification"
  | "not_applied"
  | "failed"
  | "denied"
  | "expired"
  | "stale"
  | "cancelled";

export interface Evidence {
  readonly label: string;
  readonly url?: string | null;
  readonly note?: string | null;
}

export interface PreviewField {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly multiline: boolean;
  readonly editable: boolean;
}

export interface DecisionWire {
  readonly id: string;
  readonly account: { readonly id: string; readonly label: string; readonly provider: string };
  readonly operation: string;
  readonly target: { readonly kind: string; readonly id: string; readonly revision: string | null };
  readonly hash: string;
  readonly revision: number;
  readonly preview: {
    readonly title: string;
    readonly destination: string;
    readonly recipients: readonly string[];
    readonly fields: readonly PreviewField[];
  };
  readonly reason: string;
  readonly evidence: readonly Evidence[];
  readonly origin: { readonly kind: "owner_ui" | "pipeline" | "liber"; readonly taint: "clean" | "tainted"; readonly ref?: string | null };
  readonly risk: Risk;
  readonly status: DecisionStatus;
  readonly effect: string;
  readonly state: { readonly key: StateKey; readonly label: string; readonly detail: string | null; readonly attention: boolean; readonly terminal: boolean };
  readonly actions: { readonly approve: boolean; readonly edit: boolean; readonly deny: boolean; readonly retry: boolean; readonly verify: boolean; readonly grant: boolean };
  readonly approval: { readonly kind: "once" | "grant"; readonly by: string | null; readonly grantId: string | null } | null;
  readonly receipt: { readonly remoteId?: string | null; readonly remoteUrl?: string | null; readonly summary?: string | null; readonly observedAt: string } | null;
  readonly failure: { readonly code: string; readonly message: string; readonly retryable: boolean } | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly updatedAt: string;
}

export interface GrantWire {
  readonly id: string;
  readonly account: { readonly id: string; readonly label: string };
  readonly operation: string;
  readonly scope: { readonly targets: readonly string[] | null; readonly recipients: readonly string[] | null };
  readonly maxUses: number | null;
  readonly uses: number;
  readonly note: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly active: boolean;
}

export interface OfferedAccount {
  readonly id: string;
  readonly label: string;
  readonly provider: string;
  readonly operations: readonly { readonly name: string; readonly label: string; readonly risk: Risk }[];
}

export type DecisionScope = "attention" | "open" | "recent" | "all";

/** A refusal still carries the decision as it now stands, so the screen can show what happened instead of guessing. */
export type ActionResult<T> =
  | { readonly ok: true; readonly value: T; readonly note: "done" | "already" | null }
  | { readonly ok: false; readonly error: string; readonly issues: readonly string[]; readonly decision: DecisionWire | null };

export interface ProposeBody {
  readonly requestId: string;
  readonly account: string;
  readonly operation: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly reason?: string;
  readonly evidence?: readonly Evidence[];
}

export interface GrantChoice {
  readonly days: number;
  readonly maxUses: number | null;
}
