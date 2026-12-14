/**
 * What a responsibility is: an objective, the sources and actions it may use, its limits, how it
 * may notify, and the rules it owns. Everything here is plain data validated at the boundary, so a
 * proposal from the model and an edit from the owner pass the same gate.
 */
import type { QuietHours, TimeRule } from './time-rule';
import { isTimeZone, parseQuietHours, parseTimeRule } from './time-rule';

import { isProspectingTerms, type ProspectingTerms } from '@liberty/domain';
export type SourceScope =
  | 'zitemaker.pipeline'
  | 'workspace.brief'
  | 'calendar.upcoming'
  | 'compiled.skill'
  | 'inbox.cards';
export type ActionScope =
  | 'queue_research'
  | 'review_item'
  | 'propose_follow_up'
  | 'briefing'
  | 'routine_run'
  | 'artifact_write';
export type ChangeKind = 'lead_due' | 'draft_waiting' | 'call_booked' | 'source_stale';
export type NotifyPreset = 'quiet' | 'balanced' | 'proactive';
export type ItemNotify = 'decision' | 'briefing';

export const ROUTINE_KINDS = ['morning_brief', 'pre_meeting_brief', 'weekly_review', 'compiled_watcher'] as const;
export type RoutineKind = (typeof ROUTINE_KINDS)[number];

export const SOURCE_SCOPES: readonly SourceScope[] = [
  'zitemaker.pipeline',
  'workspace.brief',
  'calendar.upcoming',
  'compiled.skill',
  'inbox.cards',
];
export const ACTION_SCOPES: readonly ActionScope[] = [
  'queue_research',
  'review_item',
  'propose_follow_up',
  'briefing',
  'routine_run',
  'artifact_write',
];
export const CHANGE_KINDS: readonly ChangeKind[] = ['lead_due', 'draft_waiting', 'call_booked', 'source_stale'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_NAME_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;

export type AutomationAction =
  | { readonly do: 'notify'; readonly preview: boolean }
  | { readonly do: 'pipeline.check' }
  | { readonly do: 'pipeline.briefing' }
  | {
      readonly do: 'routine.run';
      readonly routineKind: RoutineKind;
      readonly skillId?: string | null;
      readonly spaceId?: string | null;
      readonly quietWhenUnchanged?: boolean;
    }
  | { readonly do: 'review_item'; readonly notify: ItemNotify; readonly proposeFollowUp: boolean };

export type EventFilter =
  | {
      readonly on: 'pipeline.change';
      readonly kinds: readonly ChangeKind[];
    }
  | {
      readonly on: 'routine.event';
      readonly eventName: string;
    };

export interface OwnedRuleSpec {
  readonly kind: 'schedule' | 'event';
  readonly title: string;
  readonly why: string;
  readonly rule: TimeRule | null;
  readonly event: EventFilter | null;
  readonly action: AutomationAction;
}

export interface Scopes {
  readonly sources: readonly SourceScope[];
  readonly actions: readonly ActionScope[];
}
export interface Limits {
  readonly prospectRunsPerWeek?: number;
  /** Dashboard or routine checks a day. A check that would pass this waits for tomorrow. */
  readonly checksPerDay: number;
  readonly notificationsPerDay: number;
  /** Follow-up suggestions forwarded for a decision each day. */
  readonly followUpsPerDay: number;
}
export interface NotifyChoices {
  readonly preset: NotifyPreset;
  /** Overrides the owner's quiet hours for this responsibility when set. */
  readonly quietHours: QuietHours | null;
}

export interface Terms {
  readonly prospecting?: ProspectingTerms;
  readonly objective: string;
  readonly measures: readonly string[];
  /** When Liber should stop and ask instead of acting. */
  readonly helpWhen: readonly string[];
  readonly scopes: Scopes;
  readonly limits: Limits;
  readonly notify: NotifyChoices;
  readonly tz: string;
  readonly rules: readonly OwnedRuleSpec[];
}

type Obj = Readonly<Record<string, unknown>>;
type Parsed<T> = { readonly value: T } | { readonly issues: readonly string[] };
const asObj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const MAX_RULES = 12;

function parseStrings(raw: unknown, what: string, max: number, issues: string[]): readonly string[] {
  if (!Array.isArray(raw) || raw.length > 12 || !raw.every((s) => isStr(s, max))) {
    issues.push(`${what} must be up to 12 short strings`);
    return [];
  }
  return (raw as string[]).map((s) => s.trim());
}

function parseEnumList<T extends string>(raw: unknown, allowed: readonly T[], what: string, issues: string[]): readonly T[] {
  if (!Array.isArray(raw) || !raw.every((v): v is T => allowed.includes(v as T))) {
    issues.push(`${what} must only use ${allowed.join(', ')}`);
    return [];
  }
  return [...new Set(raw as T[])];
}

function parseLimits(raw: unknown, issues: string[]): Limits {
  const o = asObj(raw);
  const int = (key: string): number => {
    const v = o?.[key];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1000) {
      issues.push(`limits.${key} must be a whole number from 0 to 1000`);
      return 0;
    }
    return v;
  };
  const weekly = o?.prospectRunsPerWeek === undefined ? undefined : int('prospectRunsPerWeek');
  if (weekly !== undefined && (weekly < 1 || weekly > 7)) issues.push('prospectRunsPerWeek must be 1–7');
  return { ...(weekly === undefined ? {} : { prospectRunsPerWeek: weekly }), checksPerDay: int('checksPerDay'), notificationsPerDay: int('notificationsPerDay'), followUpsPerDay: int('followUpsPerDay') };
}

function parseNotify(raw: unknown, issues: string[]): NotifyChoices {
  const o = asObj(raw);
  const preset = o?.['preset'];
  if (preset !== 'quiet' && preset !== 'balanced' && preset !== 'proactive') issues.push('notify.preset must be quiet, balanced or proactive');
  const quiet = parseQuietHours(o?.['quietHours'] ?? null);
  if ('issues' in quiet) issues.push(...quiet.issues);
  return { preset: preset === 'quiet' || preset === 'proactive' ? preset : 'balanced', quietHours: 'quiet' in quiet ? quiet.quiet : null };
}

function optionalUuid(raw: unknown, field: string, issues: string[]): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    issues.push(`${field} must be a valid id or null`);
    return null;
  }
  return raw;
}

function parseAction(raw: unknown, issues: string[]): AutomationAction {
  const o = asObj(raw);
  switch (o?.['do']) {
    case 'notify':
      return { do: 'notify', preview: o['preview'] === true };
    case 'pipeline.check':
      return { do: 'pipeline.check' };
    case 'pipeline.briefing':
      return { do: 'pipeline.briefing' };
    case 'routine.run': {
      const kind = o['routineKind'];
      if (typeof kind !== 'string' || !(ROUTINE_KINDS as readonly string[]).includes(kind)) {
        issues.push(`action.routineKind must be one of ${ROUTINE_KINDS.join(', ')}`);
      }
      const skillId = optionalUuid(o['skillId'], 'action.skillId', issues);
      const spaceId = optionalUuid(o['spaceId'], 'action.spaceId', issues);
      if (o['quietWhenUnchanged'] !== undefined && typeof o['quietWhenUnchanged'] !== 'boolean') {
        issues.push('action.quietWhenUnchanged must be true or false');
      }
      return {
        do: 'routine.run',
        routineKind: (ROUTINE_KINDS as readonly string[]).includes(String(kind)) ? (kind as RoutineKind) : 'morning_brief',
        ...(skillId !== undefined ? { skillId } : {}),
        ...(spaceId !== undefined ? { spaceId } : {}),
        ...(typeof o['quietWhenUnchanged'] === 'boolean' ? { quietWhenUnchanged: o['quietWhenUnchanged'] } : {}),
      };
    }
    case 'review_item':
      if (o['notify'] !== 'decision' && o['notify'] !== 'briefing') issues.push('action.notify must be decision or briefing');
      return { do: 'review_item', notify: o['notify'] === 'decision' ? 'decision' : 'briefing', proposeFollowUp: o['proposeFollowUp'] === true };
    default:
      issues.push('action.do is not a known action');
      return { do: 'pipeline.check' };
  }
}

export function parseAutomationAction(raw: unknown): Parsed<AutomationAction> {
  const issues: string[] = [];
  const value = parseAction(raw, issues);
  return issues.length === 0 ? { value } : { issues };
}

export function parseEventFilter(raw: unknown): Parsed<EventFilter> {
  const o = asObj(raw);
  const issues: string[] = [];
  const on = o?.['on'];
  if (on === 'routine.event') {
    const eventName = o?.['eventName'];
    if (typeof eventName !== 'string' || !EVENT_NAME_RE.test(eventName)) {
      issues.push('event.eventName must match /^[a-z0-9][a-z0-9._-]{1,63}$/');
      return { issues };
    }
    return { value: { on: 'routine.event', eventName } };
  }
  if (on !== 'pipeline.change') issues.push('event.on must be pipeline.change or routine.event');
  const kinds = parseEnumList(o?.['kinds'], CHANGE_KINDS, 'event.kinds', issues);
  if (kinds.length === 0) issues.push('event.kinds needs at least one kind');
  return issues.length === 0 ? { value: { on: 'pipeline.change', kinds } } : { issues };
}

function parseOwnedRule(raw: unknown, index: number, issues: string[]): OwnedRuleSpec | null {
  const o = asObj(raw);
  const own: string[] = [];
  if (o === null || (o['kind'] !== 'schedule' && o['kind'] !== 'event')) own.push('kind must be schedule or event');
  if (!isStr(o?.['title'], 120)) own.push('title is required');
  const action = parseAction(o?.['action'], own);
  const rule = o?.['kind'] === 'schedule' ? parseTimeRule(o['rule']) : null;
  if (rule !== null && 'issues' in rule) own.push(...rule.issues);
  const event = o?.['kind'] === 'event' ? parseEventFilter(o['event']) : null;
  if (event !== null && 'issues' in event) own.push(...event.issues);
  issues.push(...own.map((m) => `rules[${String(index)}]: ${m}`));
  if (own.length > 0 || o === null) return null;
  return {
    kind: o['kind'] as 'schedule' | 'event',
    title: (o['title'] as string).trim(),
    why: typeof o['why'] === 'string' ? o['why'].slice(0, 300) : '',
    rule: rule !== null && 'rule' in rule ? rule.rule : null,
    event: event !== null && 'value' in event ? event.value : null,
    action,
  };
}

function parseRules(raw: unknown, issues: string[]): readonly OwnedRuleSpec[] {
  if (!Array.isArray(raw) || raw.length > MAX_RULES) {
    issues.push(`rules must be a list of up to ${String(MAX_RULES)}`);
    return [];
  }
  return raw.map((r, i) => parseOwnedRule(r, i, issues)).filter((r): r is OwnedRuleSpec => r !== null);
}

/** Decodes and bounds untrusted terms. Model text is data: it is length-limited, never interpreted. */
export function parseTerms(raw: unknown): Parsed<Terms> {
  const o = asObj(raw);
  const issues: string[] = [];
  if (o === null) return { issues: ['terms must be an object'] };
  if (!isStr(o['objective'], 400)) issues.push('objective is required (up to 400 characters)');
  const scopes = asObj(o['scopes']);
  const tz = o['tz'];
  if (!isTimeZone(tz)) issues.push('tz must be an IANA time zone');
  if (o.prospecting !== undefined && !isProspectingTerms(o.prospecting)) issues.push('Invalid prospecting bounds');
  const terms: Terms = {
    ...(isProspectingTerms(o.prospecting) ? { prospecting: o.prospecting } : {}),
    objective: typeof o['objective'] === 'string' ? o['objective'].trim() : '',
    measures: parseStrings(o['measures'], 'measures', 120, issues),
    helpWhen: parseStrings(o['helpWhen'], 'helpWhen', 160, issues),
    scopes: {
      sources: parseEnumList(scopes?.['sources'], SOURCE_SCOPES, 'scopes.sources', issues),
      actions: parseEnumList(scopes?.['actions'], ACTION_SCOPES, 'scopes.actions', issues),
    },
    limits: parseLimits(o['limits'], issues),
    notify: parseNotify(o['notify'], issues),
    tz: isTimeZone(tz) ? tz : 'UTC',
    rules: parseRules(o['rules'], issues),
  };
  return issues.length === 0 ? { value: terms } : { issues };
}

const canonical = (v: unknown): string => JSON.stringify(v, (_k, val: unknown) => (val !== null && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));

/** Scope, permission and budget changes are the ones that need the owner's fresh consent. */
export function consentChanged(before: Terms, after: Terms): boolean {
  return canonical([before.scopes, before.limits, before.prospecting]) !== canonical([after.scopes, after.limits, after.prospecting]);
}

/** "Keep my pipeline healthy": the agreement Liber proposes for the Zitemaker dashboard. */
export function pipelineTerms(tz: string, quietHours: QuietHours | null = null): Terms {
  const weekdays = [1, 2, 3, 4, 5];
  return {
    objective: 'Keep the Zitemaker pipeline healthy. Don’t let promising leads go cold. Prepare follow-ups and tell me where I need to step in.',
    measures: ['Follow-ups due', 'Drafts waiting for approval or sending', 'Calls booked'],
    helpWhen: ['A follow-up is due and no draft exists', 'Zitemaker cannot be read', 'The daily limits are used up'],
    scopes: { sources: ['zitemaker.pipeline'], actions: ['review_item', 'propose_follow_up', 'briefing'] },
    limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 10 },
    notify: { preset: 'balanced', quietHours },
    tz,
    rules: [
      { kind: 'schedule', title: 'Read the pipeline', why: 'Compare due follow-ups, waiting drafts and booked calls with the last complete read.', rule: { kind: 'weekly', days: weekdays, times: ['09:00', '13:00', '17:00'], tz }, event: null, action: { do: 'pipeline.check' } },
      { kind: 'schedule', title: 'Morning briefing', why: 'One summary of what changed. Silent when nothing did.', rule: { kind: 'weekly', days: weekdays, times: ['09:15'], tz }, event: null, action: { do: 'pipeline.briefing' } },
      { kind: 'event', title: 'A follow-up becomes due', why: 'Review the lead and suggest one follow-up when no draft is waiting.', rule: null, event: { on: 'pipeline.change', kinds: ['lead_due'] }, action: { do: 'review_item', notify: 'decision', proposeFollowUp: true } },
      { kind: 'event', title: 'A draft or call changes', why: 'Keep drafts waiting and booked calls in the next briefing.', rule: null, event: { on: 'pipeline.change', kinds: ['draft_waiting', 'call_booked', 'source_stale'] }, action: { do: 'review_item', notify: 'briefing', proposeFollowUp: false } },
    ],
  };
}

/** Daily Morning Command Brief preset: deterministic digest across tasks, calendar, and urgent inbox cards. */
export function morningBriefTerms(tz: string, quietHours: QuietHours | null = null, spaceId: string | null = null): Terms {
  return {
    objective: 'Prepare a verified morning command brief from workspace priorities, calendar events, and urgent cards. Stay silent when nothing changed.',
    measures: ['Open priorities', 'Upcoming schedule', 'Urgent inbox items'],
    helpWhen: ['Morning brief fails to verify'],
    scopes: { sources: ['workspace.brief', 'calendar.upcoming', 'inbox.cards'], actions: ['routine_run', 'briefing', 'artifact_write'] },
    limits: { checksPerDay: 12, notificationsPerDay: 4, followUpsPerDay: 0 },
    notify: { preset: 'balanced', quietHours },
    tz,
    rules: [
      {
        kind: 'schedule',
        title: 'Morning Command Brief',
        why: 'Pre-compute today’s priorities and schedule changes before the day starts.',
        rule: { kind: 'daily', times: ['07:30'], tz },
        event: null,
        action: { do: 'routine.run', routineKind: 'morning_brief', ...(spaceId ? { spaceId } : {}), quietWhenUnchanged: true },
      },
    ],
  };
}

/** Event-triggered Pre-Meeting Auto-Brief preset: fires ahead of external calendar events. */
export function preMeetingBriefTerms(tz: string, quietHours: QuietHours | null = null, spaceId: string | null = null): Terms {
  return {
    objective: 'Automatically assemble a verified meeting prep artifact 30 minutes before external meetings. Stay silent if context has not changed.',
    measures: ['Calendar event context', 'Related email threads', 'Workspace decisions'],
    helpWhen: ['Calendar or email connector requires re-authentication'],
    scopes: { sources: ['calendar.upcoming', 'workspace.brief', 'inbox.cards'], actions: ['routine_run', 'briefing', 'artifact_write'] },
    limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 0 },
    notify: { preset: 'balanced', quietHours },
    tz,
    rules: [
      {
        kind: 'event',
        title: 'Pre-Meeting Auto-Brief',
        why: 'Assemble attendee context, open threads, and prior decisions ahead of upcoming meetings.',
        rule: null,
        event: { on: 'routine.event', eventName: 'calendar.upcoming_30m' },
        action: { do: 'routine.run', routineKind: 'pre_meeting_brief', ...(spaceId ? { spaceId } : {}), quietWhenUnchanged: true },
      },
    ],
  };
}

/** Sunday Weekly Co-Founder Review preset: compares shipped work, carried tasks, and decisions. */
export function weeklyReviewTerms(tz: string, quietHours: QuietHours | null = null, spaceId: string | null = null): Terms {
  return {
    objective: 'Prepare a calm weekly co-founder review of shipped work, carried items, and key decisions.',
    measures: ['Completed tasks', 'Carried tasks', 'Recorded decisions'],
    helpWhen: ['Weekly artifact fails verification'],
    scopes: { sources: ['workspace.brief'], actions: ['routine_run', 'briefing', 'artifact_write'] },
    limits: { checksPerDay: 6, notificationsPerDay: 2, followUpsPerDay: 0 },
    notify: { preset: 'quiet', quietHours },
    tz,
    rules: [
      {
        kind: 'schedule',
        title: 'Sunday Co-Founder Review',
        why: 'Summarize the week deterministically before Monday planning.',
        rule: { kind: 'weekly', days: [0], times: ['18:00'], tz },
        event: null,
        action: { do: 'routine.run', routineKind: 'weekly_review', ...(spaceId ? { spaceId } : {}), quietWhenUnchanged: true },
      },
    ],
  };
}

/** Compiled SHA-256 Watcher preset: runs an owner-approved skill at $0 LLM cost and notifies only on output change. */
export function compiledWatcherTerms(opts: {
  readonly objective: string;
  readonly skillId: string;
  readonly tz: string;
  readonly times?: readonly string[];
  readonly days?: readonly number[];
  readonly eventName?: string;
  readonly quietHours?: QuietHours | null;
  readonly spaceId?: string | null;
}): Terms {
  const times = opts.times && opts.times.length > 0 ? [...opts.times] : ['09:00'];
  const days = opts.days && opts.days.length > 0 ? [...opts.days] : [0, 1, 2, 3, 4, 5, 6];
  const rule: OwnedRuleSpec = opts.eventName
    ? {
        kind: 'event',
        title: 'Compiled watcher (event)',
        why: 'Run the owner-approved compiled skill when the matching event fires; stay silent if output digest matches.',
        rule: null,
        event: { on: 'routine.event', eventName: opts.eventName },
        action: {
          do: 'routine.run',
          routineKind: 'compiled_watcher',
          skillId: opts.skillId,
          ...(opts.spaceId ? { spaceId: opts.spaceId } : {}),
          quietWhenUnchanged: true,
        },
      }
    : {
        kind: 'schedule',
        title: 'Compiled watcher (schedule)',
        why: 'Run the owner-approved compiled skill on schedule at $0 model cost; stay silent if output digest matches.',
        rule: { kind: 'weekly', days, times, tz: opts.tz },
        event: null,
        action: {
          do: 'routine.run',
          routineKind: 'compiled_watcher',
          skillId: opts.skillId,
          ...(opts.spaceId ? { spaceId: opts.spaceId } : {}),
          quietWhenUnchanged: true,
        },
      };

  return {
    objective: opts.objective,
    measures: ['Compiled skill output digest'],
    helpWhen: ['Compiled skill is unapproved or tampered', 'Compiled skill execution fails'],
    scopes: { sources: ['compiled.skill', 'workspace.brief'], actions: ['routine_run', 'briefing', 'artifact_write'] },
    limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 0 },
    notify: { preset: 'balanced', quietHours: opts.quietHours ?? null },
    tz: opts.tz,
    rules: [rule],
  };
}
