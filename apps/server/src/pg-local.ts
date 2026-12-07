/**
 * A PostgreSQL 18 cluster owned by this machine's dev loop: trust auth on loopback, so the server
 * boots in one command with no password. Shared by `pnpm dev:server` and the server's tests.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export function pgBin(name: string): string {
  const dir = process.env['PG_BIN'] ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
  const path = join(dir, process.platform === 'win32' ? `${name}.exe` : name);
  if (!existsSync(path)) throw new Error(`PostgreSQL 18 binary not found at ${path}; set PG_BIN`);
  return path;
}

/** pg_ctl's postmaster inherits stdio handles; with pipes attached, the caller would wait forever. */
function detached(file: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${file} ${args[0] ?? ''} exited with ${code}`))));
  });
}

export interface LocalCluster {
  readonly dataDir: string;
  readonly port: number;
}

/** Creates the data dir on first use, then starts the cluster unless it is already running. */
export async function ensureCluster(cluster: LocalCluster, options: { readonly fast?: boolean } = {}): Promise<void> {
  if (!existsSync(join(cluster.dataDir, 'PG_VERSION'))) {
    mkdirSync(cluster.dataDir, { recursive: true });
    await run(pgBin('initdb'), ['-D', cluster.dataDir, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale', ...(options.fast ? ['--no-sync'] : [])], { windowsHide: true });
  }
  const running = await run(pgBin('pg_ctl'), ['status', '-D', cluster.dataDir], { windowsHide: true }).then(
    () => true,
    () => false,
  );
  if (running) return;
  const settings = [`-p ${cluster.port}`, '-c listen_addresses=127.0.0.1', '-c max_connections=100', ...(options.fast ? ['-c fsync=off'] : [])].join(' ');
  await detached(pgBin('pg_ctl'), ['start', '-D', cluster.dataDir, '-l', join(cluster.dataDir, 'server.log'), '-w', '-t', '60', '-o', settings]);
}

export async function ensureDatabase(cluster: LocalCluster, name: string): Promise<string> {
  try {
    await run(pgBin('createdb'), ['-h', '127.0.0.1', '-p', String(cluster.port), '-U', 'postgres', name], { windowsHide: true });
  } catch (error) {
    if (!/already exists/.test(String((error as { stderr?: unknown }).stderr ?? error))) throw error;
  }
  return `postgres://postgres@127.0.0.1:${cluster.port}/${name}`;
}

export async function stopCluster(cluster: LocalCluster): Promise<void> {
  await detached(pgBin('pg_ctl'), ['stop', '-D', cluster.dataDir, '-m', 'fast', '-w']).catch(() => undefined);
}
