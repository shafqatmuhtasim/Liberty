/** A throwaway PG18 cluster in the OS temp dir: trust auth, a free loopback port, torn down after the run. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { ensureCluster, ensureDatabase, stopCluster } from '../pg-local';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port'))));
    });
  });

export default async function setup(project: TestProject) {
  const root = mkdtempSync(join(tmpdir(), 'liberty-server-pg18-'));
  const cluster = { dataDir: join(root, 'data'), port: await freePort() };
  await ensureCluster(cluster, { fast: true });
  project.provide('databaseUrl', await ensureDatabase(cluster, 'liberty_server_test'));
  return async () => {
    await stopCluster(cluster);
    rmSync(root, { recursive: true, force: true });
  };
}
