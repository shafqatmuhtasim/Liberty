import type { ArtifactKind, Label, ProvenanceSource, SpaceId, VerifyIssue } from '@liberty/domain';
import type { ArtifactHunk, ArtifactResult, ArtifactSummary, LiberArtifactPort } from '@liberty/engine/ports';
import type { ArtifactTouchedEvent, RuntimeArtifactResult } from '@liberty/liber';
import { verifyArtifactServer } from '../artifacts/verify';

export function applyArtifactHunks(
  original: string,
  hunks: readonly ArtifactHunk[],
): { readonly ok: true; readonly body: string } | { readonly ok: false; readonly error: string } {
  let body = original;
  for (const [idx, hunk] of hunks.entries()) {
    if (hunk.find === '') {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} cannot have an empty find string.` };
    }
    const first = body.indexOf(hunk.find);
    if (first === -1) {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} did not match the current artifact body.` };
    }
    const second = body.indexOf(hunk.find, first + 1);
    if (second !== -1) {
      return { ok: false, error: `Patch hunk ${String(idx + 1)} matched multiple places; include more surrounding context.` };
    }
    body = `${body.slice(0, first)}${hunk.replace}${body.slice(first + hunk.find.length)}`;
  }
  return { ok: true, body };
}

function summarizeArtifact(summary: ArtifactSummary, action: 'created' | 'updated'): string {
  return `${action} ${summary.kind} "${summary.title}" (${summary.id} rev ${String(summary.headRev)}, label ${summary.label})`;
}

function mapFailureResult(result: Exclude<ArtifactResult, { readonly kind: 'saved' }>): RuntimeArtifactResult {
  switch (result.kind) {
    case 'conflict':
      return {
        ok: false,
        error: `Revision conflict: current headRev is ${String(result.headRev)} ("${result.head.title}"). Read the artifact again before patching.`,
      };
    case 'invalid':
    case 'limit':
      return { ok: false, error: result.error };
    case 'not_found':
      return { ok: false, error: 'Artifact not found.' };
    case 'gone':
      return { ok: false, error: 'Artifact has been deleted.' };
  }
}

export interface VerifiedWriteOptions {
  readonly label?: Label;
  readonly onTouched?: (ev: ArtifactTouchedEvent) => void;
}

export async function verifiedArtifactCreate(
  artifacts: LiberArtifactPort,
  input: {
    readonly kind: ArtifactKind;
    readonly title: string;
    readonly body: string;
    readonly spaceId: SpaceId | null;
    readonly sources?: readonly ProvenanceSource[];
    readonly note?: string;
    readonly id?: string;
  },
  options: VerifiedWriteOptions = {},
): Promise<RuntimeArtifactResult & { readonly issues?: readonly VerifyIssue[] }> {
  const verdict = verifyArtifactServer({
    kind: input.kind,
    body: input.body,
    ...(input.sources ? { sources: input.sources } : {}),
  });
  if (!verdict.ok) {
    return {
      ok: false,
      error: verdict.issues.map((i) => i.message).join('; '),
      issues: verdict.issues,
    };
  }

  const saved = await artifacts.create({
    kind: input.kind,
    title: input.title,
    body: input.body,
    spaceId: input.spaceId,
    ...(options.label ? { label: options.label } : {}),
    ...(input.sources ? { sources: input.sources } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(input.id ? { id: input.id } : {}),
  });
  if (saved.kind !== 'saved') return mapFailureResult(saved);

  const summary = summarizeArtifact(saved.artifact, 'created');
  options.onTouched?.({
    action: 'created',
    artifactId: saved.artifact.id,
    title: saved.artifact.title,
    kind: saved.artifact.kind,
    rev: saved.artifact.headRev,
    summary,
  });
  return { ok: true, action: 'created', artifact: saved.artifact, summary };
}

export async function verifiedArtifactPatch(
  artifacts: LiberArtifactPort,
  input: {
    readonly id: string;
    readonly expectedRev: number;
    readonly title?: string;
    readonly hunks?: readonly ArtifactHunk[];
    readonly body?: string;
    readonly sources?: readonly ProvenanceSource[];
    readonly note?: string;
  },
  options: VerifiedWriteOptions = {},
): Promise<RuntimeArtifactResult & { readonly issues?: readonly VerifyIssue[] }> {
  const current = await artifacts.read(input.id);
  if (!current) return { ok: false, error: 'Artifact not found.' };
  if (current.headRev !== input.expectedRev) {
    return {
      ok: false,
      error: `Revision conflict: expected rev ${String(input.expectedRev)} but current headRev is ${String(current.headRev)}. Re-read before patching.`,
    };
  }

  let candidateBody = current.body;
  if (input.hunks && input.hunks.length > 0 && input.body === undefined) {
    const applied = applyArtifactHunks(current.body, input.hunks);
    if (!applied.ok) return { ok: false, error: applied.error };
    candidateBody = applied.body;
  } else if (input.body !== undefined) {
    candidateBody = input.body;
  }

  const candidateSources = input.sources && input.sources.length > 0 ? input.sources : current.sources;
  const verdict = verifyArtifactServer({
    kind: current.kind,
    body: candidateBody,
    sources: candidateSources,
  });
  if (!verdict.ok) {
    return {
      ok: false,
      error: verdict.issues.map((i) => i.message).join('; '),
      issues: verdict.issues,
    };
  }

  const saved = await artifacts.patch(input.id, {
    expectedRev: input.expectedRev,
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.hunks !== undefined ? { hunks: input.hunks } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
    ...(input.sources !== undefined ? { sources: input.sources } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
    ...(options.label ? { label: options.label } : {}),
  });
  if (saved.kind !== 'saved') return mapFailureResult(saved);

  const summary = summarizeArtifact(saved.artifact, 'updated');
  options.onTouched?.({
    action: 'updated',
    artifactId: saved.artifact.id,
    title: saved.artifact.title,
    kind: saved.artifact.kind,
    rev: saved.artifact.headRev,
    summary,
  });
  return { ok: true, action: 'updated', artifact: saved.artifact, summary };
}
