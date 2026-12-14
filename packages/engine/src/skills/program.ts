/**
 * Compiled executable skill gate: canonical SHA-256 verification and closed capability allowlist.
 * Bundles and model drafts can never carry executable code or capability grants; only the owner
 * explicitly binds and approves a SHA-256 pinned program via the authenticated SkillsPort.
 */
import { createHash } from 'node:crypto';
import type {
  Skill,
  SkillProgram,
  SkillProgramCapability,
  SkillProgramRuntime,
  SkillProgramVerifyResult,
} from './types';
import { SKILL_PROGRAM_CAPABILITIES, SKILL_PROGRAM_RUNTIMES } from './types';
import type { Parsed } from './validate';

export const PROGRAM_SCRIPT_MAX = 32_000;

const PROGRAM_KEYS: ReadonlySet<string> = new Set(['runtime', 'script', 'capabilities']);
const RUNTIME_SET: ReadonlySet<string> = new Set(SKILL_PROGRAM_RUNTIMES);
const CAPABILITY_SET: ReadonlySet<string> = new Set(SKILL_PROGRAM_CAPABILITIES);

export function normalizeCapabilities(capabilities: readonly SkillProgramCapability[] | undefined): readonly SkillProgramCapability[] {
  if (!capabilities || capabilities.length === 0) return [];
  const valid = capabilities.filter((c): c is SkillProgramCapability => CAPABILITY_SET.has(c));
  return [...new Set(valid)].sort((a, b) => a.localeCompare(b));
}

export function computeSkillProgramSha256(
  runtime: SkillProgramRuntime,
  script: string,
  capabilities: readonly SkillProgramCapability[] = [],
): string {
  const sorted = normalizeCapabilities(capabilities);
  return createHash('sha256')
    .update(`${runtime}\u0000${JSON.stringify(sorted)}\u0000${script}`)
    .digest('hex');
}

export function parseProgramDraft(
  raw: unknown,
): Parsed<{
  readonly runtime: SkillProgramRuntime;
  readonly script: string;
  readonly capabilities: readonly SkillProgramCapability[];
}> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, issues: ['program must be an object'] };
  }
  const o = raw as Readonly<Record<string, unknown>>;
  const issues: string[] = [];
  for (const key of Object.keys(o)) {
    if (!PROGRAM_KEYS.has(key)) {
      issues.push(`program.${key} is not a compiled skill field`);
    }
  }
  const runtimeRaw = o['runtime'];
  if (typeof runtimeRaw !== 'string' || !RUNTIME_SET.has(runtimeRaw)) {
    issues.push('program.runtime must be "node" or "python"');
  }
  const scriptRaw = o['script'];
  if (typeof scriptRaw !== 'string') {
    issues.push('program.script must be text');
  } else if (scriptRaw.includes('\u0000')) {
    issues.push('program.script cannot contain NUL bytes');
  } else if (scriptRaw.trim().length === 0) {
    issues.push('program.script is required');
  } else if (scriptRaw.length > PROGRAM_SCRIPT_MAX) {
    issues.push(`program.script exceeds ${String(PROGRAM_SCRIPT_MAX)} characters`);
  }

  let caps: readonly SkillProgramCapability[] = [];
  if (o['capabilities'] !== undefined) {
    if (!Array.isArray(o['capabilities'])) {
      issues.push('program.capabilities must be a list');
    } else if (o['capabilities'].length > SKILL_PROGRAM_CAPABILITIES.length * 2) {
      issues.push('program.capabilities has too many entries');
    } else {
      const collected: SkillProgramCapability[] = [];
      for (const item of o['capabilities']) {
        if (typeof item !== 'string' || !CAPABILITY_SET.has(item)) {
          issues.push(`unknown program capability "${String(item)}"`);
        } else {
          collected.push(item as SkillProgramCapability);
        }
      }
      caps = normalizeCapabilities(collected);
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      runtime: runtimeRaw as SkillProgramRuntime,
      script: scriptRaw as string,
      capabilities: caps,
    },
  };
}

export function buildSkillProgramView(raw: {
  readonly runtime: SkillProgramRuntime | null;
  readonly script: string | null;
  readonly sha256: string | null;
  readonly approvedSha256: string | null;
  readonly capabilities: readonly unknown[] | null;
}): SkillProgram | null {
  if (!raw.runtime || !raw.script || !raw.sha256) return null;
  if (!RUNTIME_SET.has(raw.runtime)) return null;
  const rawCaps = Array.isArray(raw.capabilities)
    ? raw.capabilities.filter((c): c is SkillProgramCapability => typeof c === 'string' && CAPABILITY_SET.has(c))
    : [];
  const capabilities = normalizeCapabilities(rawCaps);
  const recomputed = computeSkillProgramSha256(raw.runtime, raw.script, capabilities);
  const approvedSha256 = raw.approvedSha256 ?? null;
  const approved = Boolean(approvedSha256 && approvedSha256 === raw.sha256 && recomputed === approvedSha256);
  return {
    runtime: raw.runtime,
    script: raw.script,
    sha256: raw.sha256,
    approvedSha256,
    approved,
    capabilities,
  };
}

export function verifyApprovedSkillProgram(skill: Skill | null): SkillProgramVerifyResult {
  if (!skill) {
    return { ok: false, reason: 'not_found', message: 'Skill not found.' };
  }
  if (!skill.enabled) {
    return { ok: false, reason: 'disabled', message: 'Skill is disabled and cannot execute.' };
  }
  if (skill.needsReview) {
    return { ok: false, reason: 'needs_review', message: 'Skill requires owner review before executing.' };
  }
  const program = skill.program ?? null;
  if (!program) {
    return { ok: false, reason: 'no_program', message: 'Skill does not have a compiled executable program.' };
  }
  if (!program.approvedSha256) {
    return { ok: false, reason: 'not_approved', message: 'Compiled skill program has not been approved by the owner.' };
  }
  const expected = computeSkillProgramSha256(program.runtime, program.script, program.capabilities);
  if (program.sha256 !== program.approvedSha256 || expected !== program.approvedSha256) {
    return {
      ok: false,
      reason: 'hash_mismatch',
      message: 'Compiled skill program SHA-256 verification failed; execution refused.',
    };
  }
  return { ok: true, skill, program };
}
