import { validateBody, type ArtifactKind, type Label, type ProvenanceSource, type SpaceId, type VerifyIssue } from '@liberty/domain';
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

export interface AuthoredOutput {
  readonly title: string;
  readonly body: string;
  readonly format: ArtifactKind;
}

export interface DraftCapacity {
  analyze(
    instruction: string,
    material: string,
    signal: AbortSignal,
    onSource?: (source: string) => void,
  ): Promise<string>;
}

const DRAFT_DIRECTIONS: Readonly<Record<ArtifactKind, string>> = {
  document: 'Write a complete Markdown document. Identify estimates and missing facts.',
  table: 'Produce valid comma-separated data with a header row. Quote cells containing commas. Do not use formulas or links.',
  prototype:
    'Create one complete, accessible self-contained HTML document. Include working form controls and calculations as appropriate. Use inline CSS and JavaScript only. No requests, external assets, navigation or storage. It will run in an isolated preview.',
  sheet: 'Return JSON with v set to 1 and rows set to a two-dimensional array of strings. Include headers. Formulas may reference cells, for example =B2*C2. Label assumptions.',
  slides: 'Write a presentation in Markdown. Separate slides with --- on its own line. Use a heading per slide. Speaker notes start with Note: on a new line.',
  chart: 'Return a JSON object like {"v":1,"type":"bar","title":"","yLabel":"","categories":["A","B"],"series":[{"name":"Count","values":[1,2]}]}. Use only supplied data. Use null for unknown values.',
};

function inferDraftFormat(instruction: string): ArtifactKind {
  if (/\b(csv|table)\b/i.test(instruction)) return 'table';
  if (/\b(spreadsheet|xlsx|workbook)\b/i.test(instruction)) return 'sheet';
  if (/\b(slides?|presentation|slide deck)\b/i.test(instruction)) return 'slides';
  if (/\b(calculator|interactive|prototype|landing page|html|dashboard)\b/i.test(instruction)) return 'prototype';
  if (/\b(chart|graph)\b/i.test(instruction)) return 'chart';
  return 'document';
}

function unwrapFence(text: string): string {
  const fenced = /^\s*```[a-z]*\s*\n([\s\S]*?)\n```\s*$/i.exec(text);
  return (fenced?.[1] ?? text).trim();
}

/** Generates and verifies an editable artifact draft without mutating stored state. */
export async function draftArtifactOutput(
  capacity: DraftCapacity,
  instruction: string,
  signal: AbortSignal,
  prior?: AuthoredOutput,
  onSource?: (source: string) => void,
): Promise<AuthoredOutput> {
  signal.throwIfAborted();
  const format = prior?.format ?? inferDraftFormat(instruction);
  const prompt = [
    DRAFT_DIRECTIONS[format],
    'Return the file content alone without a conversational preface or code fences.',
    prior ? 'Revise the supplied draft. Preserve unaffected content.' : '',
    instruction,
  ]
    .filter(Boolean)
    .join('\n');
  if (prior && prior.body.length > 32_000) {
    throw new Error('This draft is too large for a single edit. Select a smaller section.');
  }
  if (prompt.length > 6_000) {
    throw new Error('Shorten the request before generating this draft.');
  }
  const body = unwrapFence(await capacity.analyze(prompt, prior?.body ?? '', signal, onSource));
  signal.throwIfAborted();
  if (!body) throw new Error('No content was returned.');
  if (format === 'prototype' && !/<html\b[\s\S]*<\/html>/i.test(body)) {
    throw new Error('The preview was incomplete. Try generating it again.');
  }
  const structural = validateBody(format, body);
  if (!structural.ok) throw new Error(structural.error);
  const verified = verifyArtifactServer({ kind: format, body });
  if (!verified.ok) {
    throw new Error(verified.issues.map((i) => i.message).join('; '));
  }
  const title =
    prior?.title ??
    instruction
      .replace(/^(?:build|create|write|design|generate|draft|make)\s+(?:me\s+)?(?:an?\s+)?/i, '')
      .trim()
      .slice(0, 90);
  return { title: title || 'Untitled draft', body, format };
}
