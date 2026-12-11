import { isRecord } from './http';
import { IntegrationError } from './types';

/**
 * What Liberty accepts back from the dashboard. Every reader names the field it needs and rejects the whole
 * response when one is missing or the wrong type, so a half-answer can never be read as "no match".
 * Fields Liberty does not use are dropped here, notes and free-text problem descriptions included.
 */

type Obj = Readonly<Record<string, unknown>>;

export interface ZmLead {
  readonly id: string;
  readonly business_name: string;
  readonly contact_name: string | null;
  readonly email: string | null;
  readonly other_emails: readonly string[];
  readonly website: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly niche: string | null;
  readonly source: string | null;
  readonly source_urls: readonly string[];
  readonly stage: string;
  readonly flagged: boolean;
  readonly owner_id: string;
  readonly next_follow_up_at: string | null;
  readonly needs_contact: boolean;
  readonly created_at: string;
}

export interface ZmDraft {
  readonly id: string;
  readonly lead_id: string;
  readonly kind: 'initial' | 'follow_up';
  readonly subject: string;
  readonly body: string;
  readonly status: 'pending' | 'approved' | 'sent' | 'rejected';
  readonly created_at: string;
  readonly sent_at: string | null;
}

export interface ZmActivity {
  readonly id: string;
  readonly kind: string;
  readonly occurred_at: string;
}

export interface ZmQueuedDraft extends ZmDraft {
  readonly lead: ZmLead;
}

export interface ZmPage<T> {
  readonly items: readonly T[];
  readonly next_cursor: string | null;
}

export interface ZmLeadDetail extends ZmLead {
  readonly drafts: readonly ZmDraft[];
  readonly activities: readonly ZmActivity[];
}

/** `null` for an area means the agent cannot read it. That is unknown, not zero. */
export interface ZmToday {
  readonly crm: {
    readonly drafts_to_approve: number;
    readonly drafts_to_send: number;
    readonly follow_ups_due: readonly ZmLead[];
    readonly calls_today: readonly ZmLead[];
  } | null;
  readonly finance: Obj | null;
  readonly goals: Obj | null;
  readonly approvals: { readonly pending: number };
}

export interface ZmApproval {
  readonly id: string;
  readonly op: string;
  readonly status: 'pending' | 'approved' | 'rejected' | 'failed';
  readonly decided_at: string | null;
  readonly created_at: string;
  /** What the dashboard says the call returned or why it was refused or failed. Opaque, size-bounded. */
  readonly result: unknown;
}

export interface ZmQueue {
  readonly drafts: readonly ZmQueuedDraft[];
  readonly default_follow_up_at: string;
}

export type ZmOutcome =
  | { readonly status: 'ok'; readonly value: unknown }
  | { readonly status: 'pending_approval'; readonly approvalId: string }
  | { readonly status: 'error'; readonly code: string; readonly message: string; readonly existingId: string | null };

const bad = (path: string, what: string): never => {
  throw new IntegrationError('invalid_response', `The dashboard response has ${what} at "${path}".`);
};

const asObj = (value: unknown, path: string): Obj => (isRecord(value) ? value : bad(path, 'no object'));
const asArray = (value: unknown, path: string): readonly unknown[] => (Array.isArray(value) ? (value as readonly unknown[]) : bad(path, 'no list'));

function str(o: Obj, key: string, path: string): string {
  const value = o[key];
  return typeof value === 'string' && value !== '' ? value : bad(`${path}.${key}`, 'no text');
}

/** The key must be present: a missing key and an explicit null are different answers. */
function strOrNull(o: Obj, key: string, path: string): string | null {
  const value = o[key];
  if (value === null) return null;
  return typeof value === 'string' ? value : bad(`${path}.${key}`, 'neither text nor null');
}

function strList(o: Obj, key: string, path: string): readonly string[] {
  const value = o[key];
  if (!Array.isArray(value) || !value.every((each) => typeof each === 'string')) return bad(`${path}.${key}`, 'no list of text');
  return value as readonly string[];
}

function count(o: Obj, key: string, path: string): number {
  const value = o[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : bad(`${path}.${key}`, 'no count');
}

function flag(o: Obj, key: string, path: string): boolean {
  const value = o[key];
  return typeof value === 'boolean' ? value : bad(`${path}.${key}`, 'no yes/no value');
}

export function parseLead(raw: unknown, path = 'lead'): ZmLead {
  const o = asObj(raw, path);
  return {
    id: str(o, 'id', path),
    business_name: str(o, 'business_name', path),
    contact_name: strOrNull(o, 'contact_name', path),
    email: strOrNull(o, 'email', path),
    other_emails: strList(o, 'other_emails', path),
    website: strOrNull(o, 'website', path),
    city: strOrNull(o, 'city', path),
    state: strOrNull(o, 'state', path),
    niche: strOrNull(o, 'niche', path),
    source: strOrNull(o, 'source', path),
    source_urls: strList(o, 'source_urls', path),
    stage: str(o, 'stage', path),
    flagged: o['flag'] !== null && o['flag'] !== undefined,
    owner_id: str(o, 'owner_id', path),
    next_follow_up_at: strOrNull(o, 'next_follow_up_at', path),
    needs_contact: flag(o, 'needs_contact', path),
    created_at: str(o, 'created_at', path),
  };
}

const DRAFT_KINDS = ['initial', 'follow_up'] as const;
const DRAFT_STATUSES = ['pending', 'approved', 'sent', 'rejected'] as const;

function oneOf<T extends string>(o: Obj, key: string, path: string, allowed: readonly T[]): T {
  const value = str(o, key, path);
  return (allowed as readonly string[]).includes(value) ? (value as T) : bad(`${path}.${key}`, 'an unknown value');
}

export function parseDraft(raw: unknown, path = 'draft'): ZmDraft {
  const o = asObj(raw, path);
  return {
    id: str(o, 'id', path),
    lead_id: str(o, 'lead_id', path),
    kind: oneOf(o, 'kind', path, DRAFT_KINDS),
    subject: str(o, 'subject', path),
    body: str(o, 'body', path),
    status: oneOf(o, 'status', path, DRAFT_STATUSES),
    created_at: str(o, 'created_at', path),
    sent_at: strOrNull(o, 'sent_at', path),
  };
}

function parseActivity(raw: unknown, path: string): ZmActivity {
  const o = asObj(raw, path);
  return { id: str(o, 'id', path), kind: str(o, 'kind', path), occurred_at: str(o, 'occurred_at', path) };
}

export function parsePage<T>(raw: unknown, item: (each: unknown, path: string) => T): ZmPage<T> {
  const o = asObj(raw, 'page');
  const items = asArray(o['items'], 'page.items').map((each, index) => item(each, `page.items[${String(index)}]`));
  return { items, next_cursor: strOrNull(o, 'next_cursor', 'page') };
}

export function parseLeadList(raw: unknown): readonly ZmLead[] {
  return asArray(raw, 'leads').map((each, index) => parseLead(each, `leads[${String(index)}]`));
}

export function parseLeadDetail(raw: unknown): ZmLeadDetail {
  const o = asObj(raw, 'lead');
  return {
    ...parseLead(raw),
    drafts: asArray(o['drafts'], 'lead.drafts').map((each, index) => parseDraft(each, `lead.drafts[${String(index)}]`)),
    activities: asArray(o['activities'], 'lead.activities').map((each, index) => parseActivity(each, `lead.activities[${String(index)}]`)),
  };
}

export function parseQueue(raw: unknown): ZmQueue {
  const o = asObj(raw, 'queue');
  const drafts = asArray(o['drafts'], 'queue.drafts').map((each, index) => {
    const path = `queue.drafts[${String(index)}]`;
    return { ...parseDraft(each, path), lead: parseLead(asObj(each, path)['lead'], `${path}.lead`) };
  });
  return { drafts, default_follow_up_at: str(o, 'default_follow_up_at', 'queue') };
}

function parseCrmToday(raw: unknown): NonNullable<ZmToday['crm']> {
  const o = asObj(raw, 'today.crm');
  const lead = (key: string) => asArray(o[key], `today.crm.${key}`).map((each, index) => parseLead(each, `today.crm.${key}[${String(index)}]`));
  return { drafts_to_approve: count(o, 'drafts_to_approve', 'today.crm'), drafts_to_send: count(o, 'drafts_to_send', 'today.crm'), follow_ups_due: lead('follow_ups_due'), calls_today: lead('calls_today') };
}

function areaOrNull(o: Obj, key: string): Obj | null {
  if (!(key in o)) return bad(`today.${key}`, 'no entry');
  return o[key] === null ? null : asObj(o[key], `today.${key}`);
}

export function parseToday(raw: unknown): ZmToday {
  const o = asObj(raw, 'today');
  if (!('crm' in o)) return bad('today.crm', 'no entry');
  return {
    crm: o['crm'] === null ? null : parseCrmToday(o['crm']),
    finance: areaOrNull(o, 'finance'),
    goals: areaOrNull(o, 'goals'),
    approvals: { pending: count(asObj(o['approvals'], 'today.approvals'), 'pending', 'today.approvals') },
  };
}

const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'failed'] as const;
const MAX_RESULT_CHARS = 4_000;

export function parseApproval(raw: unknown): ZmApproval {
  const o = asObj(raw, 'approval');
  const result = o['result'] ?? null;
  return {
    id: str(o, 'id', 'approval'),
    op: str(o, 'op', 'approval'),
    status: oneOf(o, 'status', 'approval', APPROVAL_STATUSES),
    decided_at: strOrNull(o, 'decided_at', 'approval'),
    created_at: str(o, 'created_at', 'approval'),
    result: JSON.stringify(result).length > MAX_RESULT_CHARS ? '[result too large to show]' : result,
  };
}

function parseFailure(o: Obj): ZmOutcome {
  const error = asObj(o['error'], 'outcome.error');
  const details = isRecord(error['details']) ? error['details'] : {};
  return {
    status: 'error',
    code: str(error, 'code', 'outcome.error'),
    message: typeof error['message'] === 'string' ? error['message'] : '',
    existingId: typeof details['existing_id'] === 'string' ? details['existing_id'] : null,
  };
}

/** The dashboard wraps every answer in `{status, ...}`. Anything else is not the dashboard speaking. */
export function parseOutcome(raw: unknown): ZmOutcome {
  const o = asObj(raw, 'outcome');
  switch (o['status']) {
    case 'ok':
      return { status: 'ok', value: o['value'] };
    case 'pending_approval':
      return { status: 'pending_approval', approvalId: str(o, 'approval_id', 'outcome') };
    case 'error':
      return parseFailure(o);
    default:
      return bad('outcome.status', 'an unknown value');
  }
}
