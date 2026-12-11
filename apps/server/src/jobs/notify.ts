import type { JobsWorkerPort, JobView } from '@liberty/engine';
import type { PushNotice, PushStore } from '../push';

/** Where tapping a job notification lands: the Liber room, the job's thread when it has one, and the job. */
export function jobDeepLink(job: Pick<JobView, 'id' | 'stream'>): string {
  const params = new URLSearchParams({ room: 'liber' });
  if (job.stream.stream === 'thread') params.set('thread', job.stream.threadId);
  params.set('job', job.id);
  return `/?${params.toString()}`;
}

/** Lock-screen copy stays generic: the result's own words came from outside and may be private. */
export function jobNotice(job: Pick<JobView, 'id' | 'stream'>): PushNotice {
  return { title: 'Liber', body: 'Your background work is ready.', url: jobDeepLink(job), tag: `job-${job.id}` };
}

export interface JobNotifier {
  /** Announces every completion not yet announced, once each. A result already opened is not announced. */
  drain(): Promise<number>;
}

export function createJobNotifier(options: {
  readonly worker: JobsWorkerPort;
  readonly push?: Pick<PushStore, 'count' | 'send'>;
  /** Delivery control: off still marks completions announced, so turning it on later sends no backlog. */
  readonly enabled?: () => boolean;
  readonly log?: (line: string) => void;
}): JobNotifier {
  let running: Promise<number> | null = null;
  let again = false;

  async function deliver(job: JobView): Promise<boolean> {
    const { push } = options;
    if (job.seen || !push || push.count() === 0 || options.enabled?.() === false) return false;
    const res = await push.send(jobNotice(job));
    options.log?.(`push: job ${job.id} sent to ${String(res.sent)} device(s)`);
    return res.sent > 0;
  }

  async function drainAll(): Promise<number> {
    let sent = 0;
    for (let job = await options.worker.nextNotification(); job !== null; job = await options.worker.nextNotification()) {
      if (await deliver(job).catch(() => false)) sent += 1;
    }
    return sent;
  }

  return {
    drain() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let sent = 0;
        do {
          again = false;
          sent += await drainAll();
        } while (again);
        return sent;
      })().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
