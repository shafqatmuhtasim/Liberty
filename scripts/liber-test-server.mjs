/** Run the built PWA with a disposable database, offline companion, and no operator accounts. */
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ensureCluster, ensureDatabase, pgBin, stopCluster } from '../apps/server/src/pg-local.ts';

const project = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';

async function loopbackPort() {
  const server = createServer().listen(0, host);
  await once(server, 'listening');
  const port = server.address().port;
  server.close();
  await once(server, 'close');
  return port;
}

function testEnvironment(root, databaseUrl, port, runner) {
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'COMSPEC', 'LANG', 'TZ']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const settings = join(root, 'settings.json');
  const first = !existsSync(settings);
  if (first) writeFileSync(settings, JSON.stringify({ ai: { provider: 'local', agyAcp: { enabled: false } } }));
  return { ...env, HOME: root, USERPROFILE: root, LOCALAPPDATA: root, TEMP: root, TMP: root, TMPDIR: root,
    HOST: host, PORT: String(port), DATABASE_URL: databaseUrl, LIBERTY_SETTINGS_PATH: settings,
    LIBERTY_SEED_DEMO: first ? '1' : '0', LIBERTY_JOBS_RUN: runner ? '1' : '0',
    LIBERTY_PUSH_PATH: join(root, 'push.json'), LIBERTY_SCHEDULER_MS: '0' };
}

async function launch(root, databaseUrl, port, runner = true) {
  const child = spawn(process.execPath, ['--import', './apps/server/node_modules/tsx/dist/loader.mjs', 'apps/server/src/index.ts'], {
    cwd: project, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: testEnvironment(root, databaseUrl, port, runner),
  });
  let output = '';
  const ready = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`Test server exited (${code}) ${output.slice(-1500)}`)));
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes(`listening on http://${host}:${port}/api/v1`)) resolve();
    });
    child.stderr.on('data', chunk => { output += chunk; });
  });
  const timer = setTimeout(() => child.kill(), 90_000);
  try {
    await ready;
    return child;
  } finally {
    clearTimeout(timer);
  }
}

function removeTestDirectory(base, root, cluster) {
  const target = realpathSync(root);
  if (dirname(target) !== base || !/^liber-web-test-[A-Za-z0-9]{6}$/.test(basename(target)) || existsSync(join(cluster.dataDir, 'postmaster.pid'))) {
    throw new Error('Test directory was not safe to remove.');
  }
  rmSync(target, { recursive: true, force: true, maxRetries: 3 });
}

async function terminate(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}

async function restoreBackup(root, cluster, original) {
  const execute = promisify(execFile);
  const dump = join(root, 'liber.dump');
  await execute(pgBin('pg_dump'), ['--format=custom', '--file', dump, original], { windowsHide: true });
  const target = await ensureDatabase(cluster, 'liber_restored');
  await execute(pgBin('pg_restore'), ['--exit-on-error', '--dbname', target, dump], { windowsHide: true });
  return target;
}

export async function withTestDatabase(name, run) {
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'liber-web-test-'));
  const cluster = { dataDir: join(root, 'pg'), port: await loopbackPort() };
  try {
    await ensureCluster(cluster, { fast: true });
    const url = await ensureDatabase(cluster, name);
    return await run({ root, url, cluster });
  } finally {
    await stopCluster(cluster);
    removeTestDirectory(base, root, cluster);
  }
}

export async function withLiberServer(run, { runner = true } = {}) {
  if (!existsSync(join(project, 'apps/web/dist/index.html'))) throw new Error('Run pnpm build:web first.');
  return withTestDatabase('liber_web_test', async ({ root, url, cluster }) => {
    const port = await loopbackPort();
    let child = await launch(root, url, port, runner);
    try {
      const restart = async ({ restore = false } = {}) => {
        await terminate(child);
        const database = restore ? await restoreBackup(root, cluster, url) : url;
        child = await launch(root, database, port);
      };
      return await run(`http://${host}:${port}`, { restart });
    } finally {
      await terminate(child);
    }
  });
}
