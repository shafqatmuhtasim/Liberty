import type { HostTools } from './argv';
import { LAUNCHER_ENV } from './argv';
import type { Spawner } from './process';
import type { WorkspaceConfig } from './types';

/** Fixed locations only: no PATH search, so which binary runs is never ambient. */
export const BWRAP_CANDIDATES = ['/usr/bin/bwrap', '/usr/local/bin/bwrap'] as const;
/** Must live under /usr so the same file is visible inside the sandbox. */
export const PRLIMIT_CANDIDATES = ['/usr/bin/prlimit'] as const;

const MIN_BWRAP: Version = [0, 8, 0];
const MIN_NODE_MAJOR = 24;
const PROBE_WALL_MS = 5_000;

type Version = [number, number, number];

export interface HostDeps {
  platform: NodeJS.Platform;
  uid: number | null;
  exists(path: string): Promise<boolean>;
  spawn: Spawner;
}

export interface HostProbe {
  /** True when scripts could run, pending the self-test. */
  ok: boolean;
  reasons: string[];
  tools: HostTools | null;
  bwrapVersion: string | null;
  nodeVersion: string | null;
  /** Null when no browser is configured or it is usable; otherwise why rendering is unavailable. */
  browserReason: string | null;
}

export function parseVersion(text: string): Version | null {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)] : null;
}

export function atLeast(found: Version, wanted: Version): boolean {
  for (let i = 0; i < 3; i += 1) {
    if (found[i]! !== wanted[i]!) return found[i]! > wanted[i]!;
  }
  return true;
}

async function firstExisting(candidates: readonly string[], exists: HostDeps['exists']): Promise<string | null> {
  for (const path of candidates) if (await exists(path)) return path;
  return null;
}

async function versionOf(spawn: Spawner, command: string): Promise<string | null> {
  const run = await spawn({
    command,
    args: ['--version'],
    env: LAUNCHER_ENV,
    wallMs: PROBE_WALL_MS,
    maxStdoutBytes: 4096,
    maxStderrBytes: 4096,
  });
  return run.reason === 'exit' && run.exitCode === 0 ? run.stdout.toString('utf8').trim() : null;
}

async function probeTools(deps: HostDeps, reasons: string[]): Promise<{ tools: HostTools | null; version: string | null }> {
  const bwrap = await firstExisting(BWRAP_CANDIDATES, deps.exists);
  const prlimit = await firstExisting(PRLIMIT_CANDIDATES, deps.exists);
  if (!bwrap) reasons.push('bubblewrap (bwrap) is not installed');
  if (!prlimit) reasons.push('prlimit (util-linux) is not installed');
  if (!bwrap || !prlimit) return { tools: null, version: null };
  const text = await versionOf(deps.spawn, bwrap);
  const parsed = text ? parseVersion(text) : null;
  if (!parsed || !atLeast(parsed, MIN_BWRAP)) {
    reasons.push(`bubblewrap ${MIN_BWRAP.join('.')} or newer is required`);
    return { tools: null, version: text };
  }
  return { tools: { bwrap, prlimit }, version: text };
}

async function probeNode(config: WorkspaceConfig, deps: HostDeps, reasons: string[]): Promise<string | null> {
  if (!(await deps.exists(config.nodePath))) {
    reasons.push('the configured Node runtime does not exist');
    return null;
  }
  const text = await versionOf(deps.spawn, config.nodePath);
  const parsed = text ? parseVersion(text) : null;
  if (!parsed || parsed[0] < MIN_NODE_MAJOR) reasons.push(`Node ${MIN_NODE_MAJOR} or newer is required for the permission model`);
  return text;
}

async function probeBrowser(config: WorkspaceConfig, deps: HostDeps): Promise<string | null> {
  if (!config.browserPath) return 'no browser is configured';
  return (await deps.exists(config.browserPath)) ? null : 'the configured browser does not exist';
}

function platformReasons(deps: HostDeps): string[] {
  const reasons: string[] = [];
  if (deps.platform !== 'linux') reasons.push('the sandbox needs Linux');
  if (deps.uid === 0) reasons.push('the server must not run as root');
  return reasons;
}

/** Looks at the host without changing it. Never installs or starts anything beyond `--version` calls. */
export async function probeHost(config: WorkspaceConfig, deps: HostDeps): Promise<HostProbe> {
  const reasons = platformReasons(deps);
  if (reasons.length > 0) return { ok: false, reasons, tools: null, bwrapVersion: null, nodeVersion: null, browserReason: 'the host is unavailable' };
  const { tools, version } = await probeTools(deps, reasons);
  const nodeVersion = await probeNode(config, deps, reasons);
  const browserReason = await probeBrowser(config, deps);
  return { ok: reasons.length === 0, reasons, tools, bwrapVersion: version, nodeVersion, browserReason };
}
