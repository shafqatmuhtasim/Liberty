import type { PipelineRead } from '@liberty/engine';
import type { Integrations } from '../integrations';

/**
 * One dashboard read for a standing check, through the existing integrations layer. Only the fields the
 * diff needs leave this function: no notes, contact details or other areas of `get_today`. A CRM the
 * agent cannot see stays `null`, which the engine treats as a failed read, never as an empty pipeline.
 */
export async function readPipeline(integrations: Pick<Integrations, 'read'>, signal: AbortSignal, countLeads = false): Promise<PipelineRead> {
  const today = await integrations.read('get_today', {}, signal);
  signal.throwIfAborted();
  if (today.crm === null) return { crm: null };
  const crm = today.crm;
  let activeLeadCount: number | null = null;
  if (countLeads) {
    const active = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await integrations.read('find_leads', { limit: 100, ...(cursor ? { cursor } : {}) }, signal);
      signal.throwIfAborted();
      for (const lead of result.items) if (!['won', 'lost'].includes(lead.stage)) active.add(lead.id);
      if (result.next_cursor === null) { activeLeadCount = active.size; break; }
      if (!result.items.length || cursors.has(result.next_cursor)) break;
      cursor = result.next_cursor;
      cursors.add(cursor);
    }
    if (activeLeadCount === null) throw new Error('Incomplete pipeline count');
  }
  return {
    activeLeadCount,
    crm: {
      drafts_to_approve: crm.drafts_to_approve,
      drafts_to_send: crm.drafts_to_send,
      follow_ups_due: crm.follow_ups_due.map((l) => ({ id: l.id, business_name: l.business_name, next_follow_up_at: l.next_follow_up_at })),
      calls_today: crm.calls_today.map((l) => ({ id: l.id, business_name: l.business_name })),
    },
  };
}
