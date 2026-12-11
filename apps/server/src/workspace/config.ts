import { isAbsolute } from 'node:path';
import type { RenderLimits, ScriptLimits, WorkspaceConfig } from './types';

const MiB = 1024 * 1024;

export const DEFAULT_SCRIPT_LIMITS: ScriptLimits = {
  wallMs: 20_000,
  cpuSeconds: 15,
  memoryBytes: 384 * MiB,
  maxProcesses: 128,
  maxOpenFiles: 64,
  maxFileBytes: 8 * MiB,
  maxOutputBytes: 16 * MiB,
  maxOutputFiles: 16,
  maxLogBytes: 256 * 1024,
  maxInputFiles: 8,
  maxInputBytes: 8 * MiB,
  maxScriptBytes: 128 * 1024,
  maxCsvLines: 200_000,
  tmpBytes: 32 * MiB,
};

export const DEFAULT_RENDER_LIMITS: RenderLimits = {
  wallMs: 25_000,
  cpuSeconds: 20,
  memoryBytes: 768 * MiB,
  maxProcesses: 256,
  maxOpenFiles: 256,
  settleMs: 3_000,
  maxHtmlBytes: 512 * 1024,
  maxDomBytes: 1 * MiB,
  maxLogBytes: 128 * 1024,
  tmpBytes: 64 * MiB,
};

/** Hard ceilings. Configuration above these is a problem, not a clamp, so the layer fails closed. */
export const CEILINGS = {
  wallMs: 120_000,
  cpuSeconds: 90,
  memoryBytes: 1024 * MiB,
  renderMemoryBytes: 1536 * MiB,
} as const;

interface LimitKey {
  env: string;
  min: number;
  max: number;
  unit: number;
}

function readInt(env: NodeJS.ProcessEnv, key: LimitKey, fallback: number, problems: string[]): number {
  const raw = env[key.env];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  const scaled = value * key.unit;
  if (!Number.isInteger(value) || scaled < key.min || scaled > key.max) {
    problems.push(`${key.env} must be a whole number within ${key.min / key.unit}..${key.max / key.unit}`);
    return fallback;
  }
  return scaled;
}

function readScriptLimits(env: NodeJS.ProcessEnv, problems: string[]): ScriptLimits {
  const d = DEFAULT_SCRIPT_LIMITS;
  return {
    ...d,
    wallMs: readInt(env, { env: 'LIBERTY_WORKSPACE_WALL_MS', min: 1_000, max: CEILINGS.wallMs, unit: 1 }, d.wallMs, problems),
    cpuSeconds: readInt(env, { env: 'LIBERTY_WORKSPACE_CPU_SECONDS', min: 1, max: CEILINGS.cpuSeconds, unit: 1 }, d.cpuSeconds, problems),
    memoryBytes: readInt(env, { env: 'LIBERTY_WORKSPACE_MEMORY_MB', min: 64 * MiB, max: CEILINGS.memoryBytes, unit: MiB }, d.memoryBytes, problems),
  };
}

function readRenderLimits(env: NodeJS.ProcessEnv, problems: string[]): RenderLimits {
  const d = DEFAULT_RENDER_LIMITS;
  return {
    ...d,
    wallMs: readInt(env, { env: 'LIBERTY_WORKSPACE_RENDER_WALL_MS', min: 2_000, max: CEILINGS.wallMs, unit: 1 }, d.wallMs, problems),
    memoryBytes: readInt(env, { env: 'LIBERTY_WORKSPACE_RENDER_MEMORY_MB', min: 256 * MiB, max: CEILINGS.renderMemoryBytes, unit: MiB }, d.memoryBytes, problems),
  };
}

function readPath(env: NodeJS.ProcessEnv, name: string, problems: string[]): string | null {
  const raw = env[name];
  if (raw === undefined || raw === '') return null;
  if (!isAbsolute(raw) || raw.includes('\0')) {
    problems.push(`${name} must be an absolute path`);
    return null;
  }
  return raw;
}

/**
 * Reads LIBERTY_WORKSPACE_* from the environment. The layer stays off unless LIBERTY_WORKSPACE=1, and any problem
 * in the rest of the settings turns it off too, so a typo never widens a limit.
 */
export function loadWorkspaceConfig(env: NodeJS.ProcessEnv, defaultNodePath: string = process.execPath): WorkspaceConfig {
  const problems: string[] = [];
  const requested = env.LIBERTY_WORKSPACE === '1';
  const root = readPath(env, 'LIBERTY_WORKSPACE_ROOT', problems);
  const nodePath = readPath(env, 'LIBERTY_WORKSPACE_NODE', problems) ?? defaultNodePath;
  const browserPath = readPath(env, 'LIBERTY_WORKSPACE_BROWSER', problems);
  const script = readScriptLimits(env, problems);
  const render = readRenderLimits(env, problems);
  if (requested && !root) problems.push('LIBERTY_WORKSPACE_ROOT is required');
  return {
    enabled: requested && problems.length === 0,
    root,
    nodePath,
    browserPath,
    script,
    render,
    attestationTtlMs: 7 * 24 * 60 * 60 * 1000,
    problems: requested ? problems : [],
  };
}
