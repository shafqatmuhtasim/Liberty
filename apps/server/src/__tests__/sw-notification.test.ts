import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { StreamRef, ThreadId } from '@liberty/domain';
import type { JobId, JobView } from '@liberty/engine';
import { jobNotice } from '../jobs';

/** Runs the real service worker file in a sandbox with a fake browser around it, so the server's notice and the worker's reading of it are tested together. */
const SW = fileURLToPath(new URL('../../../web/public/sw.js', import.meta.url));
const ORIGIN = 'https://liberty.test';

interface Shown {
  title: string;
  options: { body: string; tag?: string; data: { url: string }; renotify: boolean };
}

interface FakeWindow {
  url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
  postMessage?(message: unknown, transfer: MessagePort[]): void;
}

function boot(windows: FakeWindow[] = []) {
  const handlers = new Map<string, (event: unknown) => void>();
  const shown: Shown[] = [];
  const opened: string[] = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
    registration: { showNotification: async (title: string, options: Shown['options']) => void shown.push({ title, options }) },
    clients: { claim: async () => undefined, matchAll: async () => windows, openWindow: async (url: string) => void opened.push(url) },
    skipWaiting: async () => undefined,
  };
  vm.runInNewContext(readFileSync(SW, 'utf8'), { self, URL, Response, MessageChannel, setTimeout, clearTimeout, caches: {}, fetch: async () => new Response() });
  const waits: Promise<unknown>[] = [];
  const fire = async (name: string, event: Record<string, unknown>) => {
    handlers.get(name)?.({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  const push = (payload: unknown) => fire('push', { data: { json: () => payload, text: () => String(payload) } });
  const click = (url: unknown) => fire('notificationclick', { notification: { close: () => undefined, data: { url } } });
  return { shown, opened, push, click };
}

const job = (id: string, over: { artifactId?: string; stream?: StreamRef } = {}) =>
  ({ id: id as JobId, stream: over.stream ?? ({ stream: 'thread', threadId: 't-1' as ThreadId, spaceId: null } as StreamRef), result: over.artifactId ? { artifactId: over.artifactId } : null }) as unknown as JobView;

describe('service worker notifications', () => {
  it('shows a job notice as the server sent it, with its tag, so a repeat replaces instead of stacking', async () => {
    const sw = boot();
    const notice = jobNotice(job('j1'));
    await sw.push(notice);
    await sw.push(notice);
    expect(sw.shown).toHaveLength(2);
    expect(sw.shown.map((s) => s.options.tag)).toEqual(['job-j1', 'job-j1']);
    expect(sw.shown[0]).toMatchObject({ title: 'Liber', options: { body: 'Your background work is ready.', renotify: false, data: { url: `${ORIGIN}/?room=liber&panel=activity&job=j1&thread=t-1` } } });
  });

  it('keeps a Library link intact', async () => {
    const sw = boot();
    await sw.push(jobNotice(job('j1', { artifactId: 'art-7' })));
    expect(sw.shown[0]?.options.data.url).toBe(`${ORIGIN}/?room=liber&panel=library&job=j1&thread=t-1&artifact=art-7`);
  });

  it('only ever opens Liberty itself, on plain deep-link parameters', async () => {
    const sw = boot();
    for (const url of ['https://evil.example/phish', '//evil.example/x', 'javascript:alert(1)', '/admin/secret?room=liber', 42, undefined]) await sw.push({ title: 't', url });
    const home = `${ORIGIN}/`;
    // Another site, a protocol-relative address, a script, another path (its path is dropped, the room kept), a number, nothing.
    expect(sw.shown.map((s) => s.options.data.url)).toEqual([home, home, home, `${home}?room=liber`, home, home]);
    await sw.push({ title: 't', url: '/?room=liber&panel=activity&job=../../x&thread=ok&evil=1&artifact=a<b' });
    expect(sw.shown.at(-1)?.options.data.url).toBe(`${ORIGIN}/?room=liber&panel=activity&thread=ok`);
  });

  const ID = '0198c1f2-0000-7000-8000-000000000001';

  it('keeps the link of a reminder, a responsibility, a briefing and a review item, and drops what is not an id', async () => {
    const sw = boot();
    const urls = [
      `/?room=liber&panel=automations&reminder=${ID}`,
      `/?room=liber&panel=responsibilities&responsibility=${ID}&briefing=${ID}`,
      `/?room=liber&panel=responsibilities&responsibility=${ID}&item=${ID}`,
      `/?room=liber&panel=responsibilities&responsibility=&item=${ID}&briefing=../x`,
    ];
    for (const url of urls) await sw.push({ title: 't', url });
    expect(sw.shown.map((s) => s.options.data.url)).toEqual([
      `${ORIGIN}/?room=liber&panel=automations&reminder=${ID}`,
      `${ORIGIN}/?room=liber&panel=responsibilities&responsibility=${ID}&briefing=${ID}`,
      `${ORIGIN}/?room=liber&panel=responsibilities&responsibility=${ID}&item=${ID}`,
      `${ORIGIN}/?room=liber&panel=responsibilities&item=${ID}`,
    ]);
  });

  it('shows plain, bounded text whatever the payload holds', async () => {
    const sw = boot();
    await sw.push({ title: { html: '<b>x</b>' }, body: 'b'.repeat(5000), tag: ['x'] });
    await sw.push('not an object');
    await sw.push(null);
    expect(sw.shown[0]).toMatchObject({ title: 'Liberty' });
    expect(sw.shown[0]?.options.body).toHaveLength(400);
    expect(sw.shown[0]?.options.tag).toBeUndefined();
    expect(sw.shown.map((s) => s.title)).toEqual(['Liberty', 'Liberty', 'Liberty']);
  });

  it('opens the link in the window that is already open, or a new one when there is none', async () => {
    const navigated: string[] = [];
    const focused: string[] = [];
    const win = { url: `${ORIGIN}/?room=today`, focus: async () => (focused.push('f'), win), navigate: async (url: string) => void navigated.push(url) };
    await boot([win]).click(`${ORIGIN}/?room=liber&panel=activity&job=j1`);
    expect(focused).toEqual(['f']);
    expect(navigated).toEqual([`${ORIGIN}/?room=liber&panel=activity&job=j1`]);
    const lone = boot();
    await lone.click('https://evil.example/');
    expect(lone.opened).toEqual([`${ORIGIN}/`]);
  });

  /** A page that listens: it answers on the port it was handed, as the app's shell does. */
  function listening(answer: unknown) {
    const received: unknown[] = [];
    const navigated: string[] = [];
    const win: FakeWindow = {
      url: `${ORIGIN}/?room=liber&panel=library&artifact=${ID}`,
      focus: async () => win,
      navigate: async (url) => void navigated.push(url),
      postMessage: (message, [port]) => {
        received.push(message);
        if (answer !== undefined) port?.postMessage(answer);
      },
    };
    return { win, received, navigated };
  }

  it('hands the link to an open page and leaves it where it is when the page moves by itself', async () => {
    const page = listening({ ok: true });
    const link = `${ORIGIN}/?room=liber&panel=automations&reminder=${ID}`;
    await boot([page.win]).click(link);
    expect(page.received).toEqual([{ type: 'liberty:open', url: link }]);
    expect(page.navigated).toEqual([]);
  });

  it('navigates a page that cannot take the link itself: one that refuses, or one that says nothing', async () => {
    const refusing = listening({ ok: false });
    await boot([refusing.win]).click(`${ORIGIN}/?room=liber&panel=activity&job=${ID}`);
    expect(refusing.navigated).toEqual([`${ORIGIN}/?room=liber&panel=activity&job=${ID}`]);
    const throwing = listening(undefined);
    throwing.win.postMessage = () => {
      throw new Error('detached');
    };
    await boot([throwing.win]).click(`${ORIGIN}/?room=liber&panel=activity&job=${ID}`);
    expect(throwing.navigated).toEqual([`${ORIGIN}/?room=liber&panel=activity&job=${ID}`]);
  });

  it('gives up on a silent page after a moment instead of leaving the tap hanging', async () => {
    const silent = listening(undefined);
    const started = Date.now();
    await boot([silent.win]).click(`${ORIGIN}/?room=liber&panel=activity`);
    expect(silent.received).toHaveLength(1);
    expect(silent.navigated).toEqual([`${ORIGIN}/?room=liber&panel=activity`]);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

it('retains whitelisted approval destinations only', async () => {
  const sw = boot();
  await sw.push({title:'Liber',url:'/?room=liber&panel=activity&decision=d1&item=d1&other=private'});
  expect(sw.shown[0]?.options.data.url).toBe(`${ORIGIN}/?room=liber&panel=activity&decision=d1&item=d1`);
});
