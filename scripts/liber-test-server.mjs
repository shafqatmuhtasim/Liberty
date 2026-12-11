/** Run the built PWA with a disposable database, offline companion, and no operator accounts. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCluster, ensureDatabase, stopCluster } from '../apps/server/src/pg-local.ts';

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

function testEnvironment(root, databaseUrl, port) {
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'COMSPEC', 'LANG', 'TZ']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const settings = join(root, 'settings.json');
  writeFileSync(settings, JSON.stringify({ ai: { provider: 'local', agyAcp: { enabled: false } } }));
  return { ...env, HOME: root, USERPROFILE: root, LOCALAPPDATA: root, TEMP: root, TMP: root, TMPDIR: root,
    HOST: host, PORT: String(port), DATABASE_URL: databaseUrl, LIBERTY_SETTINGS_PATH: settings,
    LIBERTY_SEED_DEMO: '1', LIBERTY_PUSH_PATH: join(root, 'push.json'), LIBERTY_SCHEDULER_MS: '0' };
}

async function launch(root, databaseUrl, port) {
  const child = spawn(process.execPath, ['--import', './apps/server/node_modules/tsx/dist/loader.mjs', 'apps/server/src/index.ts'], {
    cwd: project, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: testEnvironment(root, databaseUrl, port),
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

export async function withLiberServer(run) {
  if (!existsSync(join(project, 'apps/web/dist/index.html'))) throw new Error('Run pnpm build:web first.');
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'liber-web-test-'));
  const cluster = { dataDir: join(root, 'pg'), port: await loopbackPort() };
  let child;
  try {
    await ensureCluster(cluster, { fast: true });
    const url = await ensureDatabase(cluster, 'liber_web_test');
    const port = await loopbackPort();
    child = await launch(root, url, port);
    return await run(`http://${host}:${port}`);
  } finally {
    if (child && child.exitCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
    await stopCluster(cluster);
    removeTestDirectory(base, root, cluster);
  }
}
