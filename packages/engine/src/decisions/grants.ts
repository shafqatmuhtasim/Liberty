/**
 * Standing permission, as pure rules. A grant is narrow by construction: one account, one operation, an expiry,
 * and an explicit pin on what it covers. Fresh-only operations (money, destructive deletion, permission changes)
 * can never be granted, and a decision that read external content can never ride one.
 */
import type { OperationSpec } from './operations';
import type { GrantRequest, GrantScope, Origin, Risk } from './model';

export const MAX_GRANT_DAYS = 90;
export const MAX_GRANT_ENTRIES = 25;
/** A grant with no explicit target list may cover at most this many uses. */
export const MAX_OPEN_USES = 25;
const DAY_MS = 86_400_000;

const WILDCARD = /[*?%]/;

const clean = (values: readonly string[] | null | undefined): readonly string[] | null => {
  if (values === null || values === undefined) return null;
  return [...new Set(values.map((v) => v.trim().toLowerCase()).filter((v) => v !== ''))].sort();
};

export function normalizeScope(request: Pick<GrantRequest, 'targets' | 'recipients'>): GrantScope {
  return { targets: clean(request.targets), recipients: clean(request.recipients) };
}

function expiryIssues(expiresAt: string, now: Date): readonly string[] {
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return ['expiresAt must be a date and time'];
  if (at <= now.getTime()) return ['expiresAt is already in the past'];
  return at - now.getTime() > MAX_GRANT_DAYS * DAY_MS ? [`a grant can last at most ${String(MAX_GRANT_DAYS)} days`] : [];
}

function shapeIssues(targets: readonly string[], recipients: readonly string[]): readonly string[] {
  const issues: string[] = [];
  if (targets.length > MAX_GRANT_ENTRIES || recipients.length > MAX_GRANT_ENTRIES) issues.push(`a grant may name at most ${String(MAX_GRANT_ENTRIES)} entries`);
  if ([...targets, ...recipients].some((v) => WILDCARD.test(v))) issues.push('wildcards are not allowed in a grant');
  return issues;
}

function pinIssues(spec: OperationSpec, scope: GrantScope, maxUses: number | null): readonly string[] {
  const targets = scope.targets ?? [];
  const recipients = scope.recipients ?? [];
  const issues = [...shapeIssues(targets, recipients)];
  if (spec.grantPins === 'recipients' && recipients.length === 0) issues.push('this operation sends outward, so the grant must name its exact recipients');
  if (spec.grantPins === 'targets' && targets.length === 0 && (maxUses === null || maxUses > MAX_OPEN_USES)) {
    issues.push(`name the targets it covers, or limit it to ${String(MAX_OPEN_USES)} uses`);
  }
  return issues;
}

/** Issues that make a grant request illegitimate. Empty means the owner may create it. */
export function grantIssues(spec: OperationSpec, request: GrantRequest, now: Date): readonly string[] {
  if (spec.risk !== 'standard') return ['money, destructive deletion and permission changes need a fresh human decision every time'];
  const maxUses = request.maxUses ?? null;
  const issues = [...expiryIssues(request.expiresAt, now), ...pinIssues(spec, normalizeScope(request), maxUses)];
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000)) issues.push('maxUses must be a whole number from 1 to 1000');
  return issues;
}

export interface GrantRecord {
  readonly id: string;
  readonly account: string;
  readonly operation: string;
  readonly scope: GrantScope;
  readonly maxUses: number | null;
  readonly uses: number;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export interface GrantSubject {
  readonly account: string;
  readonly operation: string;
  readonly risk: Risk;
  readonly origin: Origin;
  readonly targetId: string;
  readonly recipients: readonly string[];
  /** Already consumed by this very decision (a retry reuses its own use). */
  readonly alreadyUsed?: boolean;
}

const within = (allowed: readonly string[] | null, values: readonly string[]): boolean => allowed === null || values.every((v) => allowed.includes(v));

function active(grant: GrantRecord, now: Date, alreadyUsed: boolean): boolean {
  if (grant.revokedAt !== null || Date.parse(grant.expiresAt) <= now.getTime()) return false;
  return alreadyUsed || grant.maxUses === null || grant.uses < grant.maxUses;
}

/** Whether one grant covers one decision right now. Every dimension must hold. */
export function grantCovers(grant: GrantRecord, subject: GrantSubject, now: Date): boolean {
  if (subject.risk !== 'standard' || subject.origin.taint !== 'clean') return false;
  if (grant.account !== subject.account || grant.operation !== subject.operation) return false;
  if (!active(grant, now, subject.alreadyUsed === true)) return false;
  return within(grant.scope.targets, [subject.targetId.toLowerCase()]) && within(grant.scope.recipients, subject.recipients.map((r) => r.toLowerCase()));
}

export const firstCovering = (grants: readonly GrantRecord[], subject: GrantSubject, now: Date): GrantRecord | null => grants.find((g) => grantCovers(g, subject, now)) ?? null;
