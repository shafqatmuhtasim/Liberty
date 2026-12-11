import type { Db } from '../db/pool';
import type { JobOutputStore, JobsUserPort, JobsWorkerPort } from '../job-ports';
import type { DeviceAuth } from '../ports';
import { jobsUserPort } from './user';
import { jobsWorkerPort } from './worker';

export interface JobsService {
  /** What an authenticated device may do: submit, steer, stop, retry, read. */
  user(auth: DeviceAuth): JobsUserPort;
  /** The server's job runner. Leases are fenced in the database, so two runners cannot both commit a step. */
  worker(): JobsWorkerPort;
}

export function createJobs(db: Db, assertAuth: (auth: DeviceAuth) => void, outputs: JobOutputStore | undefined): JobsService {
  const users = jobsUserPort(db);
  const worker = jobsWorkerPort(db, outputs);
  return {
    user: (auth) => {
      assertAuth(auth);
      return users;
    },
    worker: () => worker,
  };
}

export { serializeJobView } from './view';
export type { JobWire } from './view';
