/** Local acceptance checks. All data belongs to a disposable PostgreSQL cluster on loopback. */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { withLiberServer } from './liber-test-server.mjs';

const { chromium, expect } = createRequire(new URL('../apps/playground/package.json', import.meta.url))('@playwright/test');
const desktop = { width: 1440, height: 930 };
const phone = { width: 390, height: 844 };

function api(origin, device) {
  return async (path, data, status = 200) => {
    const response = await fetch(origin + '/api/v1' + path, {
      headers: { 'content-type': 'application/json', 'x-liberty-device': device },
      ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
      signal: AbortSignal.timeout(15000),
    });
    const raw = await response.text();
    assert.equal(response.status, status, path + ' returned ' + response.status + ' ' + raw.slice(0, 200));
    return JSON.parse(raw);
  };
}

async function assignment(origin, restart) {
  const send = api(origin, 'phone');
  const read = api(origin, 'pc');
  const base = { clientMessageId: randomUUID(), stream: { stream: 'companion' } };
  // Loopback is deliberately ineligible as evidence. This exercises the real page-read flow without using a public network.
  const request = { ...base, kind: 'research', text: 'Read ' + origin + '/example-source' };
  const accepted = await send('/jobs', request);
  const duplicate = await send('/jobs', request);
  assert.equal(duplicate.job.id, accepted.job.id);
  assert.equal(duplicate.replay, true);
  await send('/jobs', { ...request, text: 'A different task' }, 409);
  const path = '/jobs/' + accepted.job.id;
  assert.equal((await read(path)).job.status, 'queued');
  await restart();
  await expect.poll(async () => (await read(path)).job.status, { timeout: 25000 }).toBe('done');
  const completed = (await read(path)).job;
  assert.ok(completed.result.artifactId);
  assert.match(completed.result.body, /0 read, 1 not read/);
  assert.equal((await read('/jobs')).jobs.filter(job => job.id === completed.id).length, 1);
  const queued = await send('/jobs', { ...base, clientMessageId: randomUUID(), kind: 'artifact', text: 'Build a calculator' });
  const pending = '/jobs/' + queued.job.id;
  await expect.poll(async () => (await read(pending)).job.status, { timeout: 20000 }).toBe('waiting_capacity');
  await read(pending + '/stop', {});
  assert.equal((await send(pending)).job.status, 'stopped');
  console.log('PASS   Accepted work survived server restart, duplicate submission and a second device. Explicit stop worked.');
  return completed;
}

async function openPage(browser, origin, viewport, errors) {
  const page = await browser.newPage({ viewport, hasTouch: viewport === phone, isMobile: viewport === phone });
  page.setDefaultTimeout(15000);
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  return page;
}

const visible = (page, name) => page.getByText(name, { exact: true }).filter({ visible: true }).first();

async function checkSettings(page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).filter({ visible: true }).first().click();
  await visible(page, 'Memories').click();
  await expect(visible(page, 'Auto-save memories')).toBeVisible();
  await visible(page, 'Connectors').click();
  await visible(page, 'Zitemaker Dashboard').click();
  await expect(visible(page, 'Dashboard MCP URL')).toBeVisible();
  await expect(visible(page, 'Agent key')).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('PASS   Memories and direct dashboard settings at ' + page.viewportSize().width + 'px');
}

async function checkLibrary(page, origin, completed) {
  const id = completed.result.artifactId;
  const read = api(origin, 'desktop');
  const path = '/artifacts/' + id;
  await page.goto(origin + '/?room=liber&panel=library&artifact=' + id);
  const article = page.getByRole('article', { name: completed.result.title });
  await expect(article).toBeVisible();
  await article.getByText('Edit', { exact: true }).click();
  const text = article.getByLabel('Content', { exact: true });
  await text.fill('Revision by the owner');
  await article.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await read(path)).artifact.body).toBe('Revision by the owner');
  await article.getByText('History', { exact: true }).click();
  await visible(page, 'Revision 1').click();
  await visible(page, 'Restore this version').click();
  await expect.poll(async () => (await read(path)).artifact.body).toBe(completed.result.body);
  await article.getByText('Files', { exact: true }).click();
  await visible(page, 'Process files in Workspace').click();
  await expect(visible(page, 'Run a script')).toBeVisible();
  console.log('PASS   Linked research output, edit, restore and workspace at ' + page.viewportSize().width + 'px');
}

async function send(page, text) {
  const input = page.getByPlaceholder('Ask Liber…').filter({ visible: true }).first();
  await input.fill(text);
  await input.press('Enter');
}

async function checkPlan(page, origin) {
  const read = api(origin, 'pc');
  const jobs = async () => (await read('/jobs')).jobs;
  const before = await jobs();
  await page.getByRole('radio', { name: 'Plan', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Message Liber in Plan mode' });
  await input.fill('Find a better acquisition strategy');
  await input.press('Enter');
  const start = page.getByRole('button', { name: 'Start', exact: true }).filter({ visible: true });
  await start.waitFor();
  assert.equal((await jobs()).length, before.length);
  await start.click();
  const current = async () => (await jobs()).find(job => !before.some(old => old.id === job.id));
  await expect.poll(async () => (await current())?.status, { timeout: 15000 }).toBe('waiting_capacity');
  const id = (await current()).id;
  await page.goto(origin + '/?room=liber&panel=activity&job=' + id);
  await visible(page, 'Steer').click();
  await page.getByPlaceholder('Change direction, add a source, narrow it down').fill('Read ' + origin + '/example');
  await visible(page, 'Send note').click();
  await expect.poll(async () => (await current()).status, { timeout: 15000 }).toBe('done');
  assert.equal((await jobs()).length, before.length + 1);
  assert.equal((await current()).revision, 2);
  await page.goto(origin + '/?room=liber');
  await send(page, '/artifact Build a pricing calculator');
  const pending = async () => (await jobs()).find(job => job.kind === 'artifact' && job.status === 'waiting_capacity');
  await expect.poll(async () => Boolean(await pending()), { timeout: 15000 }).toBe(true);
  const parked = await pending();
  await page.goto(origin + '/?room=liber&panel=activity&job=' + parked.id);
  await page.getByRole('region', { name: 'Activity' }).last().getByRole('button', { name: 'Stop', exact: true }).click();
  await expect.poll(async () => (await read('/jobs/' + parked.id)).job.status).toBe('stopped');
  console.log('PASS   Plan waited for Start. Activity steered research to a supplied URL and stopped a queued artifact.');
}

async function checkChats(browser, origin, errors) {
  const pc = await openPage(browser, origin, desktop, errors);
  const mobile = await openPage(browser, origin, phone, errors);
  try {
    await Promise.all([pc, mobile].map(p => p.goto(origin + '/?room=liber')));
    const line = 'Local conversation ' + randomUUID();
    await send(pc, line);
    await visible(mobile, line).waitFor();
    await expect(mobile.getByText(line, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(pc.getByText(line, { exact: true }).filter({ visible: true })).toHaveCount(1);
    console.log('PASS   One copy of a desktop chat message in the open phone view');
    await send(mobile, 'Keep my pipeline healthy');
    await expect(mobile.getByRole('form', { name: 'Suggest an agreement' })).toBeVisible();
    await mobile.getByRole('button', { name: 'Close Responsibilities' }).click();
    await send(mobile, 'Remind me to review quotes');
    await expect(mobile.getByRole('form', { name: 'Set a reminder' })).toBeVisible();
    assert.equal((await api(origin, 'pc')('/responsibilities')).responsibilities.length, 0);
    assert.equal((await api(origin, 'pc')('/reminders')).reminders.length, 0);
    console.log('PASS   Reminders and responsibilities open for confirmation with no implicit activation');
    await mobile.getByRole('button', { name: 'Close Automations' }).click();
    await checkPlan(mobile, origin);
  } catch (error) {
    for (const p of [pc, mobile]) console.error((await p.locator('body').ariaSnapshot()).slice(-1450));
    throw error;
  } finally {
    await Promise.all([pc.close(), mobile.close()]);
  }
}

async function run(origin, { restart }) {
  const completed = await assignment(origin, restart);
  await restart({ restore: true });
  const restored = await api(origin, 'restored')('/jobs/' + completed.id);
  assert.deepEqual(restored.job.result, completed.result);
  console.log('PASS   Restored the job and its result into an empty database');
  const errors = [];
  const browser = await chromium.launch({ channel: process.env.LIBERTY_TEST_BROWSER ?? 'chrome', headless: true });
  try {
    await checkChats(browser, origin, errors);
    for (const dimensions of [phone, desktop]) {
      const page = await openPage(browser, origin, dimensions, errors);
      try {
        await checkSettings(page);
        await checkLibrary(page, origin, completed);
        await page.goto(origin + '/?room=liber&panel=skills');
        await expect(visible(page, 'New skill')).toBeVisible();
      } catch (error) {
        console.error((await page.locator('body').ariaSnapshot()).slice(-2000));
        throw error;
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

await withLiberServer(run, { runner: false });
