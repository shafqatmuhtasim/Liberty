import { describe, expect, it } from 'vitest';
import { pipelineSnapshot } from '../operator/pipeline';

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
});
