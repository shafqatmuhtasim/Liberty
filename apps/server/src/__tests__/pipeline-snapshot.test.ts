import { describe, expect, it, vi } from 'vitest';
import { pipelineSnapshot } from '../operator/pipeline';
import { readPipeline } from '../responsibilities';

describe('daily CRM snapshot', () => {
  const crm = {
    follow_ups_due: [{ business_name: 'Private client' }], calls_today: [],
    drafts_to_approve: 3, drafts_to_send: 2,
  };
  const signal = new AbortController().signal;

  it('distinguishes review from manual sending without copying raw records', async () => {
    const { body } = await pipelineSnapshot(async () => ({ crm, finance: { balance: 12345678 } }), signal);
    expect(body).toContain('Follow-ups due: 1');
    expect(body).toContain('waiting for approval: 3');
    expect(body).toContain('waiting to send in Zoho: 2');
    expect(body).not.toMatch(/Private client|12345678/);
  });

  it.each([null, {}, { ...crm, calls_today: null }, { ...crm, drafts_to_approve: -1 }])('rejects inaccessible or partial data', async (area) => {
    await expect(pipelineSnapshot(async () => ({ crm: area }), signal)).rejects.toThrow(/Zitemaker/);
  });

  it('short-circuits lead counting at 50 active leads and leaves crm reads intact when pagination stalls', async () => {
    const today = {
      crm: {
        drafts_to_approve: 1,
        drafts_to_send: 0,
        follow_ups_due: [{ id: 'l-due', business_name: 'Due Clinic', next_follow_up_at: null }],
        calls_today: [],
      },
    };
    const leads50 = Array.from({ length: 50 }, (_, index) => ({ id: `lead-${String(index)}`, stage: 'new' }));
    const readLarge = vi.fn(async (tool: string) => (tool === 'get_today' ? today : { items: leads50, next_cursor: 'page-2' }));
    const large = await readPipeline({ read: readLarge as never }, signal, true);
    expect(large.activeLeadCount).toBe(50);
    expect(readLarge).toHaveBeenCalledTimes(2);

    const readStalled = vi.fn(async (tool: string) =>
      tool === 'get_today' ? today : { items: [{ id: 'lead-1', stage: 'new' }], next_cursor: 'stuck' },
    );
    const stalled = await readPipeline({ read: readStalled as never }, signal, true);
    expect(stalled.activeLeadCount).toBeNull();
    expect(stalled.crm).toMatchObject({ drafts_to_approve: 1, follow_ups_due: [{ id: 'l-due' }] });
  });
});
