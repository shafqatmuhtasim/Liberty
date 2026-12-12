import { JobsRequestError } from "@liberty/client";
import type { Job, JobChanges, JobsClient, JobsFollower, JobSteering, JobSubmission, JobWrite } from "@liberty/client";
import { sealExternalText } from "@liberty/domain";
import type { SpaceId, StreamRef, ThreadId } from "@liberty/domain";

export const THREAD: StreamRef = { stream: "thread", threadId: "thread-1" as ThreadId, spaceId: null };
export const OTHER: StreamRef = { stream: "thread", threadId: "thread-2" as ThreadId, spaceId: null };
export const SPACE: StreamRef = { stream: "space", spaceId: "space-1" as SpaceId };

export function job(over: Partial<Omit<Job, "progress" | "error" | "result">> & { progress?: string; error?: string | null; result?: { title: string; body: string; artifactId?: string | null } | null } = {}): Job {
  const { progress = "Read page 2 of 9", error = null, result = null, ...rest } = over;
  const base: Job = {
    id: "job-1",
    kind: "research",
    status: "running",
    stream: THREAD,
    spaceId: null,
    revision: 1,
    checkpointRevision: 1,
    attempt: 1,
    stepsDone: 2,
    progress: sealExternalText(progress),
    error: error === null ? null : sealExternalText(error),
    result: result
      ? { id: "r1", title: sealExternalText(result.title), body: sealExternalText(result.body), artifactId: result.artifactId ?? null, spaceId: null, revision: 1, at: "2026-12-12T10:05:00.000Z" }
      : null,
    seen: false,
    createdAt: "2026-12-12T10:00:00.000Z",
    updatedAt: "2026-12-12T10:01:00.000Z",
    finishedAt: null,
    runAfter: "2026-12-12T10:00:00.000Z",
  };
  return { ...base, ...rest };
}

/** A client whose calls are recorded and whose answers the test scripts. Nothing here touches a network. */
export interface FakeClient extends JobsClient {
  readonly calls: { readonly name: string; readonly args: readonly unknown[] }[];
  follower: JobsFollower | null;
  stopped: number;
  /** Queue failures or answers for the next calls to a method. */
  script(name: string, ...answers: (Job | JobWrite | Error | null)[]): void;
}

export function fakeClient(): FakeClient {
  const queued = new Map<string, (Job | JobWrite | Error | null)[]>();
  const calls: { name: string; args: readonly unknown[] }[] = [];
  const next = (name: string, args: readonly unknown[], fallback: () => Job | JobWrite | null) => {
    calls.push({ name, args });
    const answer = queued.get(name)?.shift();
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(answer === undefined ? fallback() : answer);
  };
  const client: FakeClient = {
    calls,
    follower: null,
    stopped: 0,
    script(name, ...answers) {
      queued.set(name, [...(queued.get(name) ?? []), ...answers]);
    },
    list: (after) => next("list", [after], () => null) as unknown as Promise<JobChanges>,
    get: (id) => next("get", [id], () => null) as Promise<Job | null>,
    submit: (request: JobSubmission) => next("submit", [request], () => ({ job: job({ id: "made", kind: request.kind }), replay: false })) as Promise<JobWrite>,
    steer: (id: string, message: JobSteering) => next("steer", [id, message], () => ({ job: job({ id, revision: 2 }), replay: false })) as Promise<JobWrite>,
    stop: (id) => next("stop", [id], () => job({ id, status: "stopped" })) as Promise<Job>,
    retry: (id) => next("retry", [id], () => job({ id, status: "queued" })) as Promise<Job>,
    seen: (id) => next("seen", [id], () => job({ id, status: "done", seen: true })) as Promise<Job>,
    follow(after, follower) {
      calls.push({ name: "follow", args: [after] });
      client.follower = follower;
      return () => {
        client.stopped += 1;
        client.follower = null;
      };
    },
  };
  return client;
}

export const down = () => new JobsRequestError("Could not reach the server", 0);
export const refused = (message: string, status: number) => new JobsRequestError(message, status);
export const instant = () => Promise.resolve();
