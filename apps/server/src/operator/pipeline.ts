type ReadToday = (name: 'get_today', args: Record<string, never>, signal: AbortSignal) => Promise<unknown>;

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Incomplete Zitemaker draft counts.');
  return value;
}

function list(value: unknown): number {
  if (!Array.isArray(value)) throw new Error('Incomplete Zitemaker follow-up or call list.');
  return value.length;
}

/** Keep raw client details and other areas of get_today out of the model's input. */
export async function pipelineSnapshot(read: ReadToday, signal: AbortSignal, now = () => new Date()) {
  const dashboard = await read('get_today', {}, signal);
  signal.throwIfAborted();
  const crm = (dashboard as { crm?: Record<string, unknown> } | null)?.crm;
  if (!crm) throw new Error('Zitemaker CRM is unavailable. Check access in Connectors.');
  const due = list(crm.follow_ups_due);
  const calls = list(crm.calls_today);
  const pending = count(crm.drafts_to_approve);
  const approved = count(crm.drafts_to_send);
  return {
    state: 'done' as const,
    title: 'Zitemaker pipeline today',
    body: [
      '## Zitemaker pipeline today',
      '',
      `- Follow-ups due: ${due}`,
      `- Calls booked today: ${calls}`,
      `- Drafts waiting for approval: ${pending}`,
      `- Approved drafts waiting to send in Zoho: ${approved}`,
      '',
      'This covers today’s actions. Leads outside these queues are not included.',
      '',
      `Source: Zitemaker Dashboard · ${now().toISOString()}`,
    ].join('\n'),
  };
}
