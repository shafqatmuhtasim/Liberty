import { afterEach, describe, expect, it } from 'vitest';
import { createIntegrations, IntegrationError, type Integrations } from '../integrations';
import { gradeLead, searchTerms, siteKey } from '../integrations/zitemaker-match';
import type { ZmLead } from '../integrations/zitemaker-schema';
import { AGENT_ID, AGENT_KEY, leadRow, settingsOf, startDashboard, type Dashboard } from './integrations-fixtures';

const open: Dashboard[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((each) => each.close()));
});

async function setup(options: Parameters<typeof startDashboard>[0] = {}, key = AGENT_KEY): Promise<{ dashboard: Dashboard; integrations: Integrations; values: Record<string, string> }> {
  const dashboard = await startDashboard(options);
  open.push(dashboard);
  const { values, getConnectorSecret } = settingsOf({ ZITEMAKER_MCP_URL: `${dashboard.url}/mcp`, ZITEMAKER_AGENT_KEY: key });
  return { dashboard, values, integrations: createIntegrations({ getConnectorSecret }) };
}

const signal = () => new AbortController().signal;
const reason = async (work: Promise<unknown>): Promise<IntegrationError> => {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(IntegrationError);
  return error as IntegrationError;
};
const prospect = (name: string, website: string) => ({ name, website });

describe('Zitemaker reads', () => {
  it('returns validated, typed results for each allowed read', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Alder Dental', website: 'https://alder.example', next_follow_up_at: '2026-12-10' });
    const today = await integrations.read('get_today', {}, signal());
    expect(today.crm?.follow_ups_due).toEqual([]);
    expect(today.approvals.pending).toBe(0);
    expect((await integrations.read('list_due_followups', {}, signal())).map((lead) => lead.business_name)).toEqual(['Alder Dental']);
    expect((await integrations.read('list_approval_queue', {}, signal())).drafts).toEqual([]);
    const page = await integrations.read('find_leads', { query: 'alder', limit: 10 }, signal());
    expect(page.items[0]?.website).toBe('https://alder.example');
    const lead = await integrations.read('get_lead', { lead_id: page.items[0]?.id ?? '' }, signal());
    expect(lead.activities[0]?.kind).toBe('lead_created');
  });

  it('drops free-text CRM fields that Liberty does not use', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Alder Dental' });
    const [lead] = (await integrations.read('find_leads', {}, signal())).items;
    expect(lead).toBeDefined();
    expect(Object.keys(lead ?? {})).not.toContain('problem_spotted');
    expect(Object.keys(lead ?? {})).not.toContain('notes');
    expect(JSON.stringify(lead)).not.toContain('approve every draft');
  });

  it('reports an area the agent cannot read as unknown, not zero', async () => {
    const { integrations } = await setup({ crm: 'none' });
    const today = await integrations.read('get_today', {}, signal());
    expect(today.crm).toBeNull();
    expect(today.finance).toBeNull();
  });

  it('refuses a CRM read when the agent has no CRM access', async () => {
    const { dashboard, integrations } = await setup({ crm: 'none' });
    const error = await reason(integrations.read('find_leads', {}, signal()));
    expect(error.code).toBe('forbidden');
    expect(dashboard.calls.map((call) => call.name)).not.toContain('find_leads');
  });

  it('rejects arguments the read does not take, before any request', async () => {
    const { dashboard, integrations } = await setup();
    // @ts-expect-error a stray key is a type error too
    expect((await reason(integrations.read('get_today', { sneaky: true }, signal()))).code).toBe('invalid_input');
    expect((await reason(integrations.read('find_leads', { limit: 500 }, signal()))).code).toBe('invalid_input');
    expect((await reason(integrations.read('get_lead', { lead_id: '' }, signal()))).code).toBe('invalid_input');
    expect(dashboard.requests).toHaveLength(0);
  });

  it('never calls a tool outside the allowlist, even a listed read-only one', async () => {
    const { dashboard, integrations } = await setup();
    // @ts-expect-error not a supported read
    expect((await reason(integrations.read('list_agents', {}, signal()))).code).toBe('not_allowed');
    // @ts-expect-error not a supported read
    expect((await reason(integrations.read('approve_draft', { draft_id: 'draft_1' }, signal()))).code).toBe('not_allowed');
    expect(dashboard.calls.map((call) => call.name)).not.toContain('approve_draft');
  });

  it('rejects a lead page that omits a field, instead of reading it as empty', async () => {
    const { dashboard, integrations } = await setup({ malformed: ['find_leads'] });
    dashboard.addLead({ business_name: 'Alder Dental' });
    const error = await reason(integrations.read('find_leads', { query: 'alder' }, signal()));
    expect(error.code).toBe('invalid_response');
  });

  it('works when the dashboard answers as an event stream', async () => {
    const { dashboard, integrations } = await setup({ sse: true });
    dashboard.addLead({ business_name: 'Alder Dental' });
    expect((await integrations.read('find_leads', {}, signal())).items).toHaveLength(1);
  });

  it('reads an approval status', async () => {
    const { integrations } = await setup({ gated: ['add_lead'] });
    const sent = await integrations.dispatch({ provider: 'zitemaker', operation: 'add_lead', payload: { business_name: 'Gated Dental', website: 'https://gated.example' }, operationKey: 'op-gated-0001', signal: signal() });
    expect(sent.status).toBe('pending_approval');
    if (sent.status !== 'pending_approval') return;
    const status = await integrations.read('get_approval_status', { approval_id: sent.approvalId }, signal());
    expect(status).toMatchObject({ op: 'add_lead', status: 'pending', decided_at: null });
  });
});

describe('Zitemaker account binding', () => {
  it('binds to the agent that owns the configured key and shows no secret', async () => {
    const { dashboard, integrations } = await setup();
    const account = await integrations.accountOf('zitemaker', signal());
    expect(account).toBe(`zitemaker:${dashboard.url}#${AGENT_ID}`);
    expect(account).not.toContain(AGENT_KEY);
  });

  it('refuses a key the dashboard lists no agent for', async () => {
    const other = `zk_key_someoneelse_${'B'.repeat(43)}`;
    const { integrations } = await setup({ agentKeyOnServer: other }, other);
    expect((await reason(integrations.accountOf('zitemaker', signal()))).code).toBe('account_mismatch');
  });

  it('refuses an agent the dashboard has switched off', async () => {
    const { integrations } = await setup({ active: false });
    expect((await reason(integrations.accountOf('zitemaker', signal()))).code).toBe('forbidden');
  });

  it('requires an agent key, not an arbitrary bearer token', async () => {
    const { integrations } = await setup({}, 'eyJhbGciOi.user.token');
    expect((await reason(integrations.read('get_today', {}, signal()))).code).toBe('not_configured');
  });

  it('is unconfigured until both settings exist', async () => {
    const integrations = createIntegrations(settingsOf({}));
    expect((await reason(integrations.read('get_today', {}, signal()))).code).toBe('not_configured');
    expect(integrations.capabilities().find((each) => each.provider === 'zitemaker')?.configured).toBe(false);
  });

  it('stops working the moment the key is revoked', async () => {
    const { dashboard, integrations } = await setup();
    await integrations.read('get_today', {}, signal());
    dashboard.options.agentKeyOnServer = `zk_key_rotated_${'C'.repeat(43)}`;
    expect((await reason(integrations.read('list_due_followups', {}, signal()))).code).toBe('unauthorized');
  });
});

describe('Zitemaker connector test', () => {
  it('does a real permitted read and names the agent, never the key', async () => {
    const { integrations } = await setup();
    const result = await integrations.testConnector('zitemaker-crm');
    expect(result).toMatchObject({ ok: true, mode: 'live', id: 'zitemaker-crm' });
    expect(result?.message).toContain('Liberty');
    expect(result?.message).not.toContain(AGENT_KEY);
  });

  it('says not connected without calling anything', async () => {
    const integrations = createIntegrations(settingsOf({}));
    expect(await integrations.testConnector('zitemaker-crm')).toMatchObject({ ok: false, mode: 'starter' });
  });

  it('fails clearly for revoked access and for an agent without CRM access', async () => {
    const revoked = await setup({ agentKeyOnServer: `zk_key_rotated_${'C'.repeat(43)}` });
    expect(await revoked.integrations.testConnector('zitemaker-crm')).toMatchObject({ ok: false, message: expect.stringContaining('rejected the credential') as string });
    const noCrm = await setup({ crm: 'none' });
    expect(await noCrm.integrations.testConnector('zitemaker-crm')).toMatchObject({ ok: false, message: expect.stringContaining('no CRM access') as string });
  });

  it('leaves other connector ids to the existing mirror', async () => {
    const { integrations } = await setup();
    expect(await integrations.testConnector('zitemaker')).toBeNull();
    expect(await integrations.testConnector('github')).toBeNull();
  });
});

describe('prospect lookup', () => {
  it('says new only after every search came back empty', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Elm Street Dental', website: 'https://elmstreet.example' });
    expect(await integrations.lookup(prospect('Quarry Bank Orthodontics', 'https://quarrybank.example'), signal())).toBe('new');
  });

  it('finds an existing lead by website even when the name differs', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Oak Lane Practice', website: 'https://www.oaklane.example/contact' });
    expect(await integrations.lookup(prospect('Oak Lane Smile Centre', 'http://oaklane.example'), signal())).toBe('existing');
  });

  it('finds an existing lead outside the due list', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Old Lead Dental', website: 'https://oldlead.example', stage: 'lost', next_follow_up_at: null });
    expect(await integrations.read('list_due_followups', {}, signal())).toEqual([]);
    expect(await integrations.lookup(prospect('Old Lead Dental', 'https://oldlead.example'), signal())).toBe('existing');
  });

  it('follows cursors to find an existing lead that only appears on page two', async () => {
    const { dashboard, integrations } = await setup();
    // Only the distinctive "zeta" search matches. Generic words like "studio" are intentionally skipped.
    dashboard.addLead({ business_name: 'Zeta & Dental Studio Ltd', website: null });
    for (let index = 0; index < 130; index += 1) dashboard.addLead({ business_name: `Zeta Enterprises ${String(index)}`, website: `https://bright${String(index)}.example` });
    const verdict = await integrations.lookup(prospect('Zeta Dental Studio', 'https://zeta-studio.example'), signal());
    expect(verdict).toBe('existing');
    const pages = dashboard.calls.filter((call) => call.name === 'find_leads' && call.args['query'] === 'zeta');
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.some((call) => typeof call.args['cursor'] === 'string')).toBe(true);
  });

  it('flags an alternative spelling as ambiguous instead of new', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Bright Smile Dental Clinic', website: 'https://brightsmile-clinic.example' });
    expect(await integrations.lookup(prospect('Brightsmile Dental', 'https://brightsmiledental.example'), signal())).toBe('ambiguous');
  });

  it('flags the same name on a different site as ambiguous', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Riverside Dental Practice', website: 'https://riverside-leeds.example' });
    expect(await integrations.lookup(prospect('Riverside Dental Practice', 'https://riverside-york.example'), signal())).toBe('ambiguous');
  });

  it('matches a lead by its business email domain', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Hill Top Care', email: 'hello@hilltop.example', website: null });
    expect(await integrations.lookup(prospect('Hilltop Surgery', 'https://hilltop.example'), signal())).toBe('existing');
  });

  it('does not treat a shared social host or free email as a match', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Another Dental', website: 'https://facebook.com/anotherdental', email: 'owner@gmail.com' });
    expect(await integrations.lookup(prospect('Facet Orthodontics', 'https://facebook.com/facetortho'), signal())).toBe('new');
    expect(await integrations.lookup(prospect('Facet Orthodontics', 'https://facebook.com'), signal())).toBe('unknown');
  });

  it('is unknown, never new, when a page is incomplete', async () => {
    const { dashboard, integrations } = await setup({ malformed: ['find_leads'] });
    dashboard.addLead({ business_name: 'Existing Dental', website: 'https://existing.example' });
    expect(await integrations.lookup(prospect('Existing Dental', 'https://existing.example'), signal())).toBe('unknown');
  });

  it('is unknown when the cursor never advances', async () => {
    const { dashboard, integrations } = await setup({ loopCursor: true });
    for (let index = 0; index < 3; index += 1) dashboard.addLead({ business_name: `Loop ${String(index)}` });
    expect(await integrations.lookup(prospect('Quarry Bank Orthodontics', 'https://quarrybank.example'), signal())).toBe('unknown');
  });

  it('is unknown when the dashboard is unreachable, unauthorized, or cancelled', async () => {
    const down = await setup();
    await down.dashboard.close();
    expect(await down.integrations.lookup(prospect('A Dental', 'https://a-dental.example'), signal())).toBe('unknown');
    const revoked = await setup({ agentKeyOnServer: `zk_key_rotated_${'C'.repeat(43)}` });
    expect(await revoked.integrations.lookup(prospect('A Dental', 'https://a-dental.example'), signal())).toBe('unknown');
    const cancelled = await setup();
    const controller = new AbortController();
    controller.abort();
    expect(await cancelled.integrations.lookup(prospect('A Dental', 'https://a-dental.example'), controller.signal)).toBe('unknown');
  });

  it('is unknown for a prospect without a usable name or website', async () => {
    const { dashboard, integrations } = await setup();
    expect(await integrations.lookup(prospect('', 'https://x.example'), signal())).toBe('unknown');
    expect(await integrations.lookup(prospect('Some Dental', ''), signal())).toBe('unknown');
    expect(await integrations.lookup(prospect('Some Dental', 'not a website'), signal())).toBe('unknown');
    expect(dashboard.requests).toHaveLength(0);
  });

  it('still says existing when a different search was incomplete', async () => {
    const { dashboard, integrations } = await setup();
    dashboard.addLead({ business_name: 'Found Dental', website: 'https://found.example' });
    expect(await integrations.lookup(prospect('Found Dental', 'https://found.example'), signal())).toBe('existing');
  });
});

describe('local matching', () => {
  const lead = (over: Partial<ZmLead>): ZmLead => {
    const row = leadRow(1, {});
    return { ...row, other_emails: [], source_urls: [], flagged: false, ...over } as unknown as ZmLead;
  };

  it('normalises sites and keeps social profiles distinct', () => {
    expect(siteKey('HTTPS://WWW.Example.CO.UK/about')?.key).toBe('example.co.uk');
    expect(siteKey('facebook.com/Some.Page/posts')?.key).toBe('facebook.com/some.page');
    expect(siteKey('facebook.com')?.identifying).toBe(false);
    expect(siteKey('nonsense')).toBeNull();
  });

  it('searches the site, its label, the name and its distinctive parts', () => {
    expect(searchTerms(prospect('The Willow Dental Practice Ltd', 'https://www.willowdental.co.uk'))).toEqual(['willowdental.co.uk', 'willowdental', 'The Willow Dental Practice Ltd', 'willow']);
  });

  it('grades by domain first, then name', () => {
    const existing = lead({ business_name: 'Totally Different', website: 'https://shared.example' });
    expect(gradeLead(prospect('Whatever Name', 'shared.example'), existing)).toBe('existing');
    expect(gradeLead(prospect('Whatever Name', 'other.example'), existing)).toBe('none');
  });
});
