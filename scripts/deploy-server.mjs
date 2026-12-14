// Ships the committed code (plus a fresh web build) to a Liberty server over SSH and restarts it.
// Usage: node scripts/deploy-server.mjs ubuntu@<server>   (or set LIBERTY_DEPLOY_HOST)
// The SSH key defaults to ~/.ssh/liberty.pem; override with LIBERTY_DEPLOY_KEY.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const host = process.argv[2] ?? process.env['LIBERTY_DEPLOY_HOST'];
const key = process.env['LIBERTY_DEPLOY_KEY'] ?? join(homedir(), '.ssh', 'liberty.pem');
if (!host) throw new Error('Pass the server as an argument (ubuntu@<server>) or set LIBERTY_DEPLOY_HOST.');
if (!existsSync(key)) throw new Error(`SSH key not found at ${key}`);

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' && cmd === 'pnpm', ...options });
  if (res.status !== 0) process.exit(res.status ?? 1);
  return res;
}
const out = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8' }).stdout.trim();

const sha = out('git', ['rev-parse', '--short', 'HEAD']);
if (out('git', ['status', '--porcelain', '--untracked-files=no'])) {
  console.warn('Uncommitted changes are not deployed: only the last commit ships.');
}

run('pnpm', ['build:web']);

const work = mkdtempSync(join(tmpdir(), 'liberty-deploy-'));
const bundle = join(work, 'release.tar');
run('git', ['archive', '--format=tar', '-o', bundle, 'HEAD']);
// Relative paths only: Git Bash's tar misreads "E:\..." as a remote host.
cpSync(join(root, 'apps', 'web', 'dist'), join(work, 'apps', 'web', 'dist'), { recursive: true });
run('tar', ['-rf', 'release.tar', 'apps/web/dist'], { cwd: work });

const ssh = ['-i', key, '-o', 'StrictHostKeyChecking=accept-new', host];
const release = `/home/liberty/app/releases/${sha}`;
run('scp', ['-i', key, '-o', 'StrictHostKeyChecking=accept-new', '-C', bundle, `${host}:/tmp/liberty-release.tar`]);
rmSync(work, { recursive: true, force: true });

const remote = `set -e
sudo install -d -o liberty -g liberty /home/liberty/app/releases
sudo rm -rf ${release}
sudo install -d -o liberty -g liberty ${release}
sudo -u liberty tar -xf /tmp/liberty-release.tar -C ${release}
rm -f /tmp/liberty-release.tar
sudo bash ${release}/deploy/server/provision.sh
sudo -u liberty -H bash -c "cd ${release} && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile --filter @liberty/server... --reporter=append-only 2>&1 | tail -3"
if [ "\${LIBERTY_SKIP_BROWSER:-0}" != "1" ] && ! find /home/liberty/.cache/ms-playwright -maxdepth 1 -name 'chromium*' -print -quit 2>/dev/null | grep -q .; then
  sudo -u liberty -H bash -c "cd ${release} && PLAYWRIGHT_BROWSERS_PATH=/home/liberty/.cache/ms-playwright ./apps/server/node_modules/.bin/playwright-core install chromium 2>&1 | tail -3 || true"
fi
sudo -u liberty ln -sfn ${release} /home/liberty/app/current
sudo systemctl restart liberty
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:4180/api/v1/health >/dev/null 2>&1; then echo "Liberty ${sha} is up"; break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:4180/api/v1/health >/dev/null || { sudo journalctl -u liberty -n 40 --no-pager; exit 1; }
sudo bash -c 'ls -1dt /home/liberty/app/releases/* | tail -n +4 | xargs -r rm -rf'`;
run('ssh', [...ssh, remote]);
