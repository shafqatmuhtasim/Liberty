/**
 * The contract between Liberty's authorization layer and the outside world.
 *
 * Nothing here decides whether an effect is allowed. The approvals worker does that and then calls
 * `dispatch` with the exact operation it authorized. This module only refuses what it was never
 * built to do (an operation outside its allowlist, an unbound account, a destination the operator
 * has not listed) and reports what really happened.
 */

export const EFFECT_PROVIDERS = ['zitemaker', 'gmail', 'discord', 'github', 'mcp'] as const;
export type EffectProvider = (typeof EFFECT_PROVIDERS)[number];

/** Connector ids whose settings this module owns. The legacy `zitemaker` event feed is not among them. */
export const INTEGRATION_CONNECTORS = ['zitemaker-crm', 'mcp'] as const;

export type FetchLike = typeof fetch;

export type IntegrationErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'forbidden'
  | 'not_allowed'
  | 'invalid_input'
  | 'invalid_response'
  | 'account_mismatch'
  | 'rate_limited'
  | 'unavailable'
  | 'timeout'
  | 'aborted'
  /** The provider answered with a 4xx refusal: the request was read and not applied. */
  | 'rejected'
  | 'provider_error';

/** A failure with a code the caller can branch on and a message that never contains a credential. */
export class IntegrationError extends Error {
  readonly code: IntegrationErrorCode;
  /** The request definitely did not take effect, so asking again is safe. */
  readonly retryable: boolean;

  constructor(code: IntegrationErrorCode, message: string, retryable = false) {
    super(message);
    this.name = 'IntegrationError';
    this.code = code;
    this.retryable = retryable;
  }
}

/** `new`: every page was read and nothing matches. `unknown`: anything less than that. */
export type LookupVerdict = 'new' | 'existing' | 'ambiguous' | 'unknown';

export interface LookupCandidate {
  readonly name: string;
  readonly website: string;
}

export interface EffectRequest {
  readonly provider: string;
  readonly operation: string;
  readonly payload: unknown;
  /** Stable per authorized decision. The same key on a retry must never produce a second effect. */
  readonly operationKey: string;
  readonly signal: AbortSignal;
  /** The account the owner's decision was bound to. When present it must still be the configured one. */
  readonly account?: string;
}

/** Proof the provider took the effect, in the provider's own terms. */
export interface Receipt {
  readonly provider: EffectProvider;
  readonly operation: string;
  /** The provider's identifier for what it created (message id, issue number, lead id). */
  readonly id: string;
  readonly account: string;
  readonly url?: string;
  /** Provider facts safe to show to the owner. Never a credential. */
  readonly detail: Readonly<Record<string, string | number | boolean | null>>;
}

export interface ExistingRecord {
  readonly id: string;
  /** One line the owner can read to recognise the record. */
  readonly summary: string;
  readonly stage?: string;
  readonly website?: string | null;
}

export type EffectResult =
  | { readonly status: 'done'; readonly receipt: Receipt }
  /** The provider already holds this record. Nothing was created. */
  | { readonly status: 'duplicate'; readonly account: string; readonly existing: ExistingRecord }
  /** The provider queued the call for its own human review. Check it with `get_approval_status`. */
  | { readonly status: 'pending_approval'; readonly account: string; readonly approvalId: string }
  /** Refused before or by the provider. Nothing happened. */
  | { readonly status: 'denied'; readonly code: IntegrationErrorCode; readonly message: string }
  /** Definitely not applied. */
  | { readonly status: 'failed'; readonly code: IntegrationErrorCode; readonly message: string; readonly retryable: boolean }
  /** The request may or may not have landed. Reconcile before any further attempt. */
  | { readonly status: 'unknown'; readonly code: IntegrationErrorCode; readonly message: string; readonly retrySafe: boolean };

export type ReconcileResult =
  | { readonly status: 'applied'; readonly receipt: Receipt }
  | { readonly status: 'duplicate'; readonly account: string; readonly existing: ExistingRecord }
  /** The provider proved the effect is absent. */
  | { readonly status: 'not_applied' }
  /** Cannot tell. `retrySafe` says whether dispatching the same operation key again is harmless. */
  | { readonly status: 'unknown'; readonly message: string; readonly retrySafe: boolean };

export interface ConnectionProbe {
  readonly ok: boolean;
  readonly message: string;
}

export interface ConnectorTestOutcome {
  readonly ok: boolean;
  readonly id: string;
  readonly mode: 'live' | 'starter';
  readonly latencyMs: number;
  readonly message: string;
}

export interface ProviderCapability {
  readonly provider: EffectProvider;
  readonly configured: boolean;
  /** Operations this module can perform for the provider, whatever the operator has switched on. */
  readonly operations: readonly string[];
}

/** What the module needs from the settings store. Narrow on purpose, so tests need no real store. */
export interface IntegrationSettings {
  getConnectorSecret(name: string): string;
}

export interface IntegrationOptions {
  readonly fetch?: FetchLike;
  /** Overrides for controlled fixtures. Production leaves these out. */
  readonly endpoints?: Partial<Record<'gmail' | 'discord' | 'github', string>>;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  readonly ensureFreshToken?: (provider: 'gmail' | 'gcal', signal: AbortSignal) => Promise<void>;
}
