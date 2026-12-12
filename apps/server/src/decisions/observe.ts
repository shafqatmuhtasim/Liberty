import { createHash } from 'node:crypto';
import type { WorkItem } from '@liberty/engine';
import type { Integrations, ZmLeadDetail } from '../integrations';

/** What a target is right now, as one comparable string. `undefined` means it could not be read, which is never "unchanged". */
export type Observer = (item: Pick<WorkItem, 'provider' | 'operation' | 'target' | 'payload'>, signal: AbortSignal) => Promise<string | undefined>;

const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function revisionForLead(lead: ZmLeadDetail): string {
  const drafts = lead.drafts.map(d => [d.id, d.status] as const).sort(([a], [b]) => a.localeCompare(b));
  const activities = lead.activities.map(a => [a.id, a.kind, a.occurred_at] as const).sort(([a], [b]) => a.localeCompare(b));
  return `lead:${digest({ id: lead.id, name: lead.business_name, email: lead.email, stage: lead.stage, flagged: lead.flagged, owner: lead.owner_id, followUp: lead.next_follow_up_at, drafts, activities })}`;
}

async function leadRevision(integrations: Pick<Integrations, 'read'>, leadId: string, signal: AbortSignal): Promise<string | undefined> {
  try {
    const lead = await integrations.read('get_lead', { lead_id: leadId }, signal);
    return revisionForLead(lead);
  } catch {
    return undefined;
  }
}

const PROSPECT: Readonly<Record<string, string>> = { new: 'absent', existing: 'existing', ambiguous: 'ambiguous' };

async function prospectRevision(integrations: Pick<Integrations, 'lookup'>, payload: WorkItem['payload'], signal: AbortSignal): Promise<string | undefined> {
  try {
    return PROSPECT[await integrations.lookup({ name: text(payload['business_name']), website: text(payload['website']) }, signal)];
  } catch {
    return undefined;
  }
}

/**
 * Revisions exist for the two Zitemaker writes: a draft depends on the lead it is attached to, and a new lead on
 * whether the CRM already holds that prospect. Other operations name no changeable target, so they observe nothing.
 */
export function createObserver(integrations: Pick<Integrations, 'read' | 'lookup'>): Observer {
  return async (item, signal) => {
    if (item.provider !== 'zitemaker') return undefined;
    if (item.operation === 'add_draft') return leadRevision(integrations, item.target.id, signal);
    return item.operation === 'add_lead' ? prospectRevision(integrations, item.payload, signal) : undefined;
  };
}
