import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { briefNotice, createPushStore, dueBriefs, isPushSubscription, type PushSender } from '../push';

const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: `p${n}`, auth: `a${n}` } });

describe('push store', () => {
  it('keeps its keys and devices across restarts, and drops devices the push service says are gone', async () => {
    const filePath = join(mkdtempSync(join(tmpdir(), 'liberty-push-')), 'push.json');
    const sent: string[] = [];
    const sender: PushSender = async (s, payload) => {
      if (s.endpoint.endsWith('/2')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (s.endpoint.endsWith('/3')) throw Object.assign(new Error('flaky'), { statusCode: 500 });
      sent.push(`${s.endpoint} ${JSON.parse(payload).title}`);
    };
    const first = createPushStore({ filePath, sender });
    first.subscribe(sub(1), 'phone');
    first.subscribe(sub(1), 'phone');
    first.subscribe(sub(2), 'old-phone');
    first.subscribe(sub(3), 'laptop');
    expect(first.count()).toBe(3);

    const res = await first.send({ title: 'Hi', body: 'there', url: '/' });
    expect(res).toEqual({ sent: 1, removed: 1 });
    expect(sent).toEqual(['https://push.example/1 Hi']);

    const again = createPushStore({ filePath, sender });
    expect(again.publicKey()).toBe(first.publicKey());
    expect(again.count()).toBe(2);
    expect(again.unsubscribe(sub(3).endpoint)).toBe(true);
    expect(again.unsubscribe('https://push.example/none')).toBe(false);
    expect(JSON.parse(readFileSync(filePath, 'utf8')).subscriptions).toHaveLength(1);
  });

  it('only accepts real browser subscriptions', () => {
    expect(isPushSubscription(sub(1))).toBe(true);
    expect(isPushSubscription({ endpoint: 'http://insecure', keys: { p256dh: 'p', auth: 'a' } })).toBe(false);
    expect(isPushSubscription({ endpoint: 'https://x' })).toBe(false);
  });
});

describe('brief schedule', () => {
  const slots = [
    { kind: 'morning', at: '08:00' },
    { kind: 'evening', at: '21:00' },
  ] as const;
  const at = (h: number, m = 0) => new Date(2026, 11, 11, h, m);

  it('sends each brief once, at or after its time, and not when it is hours late', () => {
    expect(dueBriefs(at(7, 59), slots, () => undefined)).toEqual([]);
    expect(dueBriefs(at(8, 0), slots, () => undefined).map((s) => s.kind)).toEqual(['morning']);
    expect(dueBriefs(at(9, 30), slots, () => undefined).map((s) => s.kind)).toEqual(['morning']);
    expect(dueBriefs(at(8, 5), slots, (kind) => (kind === 'morning' ? '2026-12-11' : undefined))).toEqual([]);
    expect(dueBriefs(at(8, 5), slots, () => '2026-12-10').map((s) => s.kind)).toEqual(['morning']);
    expect(dueBriefs(at(10, 1), slots, () => undefined)).toEqual([]);
    expect(dueBriefs(at(21, 15), slots, () => undefined).map((s) => s.kind)).toEqual(['evening']);
  });

  it('turns a brief into a short notification', () => {
    const notice = briefNotice({
      kind: 'morning',
      headline: 'Lead with “Ship v1”.',
      priorities: [
        { title: 'Ship v1', state: 'doing' },
        { title: 'Done thing', state: 'done' },
        { title: 'Call Sam', state: 'todo' },
      ],
    });
    expect(notice).toEqual({ title: 'Morning brief', body: 'Lead with “Ship v1”.\n• Ship v1\n• Call Sam', url: '/?room=today', tag: 'brief-morning' });
  });
});
