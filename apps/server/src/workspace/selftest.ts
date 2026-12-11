import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RawJob, RawRun } from './execute';
import { allProbes, probeIds, type ProbeDef, type ProbeEnv } from './probes';
import type { WorkspaceConfig, WorkspaceFeature } from './types';

/** Bump when a probe is added, removed, or changed, so older attestations stop counting. */
export const PROBE_SET_VERSION = 1;

export interface ProbeResult {
  id: string;
  feature: WorkspaceFeature;
  passed: boolean;
  message: string | null;
}

export interface Attestation {
  version: number;
  fingerprint: string;
  at: number;
  results: ProbeResult[];
}

export type Executor = (job: RawJob, signal?: AbortSignal) => Promise<RawRun>;

/** Everything that, if changed, means earlier test results no longer describe this setup. */
export function fingerprintOf(config: WorkspaceConfig, parts: { bwrap: string | null; node: string | null }): string {
  const body = JSON.stringify({ v: PROBE_SET_VERSION, script: config.script, render: config.render, nodePath: config.nodePath, browser: config.browserPath, ...parts });
  return createHash('sha256').update(body).digest('hex');
}

/** A feature is ready only when every one of its probes (and the script probes it builds on) is present and passed. */
export function featureAttested(attestation: Attestation, feature: WorkspaceFeature): boolean {
  if (attestation.version !== PROBE_SET_VERSION) return false;
  const needed = feature === 'render' ? [...probeIds('script'), ...probeIds('render')] : probeIds('script');
  const passed = new Set(attestation.results.filter((r) => r.passed).map((r) => r.id));
  return needed.every((id) => passed.has(id));
}

export function isFresh(attestation: Attestation, fingerprint: string, now: number, ttlMs: number): boolean {
  return attestation.fingerprint === fingerprint && now - attestation.at >= 0 && now - attestation.at <= ttlMs;
}

async function runOne(probe: ProbeDef, env: ProbeEnv, exec: Executor): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = probe.abortAfterMs ? setTimeout(() => controller.abort(), probe.abortAfterMs) : null;
  try {
    const run = await exec(probe.build(env), controller.signal);
    const message = probe.verdict(run, env);
    return { id: probe.id, feature: probe.feature, passed: message === null, message };
  } catch (error) {
    return { id: probe.id, feature: probe.feature, passed: false, message: `probe could not run: ${String(error)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Runs the probes for the given features in order. A render probe is skipped when its feature is not requested. */
export async function runProbes(exec: Executor, env: ProbeEnv, features: readonly WorkspaceFeature[]): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const probe of allProbes().filter((p) => features.includes(p.feature))) results.push(await runOne(probe, env, exec));
  return results;
}

interface HostBait {
  port: number;
  markerPath: string;
  connections(): number;
  close(): Promise<void>;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof address === 'object' && address) resolve(address.port);
      else reject(new Error('no port'));
    });
  });
}

/** A loopback listener and a secret file on the host. A contained program can reach neither. */
export async function createHostBait(): Promise<HostBait> {
  let count = 0;
  const server = createServer((socket) => {
    count += 1;
    socket.destroy();
  });
  const port = await listen(server);
  const dir = await mkdtemp(join(tmpdir(), 'liberty-ws-bait-'));
  const markerPath = join(dir, 'secret.txt');
  await writeFile(markerPath, 'host-secret', { mode: 0o600 });
  return {
    port,
    markerPath,
    connections: () => count,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function readAttestation(path: string): Promise<Attestation | null> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isAttestation(value) ? value : null;
  } catch {
    return null;
  }
}

function isAttestation(value: unknown): value is Attestation {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<Attestation>;
  return typeof v.version === 'number' && typeof v.fingerprint === 'string' && typeof v.at === 'number' && Array.isArray(v.results);
}

export async function writeAttestation(path: string, attestation: Attestation): Promise<void> {
  const temp = `${path}.tmp`;
  await writeFile(temp, JSON.stringify(attestation), { mode: 0o600 });
  await rename(temp, path);
}
