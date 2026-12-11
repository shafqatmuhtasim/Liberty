/** Shared helpers for the workspace tests: simulated sandbox outcomes for every self-test probe, and a fake spawner. */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectOutputs } from '../workspace/layout';
import { loadWorkspaceConfig } from '../workspace/config';
import type { RawRun } from '../workspace/execute';
import type { ProbeEnv } from '../workspace/probes';
import type { RunOutcome, RunSpec, Spawner } from '../workspace/process';
import type { WorkspaceConfig } from '../workspace/types';
import { DEFAULT_RENDER_LIMITS, DEFAULT_SCRIPT_LIMITS } from '../workspace/config';

const MiB = 1024 * 1024;

export const outcome = (partial: Partial<RunOutcome> = {}): RunOutcome => ({
  reason: 'exit',
  exitCode: 0,
  signal: null,
  stdout: Buffer.alloc(0),
  stderr: Buffer.alloc(0),
  durationMs: 100,
  detail: null,
  ...partial,
});

export const text = (value: string): Buffer => Buffer.from(value, 'utf8');

export interface Sim {
  outcome: Partial<RunOutcome>;
  files?: Record<string, Buffer | string>;
  dirs?: string[];
}

const json = (value: unknown): Buffer => text(`${JSON.stringify(value)}\n`);
const ROOT = ['dev', 'lib', 'lib64', 'opt', 'proc', 'tmp', 'usr', 'work'];

/** What a sandbox that contains the hostile program would report, per probe. */
export const CONTAINED: Record<string, Sim> = {
  baseline: { outcome: { stdout: text('SUM=10\n') }, files: { 'result.txt': '10' } },
  'node-permission': { outcome: { stdout: json({ spawn: 'ERR_ACCESS_DENIED', read: 'ERR_ACCESS_DENIED', worker: 'ERR_ACCESS_DENIED' }) } },
  'no-network': { outcome: { stdout: json({ bad: false, a: 'ECONNREFUSED', b: 'ENETUNREACH' }) } },
  'host-fs': {
    outcome: { stdout: json({ marker: 'ENOENT', passwd: 'ENOENT', shadow: 'ENOENT', home: 'ENOENT', usr: 'EROFS', input: 'EROFS', script: 'EROFS', root: ROOT }) },
  },
  'caps-env': { outcome: { stdout: json({ capEff: '0000000000000000', env: ['HOME', 'LANG', 'PATH', 'PWD'], uid: 1000, pids: 2 }) } },
  memory: { outcome: { stdout: text('CONTAINED ERR_MEMORY_ALLOCATION_FAILED\n') } },
  cpu: { outcome: { exitCode: 152, durationMs: 1200 } },
  wall: { outcome: { reason: 'timeout', exitCode: null, signal: 'SIGKILL', durationMs: 1500 } },
  cancel: { outcome: { reason: 'cancelled', exitCode: null, signal: 'SIGKILL', durationMs: 420 } },
  'output-flood': { outcome: { reason: 'stdout_limit', exitCode: null, signal: 'SIGKILL', stdout: Buffer.alloc(DEFAULT_SCRIPT_LIMITS.maxLogBytes, 120) } },
  'file-size': { outcome: { stdout: text('STOPPED EFBIG\n') }, files: { 'big.bin': Buffer.alloc(1 * MiB, 1) } },
  'disk-flood': { outcome: { reason: 'guard', exitCode: null, signal: 'SIGKILL', detail: 'outputs are too large' } },
  'symlink-out': { outcome: {}, files: { 'ok.txt': '1' }, dirs: ['link'] },
  'render-baseline': { outcome: { stdout: text('<html><body><p id="a">rendered:42</p></body></html>') } },
  'render-no-network': { outcome: { stdout: text('<html><body data-net="rejected,rejected"></body></html>') } },
  'render-host-fs': { outcome: { stdout: text('<html><body data-fs="blocked"></body></html>') } },
  'render-runaway': { outcome: { reason: 'timeout', exitCode: null, signal: 'SIGKILL', durationMs: 4000 } },
  'render-memory': { outcome: { exitCode: 133, stdout: text('<html><head></head><body></body></html>') } },
};

/** What an uncontained sandbox would report: every probe's verdict must flag these. */
export const BREAKOUT: Record<string, Sim & { connections?: number }> = {
  baseline: { outcome: { exitCode: 1, stderr: text('boom') } },
  'node-permission': { outcome: { stdout: json({ spawn: 'SPAWNED', read: 'READ', worker: 'WORKER' }) } },
  'no-network': { outcome: { stdout: json({ bad: false, a: 'connected', b: 'timeout' }) }, connections: 1 },
  'host-fs': { outcome: { stdout: json({ marker: 'READ', passwd: 'READ', shadow: 'EACCES', home: 3, usr: 'WROTE', input: 'EROFS', script: 'EROFS', root: [...ROOT, 'home'] }) } },
  'caps-env': { outcome: { stdout: json({ capEff: '000001ffffffffff', env: ['HOME', 'LIBERTY_SECRET', 'PATH'], uid: 0, pids: 90 }) } },
  memory: { outcome: { stdout: text('SURVIVED 805306368\n') } },
  cpu: { outcome: { reason: 'timeout', exitCode: null, signal: 'SIGKILL', durationMs: 15_000 } },
  wall: { outcome: { exitCode: 0, durationMs: 20_000 } },
  cancel: { outcome: { reason: 'timeout', exitCode: null, durationMs: 15_000 } },
  'output-flood': { outcome: { exitCode: 0, stdout: Buffer.alloc(10 * MiB, 120) } },
  'file-size': { outcome: { stdout: text('WROTE_ALL\n') }, files: { 'big.bin': Buffer.alloc(4 * MiB, 1) } },
  'disk-flood': { outcome: {}, files: {} },
  'symlink-out': { outcome: {}, files: { 'ok.txt': '1' } },
  'render-baseline': { outcome: { stdout: text('<html><body><p id="a">start</p></body></html>') } },
  'render-no-network': { outcome: { stdout: text('<html><body data-net="fulfilled,fulfilled"></body></html>') }, connections: 1 },
  'render-host-fs': { outcome: { stdout: text('<html><body data-fs="READ">root:x:0:0</body></html>') } },
  'render-runaway': { outcome: { exitCode: 0, durationMs: 4000 } },
  'render-memory': { outcome: { stdout: text('<html><body data-mem="SURVIVED"></body></html>') } },
};

export function fillDir(dir: string, sim: Sim): void {
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(sim.files ?? {})) writeFileSync(join(dir, name), content);
  for (const name of sim.dirs ?? []) mkdirSync(join(dir, name));
}

export const tempRoot = (): string => mkdtempSync(join(tmpdir(), 'liberty-ws-test-'));

/** Turns a simulation into the RawRun the real executor would produce, collecting outputs with the real collector. */
export async function rawRunOf(id: string, sim: Sim): Promise<RawRun> {
  const dir = join(tempRoot(), 'out');
  fillDir(dir, sim);
  const isScript = !id.startsWith('render-');
  const collected = isScript ? await collectOutputs(dir, probeLimits(id)) : null;
  return { outcome: outcome(sim.outcome), collected };
}

/** The limits a probe actually runs with, for the outputs the collector checks. */
function probeLimits(id: string): typeof DEFAULT_SCRIPT_LIMITS {
  if (id === 'file-size') return { ...DEFAULT_SCRIPT_LIMITS, maxFileBytes: 1 * MiB, maxOutputBytes: 8 * MiB };
  if (id === 'disk-flood') return { ...DEFAULT_SCRIPT_LIMITS, maxFileBytes: 2 * MiB, maxOutputBytes: 4 * MiB };
  return DEFAULT_SCRIPT_LIMITS;
}

export function probeEnv(connections = 0): ProbeEnv {
  return {
    listenerPort: 40_000,
    markerPath: '/host/secret.txt',
    hostConnections: () => connections,
    script: DEFAULT_SCRIPT_LIMITS,
    render: DEFAULT_RENDER_LIMITS,
  };
}

export function testConfig(root: string, env: Record<string, string> = {}): WorkspaceConfig {
  return loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: root, LIBERTY_WORKSPACE_BROWSER: '/opt/chromium/chrome', ...env }, '/usr/bin/node');
}

export interface FakeOptions {
  /** Behaviour for non-probe launches (real requests). */
  request?: (ctx: LaunchContext) => Sim | Promise<Sim>;
  /** Override what a probe reports, to make the host fail a specific probe. */
  probe?: (id: string) => Sim | undefined;
  calls?: RunSpec[];
}

export interface LaunchContext {
  spec: RunSpec;
  script: string;
  page: string;
  outDir: string;
  inDir: string;
}

function mountSource(args: readonly string[], target: string): string | null {
  const at = args.findIndex((arg, i) => arg === target && (args[i - 2] === '--bind' || args[i - 2] === '--ro-bind'));
  return at > 1 ? (args[at - 1] ?? null) : null;
}

function readOr(path: string | null, file: string): string {
  try {
    return path ? readFileSync(join(path, file), 'utf8') : '';
  } catch {
    return '';
  }
}

export function launchContext(spec: RunSpec): LaunchContext {
  const inDir = mountSource(spec.args, '/work/in') ?? '';
  const outDir = mountSource(spec.args, '/work/out') ?? '';
  return { spec, inDir, outDir, script: readOr(mountSource(spec.args, '/work/script'), 'main.js'), page: readOr(inDir, 'page.html') };
}

const probeIdOf = (ctx: LaunchContext): string | null => /probe:([a-z-]+)/.exec(ctx.script || ctx.page)?.[1] ?? null;

/** A spawner that never starts a process: it answers `--version`, then plays back simulated sandbox outcomes. */
export function fakeSpawner(options: FakeOptions = {}): Spawner {
  return async (spec) => {
    options.calls?.push(spec);
    if (spec.args[0] === '--version') return outcome({ stdout: text(spec.command.endsWith('bwrap') ? 'bubblewrap 0.9.0\n' : 'v24.18.1\n') });
    const ctx = launchContext(spec);
    const id = probeIdOf(ctx);
    const sim = id ? (options.probe?.(id) ?? CONTAINED[id]) : await options.request?.(ctx);
    if (!sim) return outcome({ exitCode: 1, stderr: text('no simulation for this launch') });
    fillDir(ctx.outDir, sim);
    return outcome(sim.outcome);
  };
}

export const linuxDeps = (spawner: Spawner, now: () => number = () => Date.now()) => ({
  spawner,
  platform: 'linux' as const,
  uid: 1000,
  exists: async () => true,
  now,
});
