import type { Db } from '../db/pool';
import type { JobOutputStore, JobsRuntimePort, JobsUserPort, JobsWorkerPort } from '../job-ports';
import type { DeviceAuth } from '../ports';
import { jobsRuntimePort } from './runtime';
import { jobsUserPort } from './user';
import { jobsWorkerPort } from './worker';

export interface JobsService {
  /** What an authenticated device may do: submit, steer, stop, retry, read. */
  user(auth: DeviceAuth): JobsUserPort;
  /** The server's job runner. Leases are fenced in the database, so two runners cannot both commit a step. */
  worker(): JobsWorkerPort;
  /** Server-internal durable run lifecycle (live turns & parallel subagent workers). Optional on minimal test mocks. */
  runtime?(): JobsRuntimePort;
}

export function createJobs(db: Db, assertAuth: (auth: DeviceAuth) => void, outputs: JobOutputStore | undefined): JobsService {
  const users = jobsUserPort(db);
  const worker = jobsWorkerPort(db, outputs);
  const runtime = jobsRuntimePort(db);
  return {
    user: (auth) => {
      assertAuth(auth);
      return users;
    },
    worker: () => worker,
    runtime: () => runtime,
  };
}

export { serializeJobView } from './view';
export type { JobWire } from './view';
