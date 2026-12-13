import { describe, expect, it } from 'vitest';
import type { StreamRef, ThreadId } from '@liberty/domain';
import type { JobId, JobsWorkerPort, JobView } from '@liberty/engine';
import { createJobNotifier, jobDeepLink, jobNotice } from '../jobs';
import type { PushNotice } from '../push';

const thread = (id: string): StreamRef => ({ stream: 'thread', threadId: id as ThreadId, spaceId: null });
const view = (id: string, over: Partial<Pick<JobView, 'stream' | 'seen'>> & { artifactId?: string | null } = {}): JobView =>
  ({
    id: id as JobId,
    stream: over.stream ?? thread('t-1'),
    seen: over.seen ?? false,
    result: over.artifactId === undefined ? null : { artifactId: over.artifactId },
  }) as unknown as JobView;

/** A worker whose queue of unannounced completions is the test's list; each is handed out once. */
function worker(...jobs: JobView[]): JobsWorkerPort {
  const queue = [...jobs];
  return { nextNotification: async () => queue.shift() ?? null } as unknown as JobsWorkerPort;
}

function pushTo(devices = 1, fail = false) {
  const sent: PushNotice[] = [];
  return {
    sent,
    push: {
      count: () => devices,
      send: async (notice: PushNotice) => {
        if (fail) throw new Error('push service down');
        sent.push(notice);
        return { sent: devices, removed: 0 };
      },
    },
  };
}

describe('job deep links', () => {
  it('opens the job in Activity with its thread, or the saved output in the Library', () => {
    expect(jobDeepLink(view('j1'))).toBe('/?room=liber&panel=activity&job=j1&thread=t-1');
    expect(jobDeepLink(view('j1', { stream: { stream: 'companion' } }))).toBe('/?room=liber&panel=activity&job=j1');
    expect(jobDeepLink(view('j1', { artifactId: 'art-7' }))).toBe('/?room=liber&panel=library&thread=t-1&job=j1&artifact=art-7');
    expect(jobDeepLink(view('j1', { artifactId: null }))).toBe('/?room=liber&panel=activity&job=j1&thread=t-1');
  });

  it('never puts an artifact id that is not a plain id into the link', () => {
    expect(jobDeepLink(view('j1', { artifactId: '../../x?y=1&room=today' }))).toBe('/?room=liber&panel=activity&job=j1&thread=t-1');
  });

  it('keeps the lock screen generic and tags one notification per job', () => {
    expect(jobNotice(view('j1'))).toEqual({ title: 'Liber', body: 'Your background work is ready.', url: '/?room=liber&panel=activity&job=j1&thread=t-1', tag: 'job-j1' });
  });
});

describe('job notifier', () => {
  it('announces each completion once, even when drains overlap', async () => {
    const { push, sent } = pushTo();
    const notifier = createJobNotifier({ worker: worker(view('a'), view('b')), push });
    const [first, second] = await Promise.all([notifier.drain(), notifier.drain()]);
    expect(first).toBe(2);
    expect(second).toBe(2);
    expect(sent.map((n) => n.tag)).toEqual(['job-a', 'job-b']);
    expect(await notifier.drain()).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it('skips a result already opened, and sends nothing with no devices or when delivery is off', async () => {
    const opened = pushTo();
    expect(await createJobNotifier({ worker: worker(view('a', { seen: true })), push: opened.push }).drain()).toBe(0);
    expect(opened.sent).toHaveLength(0);
    const none = pushTo(0);
    expect(await createJobNotifier({ worker: worker(view('a')), push: none.push }).drain()).toBe(0);
    const off = pushTo();
    expect(await createJobNotifier({ worker: worker(view('a')), push: off.push, enabled: () => false }).drain()).toBe(0);
    expect(off.sent).toHaveLength(0);
  });

  it('does not stop at a push failure, and does not announce the failed one again', async () => {
    const lines: string[] = [];
    const { push } = pushTo(1, true);
    const queue = worker(view('a'), view('b'));
    const notifier = createJobNotifier({ worker: queue, push, log: (line) => lines.push(line) });
    expect(await notifier.drain()).toBe(0);
    expect(lines.filter((l) => l.includes('not sent'))).toHaveLength(2);
    expect(await notifier.drain()).toBe(0);
    expect(lines.filter((l) => l.includes('not sent'))).toHaveLength(2);
  });
});

it('checks read state after claiming a completion', async () => {
  const target = pushTo();
  const claimed = {...worker(view('read')),notificationCurrent:async()=>false};
  expect(await createJobNotifier({worker:claimed,push:target.push}).drain()).toBe(0);
  expect(target.sent).toHaveLength(0);
});
