/** Shared shapes: results, views, and the row mappers that build them. No SQL runs here. */
import type { Sql } from '../db/pool';
import type { AutomationAction, ChangeKind, EventFilter, ItemNotify, Terms } from './terms';
import { parseAutomationAction, parseEventFilter, parseTerms } from './terms';
import type { TimeRule } from './time-rule';
import { describeRule, parseTimeRule, previousOccurrence } from './time-rule';

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string; readonly issues?: readonly string[] };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const refuse = <T = never>(why: string, issues?: readonly string[]): Result<T> => (issues ? { ok: false, why, issues } : { ok: false, why });

export type Clock = () => number;
export const iso = (ms: number): string => new Date(ms).toISOString();

export type ResponsibilityStatus = 'proposed' | 'active' | 'paused' | 'ended' | 'declined';
export type AutomationStatus = 'proposed' | 'active' | 'paused' | 'done' | 'cancelled' | 'declined';
export type AutomationKind = 'reminder' | 'schedule' | 'event';
export type Origin = Readonly<Record<string, string>>;

export interface Health {
  /** `never`: nothing read yet. `failed`: the last attempt failed. `stale`: a scheduled read is overdue. */
  readonly state: 'never' | 'fresh' | 'stale' | 'failed';
  readonly lastSuccessAt: string | null;
  readonly lastAttemptAt: string | null;
  readonly lastFailureAt: string | null;
  readonly lastFailure: string | null;
  readonly consecutiveFailures: number;
  readonly expectedBy: string | null;
}

export interface UsageView {
  readonly metric: 'checks' | 'notifications' | 'followUps' | 'prospect_runs';
  readonly used: number;
  readonly limit: number;
}

export interface AutomationView {
  readonly id: string;
  readonly kind: AutomationKind;
  readonly title: string;
  readonly why: string;
  readonly createdBy: 'owner' | 'liber' | 'responsibility';
  readonly responsibilityId: string | null;
  readonly status: AutomationStatus;
  readonly rule: TimeRule | null;
  readonly ruleText: string | null;
  readonly event: EventFilter | null;
  readonly action: AutomationAction;
  readonly nextDueAt: string | null;
  readonly lastFiredAt: string | null;
  readonly fireCount: number;
  readonly origin: Origin | null;
  readonly createdAt: string;
}

export interface ResponsibilityView {
  readonly id: string;
  readonly status: ResponsibilityStatus;
  readonly terms: Terms;
  readonly pendingTerms: Pick<Terms, 'scopes' | 'limits' | 'prospecting'> | null;
  readonly proposedBy: 'liber' | 'owner';
  readonly tainted: boolean;
  readonly origin: Origin | null;
  readonly createdAt: string;
  readonly acceptedAt: string | null;
  readonly prospectingPaused: boolean;
  readonly lastProspectJobAt: string | null;
  readonly pausedAt: string | null;
  readonly endedAt: string | null;
  readonly endReason: string | null;
  readonly health: Health;
  readonly openItems: number;
  readonly nextCheckAt: string | null;
  readonly compiledSkillId?: string | null;
  readonly eventTrigger?: string | null;
  readonly lastDigestHash?: string | null;
  readonly quietWhenUnchanged?: boolean;
  readonly rules: readonly AutomationView[];
  readonly usage: readonly UsageView[];
}

export interface SourceLink {
  readonly kind: 'lead' | 'draft' | 'thread' | 'message';
  readonly id: string;
  readonly label: string;
}

export interface FollowUpProposal {
  /** Stable for the same lead and follow-up date, so a retry can never create a second suggestion. */
  readonly operationKey: string;
  readonly responsibilityId: string;
  readonly itemId: string;
  readonly leadId: string;
  readonly leadName: string;
  readonly followUpAt: string | null;
  readonly kind: 'follow_up';
  readonly reason: string;
  readonly sources: readonly SourceLink[];
}

export interface FollowUpState {
  readonly state: 'pending' | 'forwarding' | 'forwarded' | 'failed';
  readonly attempts: number;
  readonly operationKey: string;
  readonly ref?: string;
  readonly error?: string;
  readonly at?: string;
}

export interface ReviewItemView {
  readonly id: string;
  readonly responsibilityId: string;
  readonly changeKind: ChangeKind;
  readonly subjectKey: string;
  readonly title: string;
  readonly detail: Readonly<Record<string, unknown>>;
  readonly sources: readonly SourceLink[];
  readonly notify: ItemNotify;
  readonly status: 'open' | 'resolved' | 'dismissed' | 'superseded';
  readonly resolution: string | null;
  readonly followUp: FollowUpState | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly readAt: string | null;
}

export interface BriefingView {
  readonly id: string;
  readonly responsibilityId: string;
  readonly kind: 'first' | 'scheduled' | 'manual' | 'routine';
  readonly summary: Readonly<Record<string, unknown>>;
  readonly itemIds: readonly string[];
  readonly quiet: boolean;
  readonly createdAt: string;
  readonly readAt: string | null;
}

export interface NotificationPrefs {
  readonly quietHours: { readonly from: string; readonly to: string; readonly tz: string } | null;
  /** Reminders ignore quiet hours unless the owner opts in: the owner picked that moment. */
  readonly quietAppliesToReminders: boolean;
  readonly globalNotificationsPerDay: number;
}

export interface Row {
  readonly [column: string]: unknown;
}

const str = (v: unknown): string => String(v);
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export const RESPONSIBILITY_COLUMNS =
  'id, status, terms, pending_terms, proposed_by, origin, tainted, epoch, compiled_skill_id, event_trigger, last_digest_hash, quiet_when_unchanged, accepted_at, paused_at, ended_at, end_reason, created_at';

export function automationOf(r: Row): AutomationView {
  const rule = r['rule'] === null ? null : parseTimeRule(r['rule']);
  const event = r['event'] === null ? null : parseEventFilter(r['event']);
  const action = parseAutomationAction(r['action']);
  const parsedRule = rule !== null && 'rule' in rule ? rule.rule : null;
  return {
    id: str(r['id']),
    kind: r['kind'] as AutomationKind,
    title: str(r['title']),
    why: str(r['why']),
    createdBy: r['created_by'] as AutomationView['createdBy'],
    responsibilityId: strOrNull(r['responsibility_id']),
    status: r['status'] as AutomationStatus,
    rule: parsedRule,
    ruleText: parsedRule === null ? null : describeRule(parsedRule),
    event: event !== null && 'value' in event ? event.value : null,
    action: 'value' in action ? action.value : { do: 'pipeline.check' },
    nextDueAt: strOrNull(r['next_due_at']),
    lastFiredAt: strOrNull(r['last_fired_at']),
    fireCount: Number(r['fire_count']),
    origin: (r['origin'] as Origin | null) ?? null,
    createdAt: str(r['created_at']),
  };
}

export function reviewItemOf(r: Row): ReviewItemView {
  return {
    id: str(r['id']),
    responsibilityId: str(r['responsibility_id']),
    changeKind: r['change_kind'] as ChangeKind,
    subjectKey: str(r['subject_key']),
    title: str(r['title']),
    detail: r['detail'] as Readonly<Record<string, unknown>>,
    sources: (r['sources'] as readonly SourceLink[]) ?? [],
    notify: r['notify'] as ItemNotify,
    status: r['status'] as ReviewItemView['status'],
    resolution: strOrNull(r['resolution']),
    followUp: (r['follow_up'] as FollowUpState | null) ?? null,
    createdAt: str(r['created_at']),
    resolvedAt: strOrNull(r['resolved_at']),
    readAt: strOrNull(r['read_at']),
  };
}

export function briefingOf(r: Row): BriefingView {
  return {
    id: str(r['id']),
    responsibilityId: str(r['responsibility_id']),
    kind: r['kind'] as BriefingView['kind'],
    summary: r['summary'] as Readonly<Record<string, unknown>>,
    itemIds: (r['item_ids'] as readonly string[]) ?? [],
    quiet: r['quiet'] === true,
    createdAt: str(r['created_at']),
    readAt: strOrNull(r['read_at']),
  };
}

const STALE_GRACE_MS = 10 * 60_000;

/** Never claims health it did not observe: an overdue read is stale, a failed one is failed. */
export function healthOf(state: Row | undefined, rules: readonly AutomationView[], nowMs: number): Health {
  const lastSuccessAt = strOrNull(state?.['last_success_at']);
  const failures = Number(state?.['consecutive_failures'] ?? 0);
  const expected = rules
    .filter((r) => (r.action.do === 'pipeline.check' || r.action.do === 'routine.run') && r.rule !== null && r.status === 'active')
    .map((r) => previousOccurrence(r.rule as TimeRule, nowMs))
    .filter((t): t is number => t !== null);
  const expectedMs = expected.length > 0 ? Math.max(...expected) : null;
  const overdue = expectedMs !== null && (lastSuccessAt === null || Date.parse(lastSuccessAt) + STALE_GRACE_MS < expectedMs);
  const never = lastSuccessAt === null && strOrNull(state?.['last_failure_at']) === null;
  return {
    state: failures > 0 ? 'failed' : never ? 'never' : overdue ? 'stale' : 'fresh',
    lastSuccessAt,
    lastAttemptAt: strOrNull(state?.['last_attempt_at']),
    lastFailureAt: strOrNull(state?.['last_failure_at']),
    lastFailure: strOrNull(state?.['last_failure']),
    consecutiveFailures: failures,
    expectedBy: expectedMs === null ? null : iso(expectedMs),
  };
}

export function termsOf(raw: unknown): Terms {
  const parsed = parseTerms(raw);
  if ('issues' in parsed) throw new Error(`stored terms are invalid: ${parsed.issues.join('; ')}`);
  return parsed.value;
}

export async function lockResponsibility(sql: Sql, id: string): Promise<Row | undefined> {
  return (await sql.rows<Row>(`SELECT ${RESPONSIBILITY_COLUMNS} FROM responsibilities WHERE id = $1 FOR UPDATE`, [id]))[0];
}
