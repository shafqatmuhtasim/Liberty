import type { HostTools, LaunchPlan, ProcessLimits } from './argv';
import { buildLaunch, LAUNCHER_ENV } from './argv';
import { collectOutputs, createRunDir, outputGuard, stageInputs, stagePage, stageScript, type RunDir } from './layout';
import type { RunOutcome, RunSpec, Spawner } from './process';
import type { OutputFile, RenderLimits, ScriptLimits, WorkspaceResult } from './types';
import type { ValidInput } from './validate';

export interface ExecContext {
  root: string;
  spawner: Spawner;
  tools: HostTools;
  nodePath: string;
  browserPath: string | null;
}

export interface ScriptJob {
  kind: 'script';
  script: Buffer;
  inputs: readonly ValidInput[];
  limits: ScriptLimits;
  /** Production always runs with the Node permission model on. The self-test turns it off to test the sandbox alone. */
  nodePermission: boolean;
  /** The self-test collects outputs even from a failed run so it can inspect them. */
  collectAlways?: boolean;
}

export interface RenderJob {
  kind: 'render';
  html: Buffer;
  limits: RenderLimits;
}

export type RawJob = ScriptJob | RenderJob;

export interface RawRun {
  outcome: RunOutcome;
  /** Null unless a script run finished cleanly (or the self-test asked for outputs regardless). */
  collected: WorkspaceResult<OutputFile[]> | null;
}

function processLimits(job: RawJob): ProcessLimits {
  const { limits } = job;
  const maxFileBytes = job.kind === 'script' ? job.limits.maxFileBytes : job.limits.tmpBytes;
  return {
    cpuSeconds: limits.cpuSeconds,
    memoryBytes: limits.memoryBytes,
    maxProcesses: limits.maxProcesses,
    maxOpenFiles: limits.maxOpenFiles,
    maxFileBytes,
    tmpBytes: limits.tmpBytes,
  };
}

function planFor(ctx: ExecContext, dir: RunDir, job: RawJob): LaunchPlan {
  const dirs = { inDir: dir.inDir, outDir: dir.outDir, scriptDir: dir.scriptDir };
  const limits = processLimits(job);
  if (job.kind === 'script') return { tools: ctx.tools, dirs, limits, program: { kind: 'script', hostNode: ctx.nodePath, nodePermission: job.nodePermission } };
  if (!ctx.browserPath) throw new Error('no browser is configured');
  return { tools: ctx.tools, dirs, limits, program: { kind: 'render', hostBrowser: ctx.browserPath, settleMs: job.limits.settleMs } };
}

async function stage(dir: RunDir, job: RawJob): Promise<void> {
  if (job.kind === 'script') {
    await stageScript(dir, job.script);
    await stageInputs(dir, job.inputs);
  } else {
    await stagePage(dir, job.html);
  }
}

function specFor(ctx: ExecContext, dir: RunDir, job: RawJob, signal: AbortSignal | undefined): RunSpec {
  const launch = buildLaunch(planFor(ctx, dir, job));
  const base = { command: launch.command, args: launch.args, env: LAUNCHER_ENV, wallMs: job.limits.wallMs, signal };
  if (job.kind === 'script') {
    return { ...base, maxStdoutBytes: job.limits.maxLogBytes, maxStderrBytes: job.limits.maxLogBytes, guard: outputGuard(dir.outDir, job.limits) };
  }
  return { ...base, maxStdoutBytes: job.limits.maxDomBytes, maxStderrBytes: job.limits.maxLogBytes };
}

function shouldCollect(job: RawJob, outcome: RunOutcome): boolean {
  if (job.kind !== 'script') return false;
  if (job.collectAlways) return true;
  return outcome.reason === 'exit' && outcome.exitCode === 0 && outcome.signal === null;
}

/**
 * Stages one run, launches it inside the sandbox, and collects what it left. Does not check readiness: callers decide
 * whether this host has been attested. The run directory is always removed afterwards.
 */
export async function executeRaw(ctx: ExecContext, job: RawJob, signal?: AbortSignal): Promise<RawRun> {
  const dir = await createRunDir(ctx.root);
  try {
    await stage(dir, job);
    const outcome = await ctx.spawner(specFor(ctx, dir, job, signal));
    const collected = shouldCollect(job, outcome) && job.kind === 'script' ? await collectOutputs(dir.outDir, job.limits) : null;
    return { outcome, collected };
  } finally {
    await dir.cleanup();
  }
}
