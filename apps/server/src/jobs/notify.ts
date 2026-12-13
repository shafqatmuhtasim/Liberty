import type { JobsWorkerPort, JobView } from '@liberty/engine';
import type { PushNotice, PushStore } from '../push';

type Linked = Pick<JobView, 'id' | 'stream'> & { readonly result?: Pick<NonNullable<JobView['result']>, 'artifactId'> | null };

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Where tapping a job notification lands inside the Liber room: the saved output in the Library when the job made
 * one, and otherwise the job in Activity, with its conversation thread when it has one. The app reads these
 * parameters back and ignores anything that is not a plain id.
 */
export function jobDeepLink(job: Linked): string {
  const artifact = job.result?.artifactId ?? null;
  if (!SAFE_ID.test(job.id)) return '/?room=liber';
  if (artifact !== null && SAFE_ID.test(artifact)) {
    const target = new URLSearchParams({ room: 'liber', panel: 'library' });
    if (job.stream.stream === 'thread' && SAFE_ID.test(job.stream.threadId)) target.set('thread', job.stream.threadId);
    target.set('job', job.id);
    target.set('artifact', artifact);
    return `/?${target.toString()}`;
  }
  const params = new URLSearchParams({ room: 'liber', panel: 'activity', job: job.id });
  if (job.stream.stream === 'thread' && SAFE_ID.test(job.stream.threadId)) params.set('thread', job.stream.threadId);
  return `/?${params.toString()}`;
}

/** Lock-screen copy stays generic: the result's own words came from outside and may be private. One tag per job, so a repeat replaces instead of stacking. */
export function jobNotice(job: Linked): PushNotice {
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
    try {
      if (options.worker.notificationCurrent && !await options.worker.notificationCurrent(job.id)) return false;
      const res = await push.send(jobNotice(job));
      options.log?.(`push: job ${job.id} sent to ${String(res.sent)} device(s)`);
      return res.sent > 0;
    } catch (error) {
      // The completion is already claimed, so it is never sent twice; Activity still holds the result.
      options.log?.(`push: job ${job.id} not sent: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async function drainAll(): Promise<number> {
    let sent = 0;
    for (let job = await options.worker.nextNotification(); job !== null; job = await options.worker.nextNotification()) {
      if (await deliver(job)) sent += 1;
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
