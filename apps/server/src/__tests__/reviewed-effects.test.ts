import { expect, it } from 'vitest';
import { createDecisionAccounts } from '../decisions';
import { operations, reviewedFixtures } from './reviewed-fixtures';

it.each(operations)('binds $operation and reads back a lost response without repeating it', async entry => {
  const fixture = await reviewedFixtures();
  try {
    const { integrations, settings } = fixture;
    const accounts = createDecisionAccounts(integrations, settings);
    const signal = AbortSignal.timeout(10000);
    await accounts.refresh(signal);
    const account = accounts.accounts().find(value => value.provider === entry.provider);
    expect(account?.operations).toContain(entry.operation);
    expect(account?.operations).not.toContain('post_status');
    const request = { ...entry, signal, account: account!.id, operationKey: 'fixture-operation' };
    fixture.drop();
    expect(await integrations.dispatch(request)).toMatchObject({ status: 'unknown' });
    const result = await integrations.reconcile(request);
    expect(result.status).toBe(entry.provider === 'mcp' ? 'unknown' : entry.provider === 'zitemaker' ? 'duplicate' : 'applied');
    expect(fixture.count()).toBe(1);
  } finally { await fixture.close(); }
});

it('blocks unlisted destinations before writes', async () => {
  const fixture = await reviewedFixtures();
  try {
    for (const entry of operations.slice(0, 6)) {
      const payload = { ...entry.payload } as Record<string, unknown>;
      if (entry.provider === 'gmail') payload.to = ['other@example.org'];
      if (entry.provider === 'discord') payload.channel_id = '222222222222222222';
      if (entry.provider === 'github') payload.repo = 'other/project';
      const result = await fixture.integrations.dispatch({ ...entry, operation: entry.provider === 'mcp' ? 'other' : entry.operation, payload, operationKey:'blocked-fixture',signal:AbortSignal.timeout(5000) });
      expect(result.status).toBe('denied');
    }
    expect(fixture.count()).toBe(0);
  } finally { await fixture.close(); }
});

it('returns a duplicate receipt and refuses a subsequent write without CRM write scope', async () => {
  const fixture = await reviewedFixtures();
  try {
    const {integrations,zitemaker} = fixture;
    const signal = AbortSignal.timeout(5000);
    const account = await integrations.accountOf('zitemaker',signal);
    const operation = {provider:'zitemaker',operation:'add_lead',payload:{business_name:'Clinic',website:'https://fixture.test'},account,signal};
    expect(await integrations.dispatch({...operation,operationKey:'fixture-create'})).toMatchObject({status:'done'});
    expect(await integrations.dispatch({...operation,operationKey:'fixture-duplicate'})).toMatchObject({status:'duplicate',existing:{id:zitemaker.leads[0]!.id}});
    zitemaker.options.crm = 'read';
    expect(await integrations.dispatch({...operation,operationKey:'fixture-revoked'})).toMatchObject({status:'denied'});
    expect(zitemaker.leads).toHaveLength(1);
  } finally { await fixture.close(); }
});
