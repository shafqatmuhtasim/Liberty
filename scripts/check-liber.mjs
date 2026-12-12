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
  await page.reload();
  await expect(article).toBeVisible();
  assert.equal(new URL(page.url()).searchParams.get('artifact'), id);
  await expect(page.getByPlaceholder('Ask Liber…').filter({ visible: true })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Close Library' }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('artifact')).toBeNull();
  await expect(page.getByPlaceholder('Ask Liber…').filter({ visible: true })).toHaveCount(1);
  console.log('PASS   Linked research output, edit, restore and workspace at ' + page.viewportSize().width + 'px');
}

async function send(page, text) {
  const input = page.getByPlaceholder('Ask Liber…').filter({ visible: true }).first();
  await input.fill(text);
  // On touch screens Enter inserts a newline so mobile users can write multiline messages; tap Send instead.
  if (page.viewportSize().width <= 640) await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click();
  else await input.press('Enter');
}

async function checkSkills(page, origin) {
  await page.goto(origin + '/?room=liber&panel=skills');
  await visible(page, 'New skill').click();
  const form = page.getByRole('form', { name: 'New skill' });
  const title = 'Weekly review ' + page.viewportSize().width;
  await form.getByPlaceholder('Outreach length').fill(title);
  await form.getByPlaceholder('One line on what it does').fill('Format the weekly review');
  await form.getByRole('textbox', { name: 'Instructions' }).fill('Start weekly reviews with three short bullets.');
  await form.getByRole('button', { name: 'Create skill' }).click();
  await expect(visible(page, title)).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'Use ' + title });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  console.log('PASS   Created a scoped skill and kept it disabled after reload');
}

async function checkPlan(page, origin) {
  const read = api(origin, 'pc');
  const jobs = async () => (await read('/jobs')).jobs;
  const before = await jobs();
  await page.getByRole('radio', { name: 'Plan', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Message Liber in Plan mode' });
  await input.fill('Find a better acquisition strategy');
  if (page.viewportSize().width <= 640) await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click();
  else await input.press('Enter');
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

async function checkAgreements(mobile, origin) {
  const read = api(origin, 'pc');
  const button = name => mobile.getByRole('button', { name, exact: true }).filter({ visible: true });
  const responsibilities = async () => (await read('/responsibilities')).responsibilities;
  await send(mobile, 'Keep my pipeline healthy');
  await expect(mobile.getByPlaceholder('Keep my pipeline healthy')).toHaveValue('Keep my pipeline healthy');
  assert.equal((await responsibilities()).length, 0);
  await button('Suggest an agreement').click();
  await button('Accept').waitFor();
  assert.equal((await responsibilities())[0].status, 'proposed');
  await button('Accept').click();
  await button('Pause').click();
  await button('Resume').waitFor();
  assert.equal((await responsibilities())[0].status, 'paused');
  await button('Close Responsibilities').click();
  await send(mobile, 'Remind me tomorrow at 3 pm to review quotes');
  await expect(mobile.getByPlaceholder('Review my week')).toHaveValue('review quotes');
  assert.equal((await read('/reminders')).reminders.length, 0);
  await button('Set reminder').click();
  await button('Cancel').waitFor();
  const [reminder] = (await read('/reminders')).reminders;
  assert.equal(reminder.rule.time, '15:00');
  await button('Close Automations').click();
  await send(mobile, 'Stop managing sales');
  await button('End it').waitFor();
  assert.equal((await responsibilities())[0].status, 'paused');
  await button('End it').click();
  await expect.poll(async () => (await responsibilities())[0].status).toBe('ended');
  assert.equal((await read('/reminders')).reminders[0].status, 'active');
  await button('Close Responsibilities').click();
  // Use the same event boundary as the worker. No live push subscription or permission is needed.
  await mobile.evaluate(id => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {
      data: { type: 'liberty:open', url: '/?room=liber&panel=automations&reminder=' + id },
    }));
  }, reminder.id);
  await button('Cancel').click();
  await expect.poll(async () => (await read('/reminders')).reminders.some(item => item.status === 'active')).toBe(false);
  await button('Close Automations').click();
  console.log('PASS   Accepted, paused and ended an agreement. An independent reminder survived, opened via a simulated notification and was cancelled.');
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
    await checkAgreements(mobile, origin);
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
    for (const dimensions of [phone, desktop, { width: 1728, height: 1050 }]) {
      const page = await openPage(browser, origin, dimensions, errors);
      try {
        await checkSettings(page);
        await checkLibrary(page, origin, completed);
        await checkSkills(page, origin);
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
