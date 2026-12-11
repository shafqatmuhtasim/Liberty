import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { executeRaw, type ExecContext, type RawJob, type RawRun } from './execute';
import { probeHost, type HostDeps, type HostProbe } from './host';
import { sweepStale } from './layout';
import { toRenderResult, toScriptResult } from './outcome';
import type { ProbeEnv } from './probes';
import { runBounded, type Spawner } from './process';
import {
  createHostBait,
  featureAttested,
  fingerprintOf,
  isFresh,
  readAttestation,
  runProbes,
  writeAttestation,
  PROBE_SET_VERSION,
  type Attestation,
  type ProbeResult,
} from './selftest';
import type {
  CapabilityReport,
  CapabilityState,
  FeatureStatus,
  RenderOutput,
  RenderRequest,
  RunOptions,
  ScriptOutput,
  ScriptRequest,
  WorkspaceConfig,
  WorkspaceErrorCode,
  WorkspaceFeature,
  WorkspaceResult,
} from './types';
import { fail, ok } from './types';
import { validateRenderRequest, validateScriptRequest } from './validate';

export interface WorkspaceDeps {
  spawner: Spawner;
  platform: NodeJS.Platform;
  uid: number | null;
  exists(path: string): Promise<boolean>;
  now(): number;
}

export interface SelfTestSummary {
  report: CapabilityReport;
  results: ProbeResult[];
}

/** The interface the server mounts. Check `capability()` before offering a feature; every call re-checks it. */
export interface WorkspaceService {
  /** Current view without touching the host. */
  capability(): CapabilityReport;
  /** Looks at the host again and loads the saved self-test result. Safe to call at boot and from health checks. */
  refresh(): Promise<CapabilityReport>;
  /** Runs the hostile-program probes. Operator-triggered: it briefly allocates up to twice the memory limit. */
  selfTest(options?: RunOptions): Promise<WorkspaceResult<SelfTestSummary>>;
  runScript(request: ScriptRequest, options?: RunOptions): Promise<WorkspaceResult<ScriptOutput>>;
  renderPage(request: RenderRequest, options?: RunOptions): Promise<WorkspaceResult<RenderOutput>>;
}

const ATTESTATION_FILE = 'attestation.json';
const STALE_RUN_MS = 60 * 60 * 1000;

const defaultDeps = (): WorkspaceDeps => ({
  spawner: runBounded,
  platform: process.platform,
  uid: typeof process.getuid === 'function' ? process.getuid() : null,
  exists: (path) => access(path).then(() => true, () => false),
  now: () => Date.now(),
});

const GATE_CODE: Record<CapabilityState, WorkspaceErrorCode> = {
  disabled: 'disabled',
  unavailable: 'unavailable',
  untested: 'not_ready',
  ready: 'internal',
};

class Workspace implements WorkspaceService {
  private host: HostProbe | null = null;
  private attestation: Attestation | null = null;
  private checkedAt: number | null = null;
  private busy = false;

  constructor(
    private readonly config: WorkspaceConfig,
    private readonly deps: WorkspaceDeps,
  ) {}

  capability(): CapabilityReport {
    const script = this.status('script');
    const render = this.status('render');
    return { state: script.state, script, render, checkedAt: this.checkedAt === null ? null : new Date(this.checkedAt).toISOString() };
  }

  async refresh(): Promise<CapabilityReport> {
    if (!this.config.enabled || !this.config.root) return this.capability();
    await sweepStale(this.config.root, STALE_RUN_MS, this.deps.now()).catch(() => 0);
    this.host = await probeHost(this.config, this.hostDeps());
    this.attestation = await readAttestation(join(this.config.root, ATTESTATION_FILE));
    this.checkedAt = this.deps.now();
    return this.capability();
  }

  async selfTest(options?: RunOptions): Promise<WorkspaceResult<SelfTestSummary>> {
    if (!this.host) await this.refresh();
    const base = this.baseGate();
    if (!base.ok) return base;
    return this.withSlot(async () => {
      const results = await this.probeAll(base.value, options?.signal);
      return ok({ report: this.capability(), results });
    });
  }

  runScript(request: ScriptRequest, options?: RunOptions): Promise<WorkspaceResult<ScriptOutput>> {
    const gate = this.gate('script');
    if (!gate.ok) return Promise.resolve(gate);
    const valid = validateScriptRequest(request, this.config.script);
    if (!valid.ok) return Promise.resolve(valid);
    const { requestId, script, inputs, limits } = valid.value;
    const job: RawJob = { kind: 'script', script, inputs, limits, nodePermission: true };
    return this.withSlot(async () => toScriptResult(requestId, await executeRaw(gate.value, job, options?.signal)), options);
  }

  renderPage(request: RenderRequest, options?: RunOptions): Promise<WorkspaceResult<RenderOutput>> {
    const gate = this.gate('render');
    if (!gate.ok) return Promise.resolve(gate);
    const valid = validateRenderRequest(request, this.config.render);
    if (!valid.ok) return Promise.resolve(valid);
    const { requestId, html, source, limits } = valid.value;
    const job: RawJob = { kind: 'render', html, limits };
    return this.withSlot(async () => toRenderResult(requestId, source, await executeRaw(gate.value, job, options?.signal)), options);
  }

  private hostDeps(): HostDeps {
    return { platform: this.deps.platform, uid: this.deps.uid, exists: this.deps.exists, spawn: this.deps.spawner };
  }

  private fingerprint(): string | null {
    if (!this.host) return null;
    return fingerprintOf(this.config, { bwrap: this.host.bwrapVersion, node: this.host.nodeVersion });
  }

  /** Why a feature is in its state. Evaluated fresh on every call, so an expired self-test closes the gate. */
  private status(feature: WorkspaceFeature): FeatureStatus {
    const early = this.earlyStatus(feature);
    if (early) return early;
    const { attestation } = this;
    const print = this.fingerprint();
    if (!attestation || !print) return { state: 'untested', reason: 'the self-test has not been run on this host' };
    if (!isFresh(attestation, print, this.deps.now(), this.config.attestationTtlMs)) {
      return { state: 'untested', reason: 'the self-test result is out of date or from a different setup' };
    }
    if (!featureAttested(attestation, feature)) return { state: 'untested', reason: this.firstFailure(attestation, feature) };
    return { state: 'ready', reason: null };
  }

  private earlyStatus(feature: WorkspaceFeature): FeatureStatus | null {
    if (!this.config.enabled) return { state: 'disabled', reason: this.config.problems[0] ?? 'the workspace is not enabled' };
    if (!this.host) return { state: 'untested', reason: 'the host has not been checked yet' };
    if (!this.host.ok) return { state: 'unavailable', reason: this.host.reasons.join('; ') };
    if (feature === 'render' && this.host.browserReason) return { state: 'unavailable', reason: this.host.browserReason };
    return null;
  }

  private firstFailure(attestation: Attestation, feature: WorkspaceFeature): string {
    const failed = attestation.results.find((r) => !r.passed && (r.feature === feature || r.feature === 'script'));
    return failed ? `self-test probe ${failed.id} failed: ${failed.message ?? 'no detail'}` : 'the self-test did not cover every probe';
  }

  private context(): ExecContext | null {
    if (!this.host?.tools || !this.config.root) return null;
    return { root: this.config.root, spawner: this.deps.spawner, tools: this.host.tools, nodePath: this.config.nodePath, browserPath: this.config.browserPath };
  }

  /** The host is usable for running probes; the feature itself need not be attested yet. */
  private baseGate(): WorkspaceResult<ExecContext> {
    const early = this.earlyStatus('script');
    if (early) return fail(GATE_CODE[early.state], early.reason ?? 'the workspace is unavailable');
    const context = this.context();
    return context ? ok(context) : fail('unavailable', 'the workspace is not configured');
  }

  private gate(feature: WorkspaceFeature): WorkspaceResult<ExecContext> {
    const status = this.status(feature);
    if (status.state !== 'ready') return fail(GATE_CODE[status.state], status.reason ?? 'the workspace is not ready');
    const context = this.context();
    return context ? ok(context) : fail('unavailable', 'the workspace is not configured');
  }

  /** One run at a time on a small host: a second caller is told to retry rather than queued. */
  private async withSlot<T>(work: () => Promise<WorkspaceResult<T>>, options?: RunOptions): Promise<WorkspaceResult<T>> {
    if (options?.signal?.aborted) return fail('cancelled', 'the run was cancelled before it started');
    if (this.busy) return fail('busy', 'the workspace is running another request; try again shortly');
    this.busy = true;
    try {
      return await work();
    } catch {
      return fail('internal', 'the workspace failed to run this request');
    } finally {
      this.busy = false;
    }
  }

  private async probeAll(context: ExecContext, signal?: AbortSignal): Promise<ProbeResult[]> {
    const bait = await createHostBait();
    try {
      const env: ProbeEnv = {
        listenerPort: bait.port,
        markerPath: bait.markerPath,
        hostConnections: bait.connections,
        script: this.config.script,
        render: this.config.render,
      };
      const features: WorkspaceFeature[] = this.host?.browserReason ? ['script'] : ['script', 'render'];
      const exec = (job: RawJob, jobSignal?: AbortSignal) => executeRaw(context, job, mergeSignals(signal, jobSignal));
      const results = await runProbes(exec, env, features);
      await this.record(results);
      return results;
    } finally {
      await bait.close();
    }
  }

  private async record(results: ProbeResult[]): Promise<void> {
    const fingerprint = this.fingerprint();
    if (!fingerprint || !this.config.root) return;
    this.attestation = { version: PROBE_SET_VERSION, fingerprint, at: this.deps.now(), results };
    await writeAttestation(join(this.config.root, ATTESTATION_FILE), this.attestation).catch(() => undefined);
  }
}

function mergeSignals(outer: AbortSignal | undefined, inner: AbortSignal | undefined): AbortSignal | undefined {
  if (!outer) return inner;
  return inner ? AbortSignal.any([outer, inner]) : outer;
}

export function createWorkspace(config: WorkspaceConfig, deps: Partial<WorkspaceDeps> = {}): WorkspaceService {
  return new Workspace(config, { ...defaultDeps(), ...deps });
}
