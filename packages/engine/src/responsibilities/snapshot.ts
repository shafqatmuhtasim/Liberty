/**
 * The pipeline as one complete read, and the difference between two reads. Pure: no clock, no
 * database, no model. Row order never matters, so a re-ordered answer has the same digest and an
 * unchanged pipeline can never produce a review item.
 */
import { hashOf } from '../decisions/canonical';
import type { SourceLink } from './model';
import type { ChangeKind } from './terms';

/** The part of the dashboard's `get_today` answer this module reads. Raw client records stay out. */
export interface PipelineRead {
  readonly activeLeadCount?: number | null;
  readonly crm: {
    readonly drafts_to_approve: number;
    readonly drafts_to_send: number;
    readonly follow_ups_due: readonly { readonly id: string; readonly business_name: string; readonly next_follow_up_at: string | null }[];
    readonly calls_today: readonly { readonly id: string; readonly business_name: string }[];
  } | null;
}

export interface Snapshot {
  readonly activeLeadCount?: number | null;
  /** Leads with a follow-up due, by lead id. */
  readonly due: Readonly<Record<string, { readonly name: string; readonly at: string | null }>>;
  /** Leads with a call today, by lead id. */
  readonly calls: Readonly<Record<string, { readonly name: string }>>;
  readonly approve: number;
  readonly send: number;
}

export interface Change {
  readonly kind: ChangeKind;
  readonly subjectKey: string;
  readonly title: string;
  readonly detail: Readonly<Record<string, unknown>>;
  readonly sources: readonly SourceLink[];
}

export interface Diff {
  readonly changes: readonly Change[];
  /** Subjects that were open in the last complete read and are gone from this one. */
  readonly gone: readonly string[];
}

export type Normalized = { readonly ok: true; readonly snapshot: Snapshot } | { readonly ok: false; readonly why: string };

const byId = <T extends { readonly id: string }, V>(rows: readonly T[], value: (row: T) => V): Record<string, V> =>
  Object.fromEntries([...rows].sort((a, b) => a.id.localeCompare(b.id)).map((row) => [row.id, value(row)]));

/** A missing area is unknown, never zero: it fails the read instead of looking like an empty pipeline. */
export function normalizeSnapshot(read: PipelineRead): Normalized {
  const crm = read.crm;
  if (crm === null) return { ok: false, why: 'The Zitemaker CRM cannot be read. Check access in Connectors.' };
  return {
    ok: true,
    snapshot: {
      activeLeadCount: read.activeLeadCount ?? null,
      due: byId(crm.follow_ups_due, (l) => ({ name: l.business_name, at: l.next_follow_up_at })),
      calls: byId(crm.calls_today, (l) => ({ name: l.business_name })),
      approve: crm.drafts_to_approve,
      send: crm.drafts_to_send,
    },
  };
}

export const digestOf = (snapshot: Snapshot): string => hashOf(snapshot).slice(0, 32);

/** Reads a stored snapshot back, or null when it is not a complete one. */
export function parseSnapshot(raw: unknown): Snapshot | null {
  const o = raw as Partial<Snapshot> | null;
  if (typeof o !== 'object' || o === null || typeof o.due !== 'object' || typeof o.calls !== 'object') return null;
  return typeof o.approve === 'number' && typeof o.send === 'number' ? (o as Snapshot) : null;
}

const leadLink = (id: string, name: string): SourceLink => ({ kind: 'lead', id, label: name });

function dueChanges(prev: Snapshot | null, next: Snapshot): Change[] {
  return Object.entries(next.due)
    .filter(([id, lead]) => {
      const before = prev?.due[id];
      return before === undefined || before.at !== lead.at;
    })
    .map(([id, lead]) => ({
      kind: 'lead_due' as const,
      subjectKey: `lead:${id}`,
      title: `Follow up with ${lead.name}`,
      detail: { leadId: id, leadName: lead.name, followUpAt: lead.at },
      sources: [leadLink(id, lead.name)],
    }));
}

function callChanges(prev: Snapshot | null, next: Snapshot): Change[] {
  return Object.entries(next.calls)
    .filter(([id]) => prev?.calls[id] === undefined)
    .map(([id, lead]) => ({
      kind: 'call_booked' as const,
      subjectKey: `call:${id}`,
      title: `Call booked with ${lead.name}`,
      detail: { leadId: id, leadName: lead.name },
      sources: [leadLink(id, lead.name)],
    }));
}

function draftChanges(prev: Snapshot | null, next: Snapshot): Change[] {
  const grew = next.approve > (prev?.approve ?? 0) || next.send > (prev?.send ?? 0);
  if (!grew) return [];
  const parts = [next.approve > 0 ? `${String(next.approve)} to approve` : '', next.send > 0 ? `${String(next.send)} to send` : ''].filter((p) => p !== '');
  return [{ kind: 'draft_waiting', subjectKey: 'drafts', title: `Drafts waiting: ${parts.join(', ')}`, detail: { approve: next.approve, send: next.send }, sources: [{ kind: 'draft', id: 'queue', label: 'Drafts waiting' }] }];
}

function goneSubjects(prev: Snapshot | null, next: Snapshot): string[] {
  if (prev === null) return [];
  const leads = Object.keys(prev.due).filter((id) => next.due[id] === undefined).map((id) => `lead:${id}`);
  const calls = Object.keys(prev.calls).filter((id) => next.calls[id] === undefined).map((id) => `call:${id}`);
  const drafts = next.approve + next.send === 0 && prev.approve + prev.send > 0 ? ['drafts'] : [];
  return [...leads, ...calls, ...drafts];
}

/** What is new in `next` since `prev`, and which earlier subjects have cleared. `prev = null` is the first read. */
export function diffSnapshots(prev: Snapshot | null, next: Snapshot): Diff {
  return { changes: [...dueChanges(prev, next), ...callChanges(prev, next), ...draftChanges(prev, next)], gone: goneSubjects(prev, next) };
}
