/**
 * Browser check of the Liber workspace at phone and desktop widths, in an installed Chrome or Edge.
 * Run after `pnpm build:web`:   node scripts/check-liber-workspace.mjs
 * LIBERTY_TEST_BROWSER=msedge picks Edge. LIBERTY_SHOTS=<dir> picks where screenshots go.
 *
 * All data is synthetic and lives in the disposable database of liber-test-server.mjs, with the offline companion.
 * The browser may reach that one loopback origin and nothing else. No account is connected and nothing is sent.
 */
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { withLiberServer } from './liber-test-server.mjs';

const { chromium, expect } = createRequire(new URL('../apps/playground/package.json', import.meta.url))('@playwright/test');

const channel = process.env.LIBERTY_TEST_BROWSER ?? 'chrome';
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'desktop', width: 1440, height: 930, touch: false },
];
const shots = process.env.LIBERTY_SHOTS ? resolve(process.env.LIBERTY_SHOTS) : mkdtempSync(join(tmpdir(), 'liber-workspace-check-'));
mkdirSync(shots, { recursive: true });

const passed = [];
const failed = [];
const notes = new Set();

/** One reported line per behaviour. A failure keeps what the screen showed, and the run goes on. */
async function step(page, label, run) {
  try {
    await run();
    passed.push(label);
    console.log('PASS  ' + label);
    return true;
  } catch (error) {
    failed.push(label);
    console.log('FAIL  ' + label);
    console.log(String(error?.message ?? error).split('\n').slice(0, 14).join('\n'));
    const file = join(shots, 'FAIL-' + label.replace(/[^a-z0-9]+/gi, '-').slice(0, 80) + '.png');
    await page.screenshot({ path: file }).catch(() => undefined);
    console.log('url: ' + page.url() + '\nscreenshot: ' + file);
    console.log((await page.locator('body').ariaSnapshot().catch(() => '(no snapshot)')).slice(-1800));
    return false;
  }
}

function client(origin) {
  return async (method, path, data) => {
    const response = await fetch(origin + '/api/v1' + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-liberty-device': 'pc' },
      ...(data ? { body: JSON.stringify(data) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const raw = await response.text();
    assert.equal(response.status, 200, `${method} ${path} returned ${response.status} ${raw.slice(0, 300)}`);
    return JSON.parse(raw);
  };
}

async function openPage(browser, origin, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
    isMobile: viewport.touch,
    // A service worker would fetch past the route guard below.
    serviceWorkers: 'block',
  });
  const log = { errors: [], console: [], blocked: [], posts: [] };
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    log.blocked.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => log.errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') log.console.push(message.text());
  });
  page.on('request', (request) => {
    if (request.method() === 'POST') log.posts.push(new URL(request.url()).pathname);
  });
  await page.goto(origin + '/?room=liber', { waitUntil: 'domcontentloaded' });
  return { page, context, log };
}

const composer = (page) => page.getByRole('textbox', { name: 'Message Liber', exact: true }).filter({ visible: true });
const sidePanel = (page) => page.getByRole('region', { name: 'Side panel' });
const workspaceTabs = (panel) => panel.getByRole('tablist', { name: 'Workspace tabs' }).getByRole('tab');
const button = (scope, name) => scope.getByRole('button', { name, exact: true }).filter({ visible: true });

async function shot(page, viewport, name) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.screenshot({ path: join(shots, `${viewport.name}-${name}.png`), animations: 'disabled' });
  assert.ok(overflow <= 0, `${name}: the page scrolls sideways by ${overflow}px`);
}

async function send(page, text) {
  await composer(page).fill(text);
  await button(page, 'Send').click();
}

/** Opens a chat of its own through the UI and returns its thread id, so scenarios cannot taint one another. */
async function newChat(page, viewport, api) {
  const before = new Set((await api('GET', '/threads')).threads.map((thread) => thread.key));
  if (viewport.touch) {
    await button(page, 'Chats and tools').click();
    await button(page.getByRole('dialog', { name: 'Chats and tools' }), 'New chat').click();
  } else {
    await button(page.getByRole('complementary', { name: 'Liber navigation' }), 'New chat').click();
  }
  await expect(page.getByRole('heading', { name: 'What should we work on?' })).toBeVisible();
  let key;
  await expect
    .poll(async () => (key = (await api('GET', '/threads')).threads.map((thread) => thread.key).find((each) => !before.has(each))))
    .toBeTruthy();
  await expect.poll(() => new URL(page.url()).searchParams.get('thread'), { message: 'the address names the new chat' }).toBe(key.replace('thread:', ''));
  return key.replace('thread:', '');
}

async function checkStarters(browser, origin, viewport, api) {
  const { page, context, log } = await openPage(browser, origin, viewport);
  await step(page, `${viewport.name}: new chat centres the composer and starters`, async () => {
    await newChat(page, viewport, api);
    const form = page.locator('form').filter({ has: composer(page) });
    const chat = page.locator('section').filter({ has: composer(page) }).last();
    await expect(page.getByRole('list', { name: 'Ways to begin' })).toBeVisible();
    await shot(page, viewport, '01-new-chat');
    const [box, pane] = [await form.boundingBox(), await chat.boundingBox()];
    const offset = box.x + box.width / 2 - (pane.x + pane.width / 2);
    assert.ok(Math.abs(offset) <= 2, `composer is ${offset.toFixed(1)}px off the pane's horizontal centre`);
    const height = (box.y + box.height / 2 - pane.y) / pane.height;
    assert.ok(height > 0.25 && height < 0.7, `composer centre sits at ${(height * 100).toFixed(0)}% of the pane`);
    assert.ok(box.x >= 8 && box.x + box.width <= viewport.width - 8, `composer touches the viewport edge: ${JSON.stringify(box)}`);
  });
  await step(page, `${viewport.name}: each starter fills the composer, keeps the caret at the end and sends nothing`, async () => {
    const sent = () => log.posts.filter((path) => /\/(chat|jobs)\b/.test(path));
    const before = sent().length;
    for (const [starter, words] of [
      ['Plan', /^Plan my day around/],
      ['Find', /^Find the tasks, documents and conversations about/],
      ['Research', /^\/research/],
    ]) {
      await page.getByRole('list', { name: 'Ways to begin' }).getByRole('button', { name: new RegExp('^' + starter) }).click();
      await expect(composer(page)).toHaveText(words);
      await expect(composer(page)).toBeFocused();
      await page.keyboard.type('zq');
      await expect(composer(page)).toHaveText(/zq$/);
      await shot(page, viewport, `02-prefill-${starter.toLowerCase()}`);
    }
    assert.equal(sent().length, before, `a starter sent a request: ${sent().slice(before).join(', ')}`);
  });
  await context.close();
  return log;
}

async function checkSkillDraft(browser, origin, viewport, api) {
  const { page, context, log } = await openPage(browser, origin, viewport);
  const title = `Checks ${viewport.name} weekly report in three bullets`;
  const drafted = await step(page, `${viewport.name}: offline model drafts a skill, nothing saved before review`, async () => {
    await newChat(page, viewport, api);
    await send(page, `Create a skill that checks ${viewport.name} weekly report in three bullets`);
    await expect(button(page, 'Review & save skill')).toBeVisible();
    await shot(page, viewport, '03-skill-draft');
    assert.ok(!JSON.stringify(await api('GET', '/skills')).includes(title), 'the skill exists before the owner saved it');
  });
  if (drafted) {
    await step(page, `${viewport.name}: reviewed skill saves and stays saved after reload`, async () => {
      await button(page, 'Review & save skill').click();
      const form = page.getByRole('form', { name: 'New skill' });
      await expect(form.getByPlaceholder('Outreach length')).toHaveValue(title);
      await form.getByPlaceholder('One line on what it does').fill('Saved by the workspace check');
      await shot(page, viewport, '04-skill-editor');
      await button(form, 'Create skill').click();
      await expect(page.getByText(`Saved “${title}”`)).toBeVisible();
      await page.reload();
      await expect(page.getByText(`Saved “${title}”`)).toBeVisible();
      await expect(button(page, 'Review & save skill')).toHaveCount(0);
      await shot(page, viewport, '05-skill-saved-after-reload');
    });
    await step(page, `${viewport.name}: Open skill shows a split detail tab that dismisses back to the chat`, async () => {
      await button(page, 'Open skill').click();
      const panel = sidePanel(page);
      await expect(panel.getByRole('tab', { name: title })).toHaveAttribute('aria-selected', 'true');
      await expect(panel.getByRole('article', { name: title })).toBeVisible();
      await shot(page, viewport, '06-skill-tab');
      await button(panel, `Close ${title}`).click();
      await expect(panel).toHaveCount(0);
      await expect(composer(page)).toBeVisible();
    });
  }
  await context.close();
  return log;
}

async function checkResearch(browser, origin, viewport, api) {
  const { page, context, log } = await openPage(browser, origin, viewport);
  const panel = sidePanel(page);
  let job;
  const opened = await step(page, `${viewport.name}: research started in chat opens its report beside the chat by itself`, async () => {
    const threadId = await newChat(page, viewport, api);
    // A loopback address is refused as evidence, so no public network is used and no page is read.
    await send(page, `/research Read ${origin}/example-source-${viewport.name}`);
    await expect(panel.getByRole('article')).toBeVisible({ timeout: 40_000 });
    await expect(workspaceTabs(panel)).toHaveCount(1);
    const { jobs } = await api('GET', '/jobs');
    job = jobs.find((each) => each.stream?.threadId === threadId) ?? jobs.find((each) => JSON.stringify(each).includes(`example-source-${viewport.name}`));
    assert.ok(job?.result?.artifactId, 'no finished research job for this chat');
    await shot(page, viewport, '07-research-auto-open');
  });
  if (!opened) {
    await context.close();
    return log;
  }
  const artifactId = job.result.artifactId;

  await step(page, `${viewport.name}: run and report open as two split tabs; select, close one, close panel, Escape`, async () => {
    // A phone's panel fills the room, so going back closes it. On a wide screen the chat is still beside it.
    await button(panel, viewport.touch ? 'Back to chat' : 'Close panel').click();
    await expect(panel).toHaveCount(0);
    await button(page, 'View run: research').click();
    const tabs = workspaceTabs(panel);
    await expect(tabs).toHaveCount(1);
    await shot(page, viewport, '08-run-tab');
    await panel.getByRole('button', { name: /open|view|report|output|result/i }).filter({ hasNotText: /^$/ }).first().click();
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('article')).toBeVisible();
    await shot(page, viewport, '09-two-tabs');
    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('article')).toHaveCount(0);
    await tabs.nth(0).press('ArrowRight');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await panel.getByRole('button', { name: /^Close (?!panel)/ }).click();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await button(panel, 'Close panel').click();
    await expect(panel).toHaveCount(0);
    await button(page, 'View run: research').click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(composer(page)).toBeVisible();
  });

  // SYNTHETIC SOURCES: the offline run can read no page, so the saved report is given fixture sources through the
  // ordinary artifact route. None of these addresses is ever requested. The unread one comes first on purpose, so a
  // citation's number and its place in the saved list differ.
  const source = (letter, status) => ({ url: `https://fixture.invalid/${letter}`, title: `Fixture source ${letter}`, observedAt: status === 'read' ? '2026-12-01' : null, status });
  const read = ['A', 'B', 'C', 'D', 'E', 'F'];
  const { artifact } = await api('GET', '/artifacts/' + artifactId);
  await api('PUT', '/artifacts/' + artifactId, {
    expectedRev: artifact.headRev,
    title: artifact.title,
    body: artifact.body,
    author: 'user',
    sources: [source('Z', 'failed'), ...read.map((letter) => source(letter, 'read'))],
  });

  const receipt = page.getByRole('list', { name: 'Sources' }).filter({ visible: true });
  await step(page, `${viewport.name}: reload does not reopen the report; receipt lists read sources only, four then all`, async () => {
    await page.reload();
    await expect(receipt.getByRole('listitem')).toHaveCount(4);
    await expect(panel).toHaveCount(0);
    await expect(receipt).not.toContainText('Fixture source Z');
    await shot(page, viewport, '10-sources-four');
    const all = button(page, `Show all ${read.length} sources`);
    await expect(all).toHaveAttribute('aria-expanded', 'false');
    await all.click();
    await expect(receipt.getByRole('listitem')).toHaveCount(read.length);
    await shot(page, viewport, '11-sources-all');
    await button(page, 'Show fewer sources').click();
    await expect(receipt.getByRole('listitem')).toHaveCount(4);
    await button(page, `Show all ${read.length} sources`).click();
  });

  await step(page, `${viewport.name}: a citation opens the report with that same read source`, async () => {
    for (const [number, letter] of [
      [2, 'B'],
      [6, 'F'],
    ]) {
      await receipt.getByRole('button', { name: new RegExp(`Source ${number}: Fixture source ${letter}$`) }).click();
      const note = panel.getByRole('note');
      await expect(note).toContainText(`Fixture source ${letter}`);
      await expect(note.getByRole('link')).toHaveAttribute('href', `https://fixture.invalid/${letter}`);
      await expect(note).not.toContainText(/Not read|Could not be read/);
      await expect(workspaceTabs(panel)).toHaveCount(1);
      const shown = (await note.innerText()).match(/Source (\d+)/)?.[1];
      if (shown !== String(number)) notes.add(`A citation numbered ${number} in the chat is headed "Source ${shown}" in the panel when an unread source precedes it.`);
      await shot(page, viewport, `12-citation-${letter}`);
      await button(panel, viewport.touch ? 'Back to chat' : 'Close panel').click();
      await expect(panel).toHaveCount(0);
    }
  });
  await context.close();
  return log;
}

/** The server's own copy of the confirm cards in a chat. */
async function cardsIn(api, threadId) {
  const { messages } = await api('GET', `/history?stream=thread&threadId=${threadId}`);
  return messages.flatMap((message) =>
    (message.parts ?? []).flatMap((part, partIndex) => (part.part === 'confirm' ? [{ ...part, ledgerId: message.id, partIndex }] : [])),
  );
}

async function checkConfirm(browser, origin, viewport, api, restart, choice) {
  const { page, context, log } = await openPage(browser, origin, viewport);
  const allow = choice === 'Allow';
  const status = allow ? 'confirmed' : 'skipped';
  const receipt = page.getByRole('status').filter({ hasText: allow ? /^Confirmed: / : /^Skipped, nothing changed/ });
  const card = page.getByRole('group', { name: 'Tighten your lock?' });
  let threadId;
  let saved;

  async function settled(label) {
    await expect(receipt).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(button(page, 'Allow')).toHaveCount(0);
    await expect(button(page, 'Skip')).toHaveCount(0);
    await shot(page, viewport, label);
  }

  const pressed = await step(page, `${viewport.name}: ${choice} on a real confirm card settles over HTTP`, async () => {
    threadId = await newChat(page, viewport, api);
    await send(page, 'Lock me in for 30 minutes');
    await expect(card).toBeVisible();
    await expect(button(card, 'Allow')).toBeVisible();
    await expect(button(card, 'Skip')).toBeVisible();
    [saved] = await cardsIn(api, threadId);
    assert.ok(saved, 'the card is not in the saved conversation');
    assert.equal(saved.status ?? null, null, 'the card was settled before the owner pressed anything');
    await shot(page, viewport, `13-confirm-${choice.toLowerCase()}-pending`);
    const [response] = await Promise.all([
      page.waitForResponse((each) => new URL(each.url()).pathname === (allow ? '/api/v1/confirm' : '/api/v1/confirm/skip')),
      button(card, choice).click(),
    ]);
    assert.equal(response.status(), 200);
    const answer = await response.json();
    assert.equal(answer.status, status, JSON.stringify(answer));
    await settled(`14-confirm-${status}`);
    assert.equal((await cardsIn(api, threadId))[0].status, status);
  });

  if (pressed) {
    await step(page, `${viewport.name}: ${choice} persists after reload and a server restart`, async () => {
      await page.reload();
      await settled(`15-confirm-${status}-reload`);
      await restart();
      await page.reload();
      await settled(`16-confirm-${status}-restart`);
      assert.equal((await cardsIn(api, threadId))[0].status, status);
    });
    if (!allow) {
      await step(page, `${viewport.name}: a skipped card cannot be allowed afterwards`, async () => {
        const answer = await api('POST', '/confirm', { confirmRef: { ledgerId: saved.ledgerId, partIndex: saved.partIndex }, intent: saved.intent });
        assert.equal(answer.why, 'invalid', JSON.stringify(answer));
        assert.equal((await cardsIn(api, threadId))[0].status, 'skipped');
      });
    }
  }
  await context.close();
  return log;
}

async function run(origin, { restart }) {
  const api = client(origin);
  const logs = [];
  const browser = await chromium.launch({ channel, headless: true });
  console.log(`${channel} ${browser.version()} · screenshots in ${shots}`);
  try {
    for (const viewport of VIEWPORTS) {
      for (const check of [checkStarters, checkSkillDraft, checkResearch]) logs.push(await check(browser, origin, viewport, api));
      // Skip first: an allowed lock changes what the composer says afterwards.
      for (const choice of ['Skip', 'Allow']) logs.push(await checkConfirm(browser, origin, viewport, api, restart, choice));
    }
  } finally {
    await browser.close();
  }
  const errors = [...new Set(logs.flatMap((log) => log.errors))];
  const blocked = [...new Set(logs.flatMap((log) => log.blocked))];
  const noisy = [...new Set(logs.flatMap((log) => log.console))];
  if (noisy.length) console.log('Console errors (not counted):\n  ' + noisy.slice(0, 10).join('\n  '));
  if (blocked.length) console.log('Requests blocked outside the test origin:\n  ' + blocked.join('\n  '));
  for (const note of notes) console.log('NOTE  ' + note);
  if (errors.length) failed.push('uncaught page errors: ' + errors.join(' | '));
  console.log(`\n${passed.length} passed, ${failed.length} failed. Screenshots: ${shots}`);
  if (failed.length) {
    console.log(failed.map((label) => 'FAILED  ' + label).join('\n'));
    process.exitCode = 1;
  }
}

await withLiberServer(run);
