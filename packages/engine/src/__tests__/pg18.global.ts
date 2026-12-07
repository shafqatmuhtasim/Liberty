/**
 * Hermetic PostgreSQL 18: a throwaway cluster in the OS temp dir, trust auth, a random loopback
 * port. Touches no existing database and needs no password. Torn down after the run.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    pgAdminUrl: string;
  }
}

const run = promisify(execFile);
const exe = (name: string) => {
  const dir = process.env.PG_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
  const path = join(dir, process.platform === 'win32' ? `${name}.exe` : name);
  if (!existsSync(path)) throw new Error(`PostgreSQL 18 binary not found at ${path}; set PG_BIN`);
  return path;
};

/** pg_ctl's postmaster inherits stdio handles; with pipes attached, the caller would wait forever. */
const detached = (file: string, args: readonly string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${file} exited with ${code}`))));
  });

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
  const root = mkdtempSync(join(tmpdir(), 'liberty-pg18-'));
  const data = join(root, 'data');
  await run(exe('initdb'), ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale', '--no-sync']);
  const port = await freePort();
  await detached(exe('pg_ctl'), ['-D', data, '-l', join(root, 'pg.log'), '-w', '-t', '60', '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=200`, 'start']);
  const { stdout } = await run(exe('psql'), ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-At', '-c', 'SHOW server_version_num']);
  if (!stdout.trim().startsWith('18')) throw new Error(`expected PostgreSQL 18, got ${stdout.trim()}`);
  project.provide('pgAdminUrl', `postgres://postgres@127.0.0.1:${port}/postgres`);
  return async () => {
    await detached(exe('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop']).catch(() => undefined);
    rmSync(root, { recursive: true, force: true });
  };
}
