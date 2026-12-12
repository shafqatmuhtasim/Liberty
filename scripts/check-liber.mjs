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

async function run(origin, { restart }) {
  const completed = await assignment(origin, restart);
  await restart({ restore: true });
  const restored = await api(origin, 'restored')('/jobs/' + completed.id);
  assert.deepEqual(restored.job.result, completed.result);
  console.log('PASS   Restored the job and its result into an empty database');
  const errors = [];
  const browser = await chromium.launch({ channel: process.env.LIBERTY_TEST_BROWSER ?? 'chrome', headless: true });
  try {
    for (const dimensions of [phone, desktop]) {
      const page = await openPage(browser, origin, dimensions, errors);
      try {
        await checkSettings(page);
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
