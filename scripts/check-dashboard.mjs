/** Optional interoperability test against a local checkout, its actual MCP handler and a throwaway database. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withTestDatabase } from './liber-test-server.mjs';
import { createIntegrations } from '../apps/server/src/integrations/index.ts';

const checkout = resolve(process.argv[2] ?? '../Zitemaker/Zitemaker Dashboard NEW');
const load = (file) => import(pathToFileURL(resolve(checkout, file)).href);
const local = createRequire(resolve(checkout, 'package.json'));
const { serve } = local('@hono/node-server');
const { migrate } = local('drizzle-orm/node-postgres/migrator');
const { createDb } = await load('server/core/db.ts');
const { createApp } = await load('server/app.ts');
const { createDispatcher } = await load('server/dispatch.ts');
const { testBlobs } = await load('test/support/blobs.ts');
const { testAuthentication } = await load('test/support/sign-in.ts');
const { insertAdmin } = await load('test/support/principals.ts');

async function initialize(url) {
  const owner = createDb(url);
  try {
    await owner.$client.query('CREATE ROLE zm_app LOGIN');
    await migrate(owner, { migrationsFolder: resolve(checkout, 'db/migrations') });
  } finally {
    await owner.$client.end();
  }
  const appUrl = new URL(url);
  appUrl.username = 'zm_app';
  return createDb(appUrl.href);
}

async function testAgent(db, dispatch, address) {
  const admin = await insertAdmin(db, { name: 'Test owner' });
  const staff = async (op, input) => {
    const result = await dispatch(admin, op, input, 'staff_ui');
    assert.equal(result.status, 'ok', 'Test dashboard setup failed at ' + op);
    return result.value;
  };
  const { id } = await staff('create_agent', { name: 'Liber fixture' });
  const setLevel = crm => staff('set_agent_permissions', { agent_id: id, permissions: { crm } });
  const { key } = await staff('issue_agent_key', { agent_id: id });
  const settings = { ZITEMAKER_AGENT_KEY: key, ZITEMAKER_MCP_URL: address + '/mcp' };
  const connect = () => createIntegrations({ getConnectorSecret: name => settings[name] ?? '' });
  return { connect, setLevel, disable: () => staff('update_agent', { agent_id: id, active: false }) };
}

const signal = () => AbortSignal.timeout(15000);

async function draftCheck(client) {
  const account = await client.accountOf('zitemaker', signal());
  const request = (operation, payload) => ({ provider: 'zitemaker', account, operation, payload, operationKey: randomUUID(), signal: signal() });
  const payload = { business_name: 'Sample Dental Studio', website: 'https://sample-dental.example' };
  const lead = await client.dispatch(request('add_lead', payload));
  assert.equal(lead.status, 'done', lead.message);
  const duplicate = await client.dispatch(request('add_lead', payload));
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.existing.id, lead.receipt.id);
  const prospect = { name: payload.business_name, website: payload.website };
  assert.equal(await client.lookup(prospect, signal()), 'existing');
  const draft = request('add_draft', { lead_id: lead.receipt.id, kind: 'initial', subject: 'Test', body: 'Synthetic example for local review.' });
  const saved = await client.dispatch(draft);
  assert.equal(saved.status, 'done', saved.message);
  assert.equal((await client.dispatch(draft)).receipt.id, saved.receipt.id);
  const queue = await client.read('list_approval_queue', {}, signal());
  assert.equal(queue.drafts.length, 1);
  assert.equal(queue.drafts[0].status, 'pending');
  assert.equal((await client.reconcile(draft)).status, 'applied');
  console.log('PASS   One lead, one pending draft, duplicate protection and reconciliation');
}

async function verify(db, dispatch, address) {
  const agent = await testAgent(db, dispatch, address);
  assert.equal((await agent.connect().read('get_today', {}, signal())).crm, null);
  await agent.setLevel('read');
  const reader = agent.connect();
  const probe = await reader.testConnector('zitemaker-crm');
  assert.equal(probe.ok, true, probe.message);
  assert.equal((await reader.read('get_today', {}, signal())).crm.drafts_to_approve, 0);
  assert.deepEqual(await reader.read('list_due_followups', {}, signal()), []);
  const denied = await reader.dispatch({
    provider: 'zitemaker', account: await reader.accountOf('zitemaker', signal()), operation: 'add_lead',
    payload: { business_name: 'Read-only test' }, operationKey: randomUUID(), signal: signal(),
  });
  assert.equal(denied.status, 'denied');
  assert.equal((await reader.read('find_leads', {}, signal())).items.length, 0);
  console.log('PASS   Direct dashboard transport, account identity, unavailable CRM and authorized reads');
  await agent.setLevel('write');
  await draftCheck(agent.connect());
  await agent.disable();
  await assert.rejects(() => reader.read('get_today', {}, signal()), { code: 'forbidden' });
  console.log('PASS   Disabled dashboard agent no longer has access');
}

await withTestDatabase('liber_dashboard_test', async ({ url }) => {
  const db = await initialize(url);
  let server;
  try {
    const blobs = testBlobs();
    const dispatchers = createDispatcher({ blobs, db });
    const { authentication } = testAuthentication(db);
    const app = createApp({ authentication, dispatchers, blobs });
    server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    await verify(db, dispatchers.dispatch, 'http://127.0.0.1:' + server.address().port);
  } finally {
    server?.close();
    server?.closeAllConnections();
    await db.$client.end();
  }
});
