import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const desktopDir = join(root, 'desktop');

function findGo() {
  const candidates = [
    process.env['GO_BIN'],
    join(process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'Programs', 'go', 'bin', 'go.exe'),
    'go',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'go' || existsSync(bin)) return bin;
  }
  throw new Error('Go toolchain not found. Install Go 1.24+ or set GO_BIN.');
}

const go = findGo();
const env = { ...process.env, CGO_ENABLED: '0' };

function run(args) {
  const res = spawnSync(go, args, { cwd: desktopDir, env, stdio: 'inherit' });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

run(['run', './cmd/mkico', '-ico', join(root, 'assets', 'brand', 'exports', 'liberty.ico'), '-out', './cmd/liberty-shell/app/resource_windows_amd64.syso']);
run(['test', './...']);
run(['build', '-ldflags', '-H=windowsgui -s -w', '-o', join(root, 'Liberty.exe'), './cmd/liberty-shell/app']);
copyFileSync(join(root, 'Liberty.exe'), join(desktopDir, 'bin', 'Liberty.exe'));
run(['build', '-ldflags', '-s -w', '-o', './bin/liberty-guard.exe', './cmd/liberty-guard']);
run(['build', '-ldflags', '-s -w', '-o', './bin/liberty-hook.exe', './cmd/liberty-hook']);
run(['build', '-ldflags', '-s -w', '-o', './bin/liberty-shell.exe', './cmd/liberty-shell']);

console.log('Built Liberty.exe, liberty-guard.exe, liberty-hook.exe, and liberty-shell.exe.');
