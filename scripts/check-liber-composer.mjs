/** The rich chat composer in a real browser: inline `/skill` and `@` chips, and where a failed send is retried. */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

export const { chromium, expect } = createRequire(new URL('../apps/playground/package.json', import.meta.url))('@playwright/test');

const SPACE = 'Zitemaker';
const SPACE_OPTION = new RegExp('^' + SPACE + '\\s*Space$');

export function api(origin, device) {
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

export const composer = page => page.getByRole('textbox', { name: /^Message Liber/ }).filter({ visible: true });
const button = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
const touch = page => page.viewportSize().width <= 640;

async function submit(page) {
  // On touch screens Enter inserts a newline so mobile users can write multiline messages; tap Send instead.
  if (touch(page)) await button(page, 'Send').click();
  else await composer(page).press('Enter');
}

export async function send(page, text) {
  await composer(page).fill(text);
  await submit(page);
}

/** Sends what is in the composer and waits for Liber's whole answer. */
async function deliver(page, press = () => submit(page)) {
  const said = page.waitForResponse(response => response.url().endsWith('/api/v1/chat/say'));
  await press();
  const response = await said;
  assert.equal(response.status(), 200);
  assert.equal(await response.finished(), null);
  return response.request().postDataJSON();
}

/** Words and chips in the order a reader meets them, as `['text', …]` and `['chip', …]`. */
const parts = locator => locator.evaluate(node => {
  const out = [];
  for (const child of node.childNodes) {
    const value = (child.textContent ?? '').replaceAll(' ', ' ');
    if (!value) continue;
    const kind = child.nodeType === 3 ? 'text' : 'chip';
    if (kind === 'text' && out.at(-1)?.[0] === 'text') out.at(-1)[1] += value;
    else out.push([kind, value]);
  }
  return out;
});

/** Puts the caret in front of the last `tail.length` characters of the draft. `tail` must be plain words. */
async function caretBefore(page, tail) {
  await page.keyboard.press('Control+End');
  for (let i = 0; i < tail.length; i += 1) await page.keyboard.press('ArrowLeft');
}

/** Types a `/` or `@` query at the caret and takes the named row: by key, by click, or by tap on a phone. */
async function pick(page, typed, name) {
  await page.keyboard.type(typed);
  const option = page.getByRole('option', { name });
  if (touch(page)) await option.tap();
  else if (typed.startsWith('/')) {
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
  } else await option.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

const pickSkill = (page, title) => pick(page, '/' + title, new RegExp('^/' + title));
const pickSpace = page => pick(page, '@Zite', SPACE_OPTION);

async function expectEmpty(page) {
  const input = composer(page);
  await expect(input.locator('[data-token-key]')).toHaveCount(0);
  await expect(input).toHaveAttribute('data-empty', 'true');
  await expect(button(page, 'Send')).toBeDisabled();
}

async function clearByKeyboard(page) {
  await composer(page).press('Control+a');
  await page.keyboard.press('Backspace');
  await expectEmpty(page);
}

async function createSkill(origin, title) {
  const scope = { global: true, streams: [], spaceIds: [], topics: [] };
  const skill = { kind: 'workflow', title, summary: 'Short digest', instructions: 'Keep it to three bullets.', templates: [], examples: [], scope };
  return (await api(origin, 'pc')('/skills', { skill, sources: [] })).skill;
}

async function userMessages(origin, query, marker) {
  const { messages } = await api(origin, 'pc')('/history?' + query);
  return messages.filter(message => message.principal === 'user' && JSON.stringify(message.parts).includes(marker));
}

async function checkInlineMentions(page, origin, title) {
  const skill = await createSkill(origin, title);
  await page.goto(origin + '/?room=liber');
  const marker = randomUUID().slice(0, 8);
  const tail = 'before Friday ' + marker + '.';
  await composer(page).fill('Use on ' + tail);
  await caretBefore(page, 'on ' + tail);
  await pickSkill(page, title);
  await caretBefore(page, tail);
  await pickSpace(page);
  const expected = [['text', 'Use '], ['chip', title], ['text', ' on '], ['chip', SPACE], ['text', ' ' + tail]];
  await expect.poll(() => parts(composer(page))).toEqual(expected);
  await expect(composer(page).locator('[data-token-key]')).toHaveCount(2);

  const body = await deliver(page);
  assert.equal(body.input.text, 'Use [skill] on [ref:1] ' + tail);
  assert.equal(body.input.skillId, skill.id);
  assert.deepEqual(body.input.refs.map(ref => [ref.kind, ref.label]), [['space', SPACE]]);
  assert.equal(body.input.inline.mentions.length, 2);
  await expectEmpty(page);

  const chip = page.getByRole('button', { name: title, exact: true });
  const row = page.locator('[id^="m-"]:not([id^="m-pending-"])').filter({ hasText: marker }).filter({ has: chip });
  const words = row.getByRole('button', { name: title, exact: true }).locator('..');
  await expect(row).toHaveCount(1);
  await expect.poll(() => parts(words)).toEqual(expected);
  await page.reload();
  await expect(row).toHaveCount(1);
  await expect.poll(() => parts(words)).toEqual(expected);
  const stored = await userMessages(origin, 'stream=companion', marker);
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0].parts[0].inline, body.input.inline);
  console.log('PASS   Mid-sentence /skill and @space chips kept their places through send and reload at ' + page.viewportSize().width + 'px');
}

async function checkChipDeletion(page, title) {
  const input = composer(page);
  const chips = input.locator('[data-token-key]');
  const between = [['text', 'Keep '], ['chip', SPACE], ['text', ' here']];
  const insertBetween = async () => {
    await input.fill('Keep here');
    await caretBefore(page, 'here');
    await pickSpace(page);
    await expect.poll(() => parts(input)).toEqual(between);
  };

  await insertBetween();
  await caretBefore(page, ' here');
  await page.keyboard.press('Backspace');
  await expect(chips).toHaveCount(0);
  await page.keyboard.type('X');
  await expect.poll(() => parts(input)).toEqual([['text', 'Keep X here']]);

  await clearByKeyboard(page);
  await insertBetween();
  await caretBefore(page, ' here');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(chips).toHaveCount(0);
  await page.keyboard.type('Y');
  await expect.poll(() => parts(input)).toEqual([['text', 'Keep Y here']]);

  await clearByKeyboard(page);
  await pickSkill(page, title);
  await pickSpace(page);
  await expect(chips).toHaveCount(2);
  // Space, chip, space, chip: each key press takes exactly one of them.
  for (const left of [2, 1, 1]) {
    await page.keyboard.press('Backspace');
    await expect(chips).toHaveCount(left);
  }
  await page.keyboard.press('Backspace');
  await expectEmpty(page);

  await pickSpace(page);
  await clearByKeyboard(page);

  const text = 'Plain words after deleting ' + randomUUID().slice(0, 8);
  await input.fill(text);
  const body = await deliver(page);
  assert.equal(body.input.text, text);
  for (const key of ['skillId', 'refs', 'inline']) assert.equal(body.input[key], undefined, 'A deleted chip left ' + key + ' behind');
  console.log('PASS   Deleted chips by Backspace, Delete and select-all, left an empty editor and sent nothing stale at ' + page.viewportSize().width + 'px');
}

/**
 * A send from a Space chat fails after you have moved to the Companion. With `serverGotIt`, the message was stored and
 * only the answer was lost, so the retry has to be counted once by its id.
 */
async function checkRetry(page, origin, { serverGotIt }) {
  const title = serverGotIt ? 'Recheckstored' : 'Recheckunsent';
  const skill = await createSkill(origin, title);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await button(page, SPACE).click();
  await button(page, 'Ask Liber').click();
  const liber = page.getByRole('complementary', { name: 'Liber', exact: true });
  const spaceChat = liber.getByRole('radio', { name: SPACE, exact: true });
  const companion = liber.getByRole('radio', { name: 'Companion', exact: true });
  await expect(spaceChat).toBeChecked();

  const bodies = [];
  let hold;
  const held = new Promise(resolve => { hold = resolve; });
  await page.route('**/api/v1/chat/say', async route => {
    bodies.push(route.request().postDataJSON());
    if (bodies.length > 1) return route.continue();
    if (serverGotIt) await (await route.fetch()).body();
    hold(route);
  });

  const marker = 'Retry ' + randomUUID().slice(0, 8);
  // Taking the page out of this message makes its context differ from what a fresh read of the screen would give.
  await button(page, 'Remove page context: Overview').click();
  await composer(page).fill(marker + ' with ');
  await pickSkill(page, title);
  await pickSpace(page);
  const requested = page.waitForRequest('**/api/v1/chat/say');
  await submit(page);
  await requested;
  const route = await held;

  await companion.click();
  await expect(companion).toBeChecked();
  const reread = page.waitForResponse(response => response.url().includes('/api/v1/history?') && response.url().includes('stream=space'));
  await route.abort('connectionfailed');
  await reread;
  const failed = liber.getByRole('alert');
  const retry = liber.getByRole('button', { name: 'Retry', exact: true });
  const expectNoTrace = async () => {
    await expect(failed).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(liber.getByText(marker)).toHaveCount(0);
  };
  await expectNoTrace();
  await expectEmpty(page);
  await composer(page).fill('Another chat ' + randomUUID().slice(0, 8));
  await deliver(page);
  await expectNoTrace();

  await spaceChat.click();
  await page.getByRole('tab', { name: /^Tasks/ }).click();
  await expect(button(page, 'Remove page context: Tasks')).toBeVisible();
  await expect(failed).toContainText('Couldn’t send message.');
  await deliver(page, () => retry.click());
  await expect(failed).toHaveCount(0);

  assert.equal(bodies.length, 3);
  const [original, elsewhere, again] = bodies;
  assert.deepEqual(again, original, 'The retry changed the chat, the id, the context or the mentions');
  assert.equal(original.stream.stream, 'space');
  assert.equal(original.context.spaceId, original.stream.spaceId);
  assert.equal(original.context.tab, undefined);
  assert.equal(original.input.skillId, skill.id);
  assert.deepEqual(original.input.refs.map(ref => ref.label), [SPACE]);
  assert.ok(original.input.clientMessageId);
  assert.equal(elsewhere.stream.stream, 'companion');
  assert.notEqual(elsewhere.input.clientMessageId, original.input.clientMessageId);
  assert.equal((await userMessages(origin, 'stream=space&spaceId=' + original.stream.spaceId, marker)).length, 1);
  assert.equal((await userMessages(origin, 'stream=companion', marker)).length, 0);
  await expect(liber.getByRole('button', { name: title, exact: true })).toHaveCount(1);
  console.log('PASS   A send that failed after switching chats retried only in its own chat, unchanged and stored once' + (serverGotIt ? ', after a lost answer' : ''));
}

export async function checkComposer(open, origin, sizes) {
  const withPage = async (viewport, run) => {
    // Routes must see every request, so the offline shell's worker stays out of these pages.
    const page = await open(viewport, { serviceWorkers: 'block' });
    try {
      await run(page);
    } catch (error) {
      console.error((await page.locator('body').ariaSnapshot()).slice(-2000));
      throw error;
    } finally {
      await page.close();
    }
  };
  for (const viewport of sizes) {
    const title = 'Digest' + viewport.width;
    await withPage(viewport, async page => {
      await checkInlineMentions(page, origin, title);
      await checkChipDeletion(page, title);
    });
  }
  // The stream switch under test belongs to the docked companion, checked at the first size.
  for (const serverGotIt of [false, true]) await withPage(sizes[0], page => checkRetry(page, origin, { serverGotIt }));
}
