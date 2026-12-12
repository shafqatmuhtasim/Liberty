import { validateBody, type ArtifactKind } from '@liberty/domain';
import type { OperatorCapacity } from './capacity';

export interface AuthoredOutput {
  readonly title: string;
  readonly body: string;
  readonly format: ArtifactKind;
}

const directions: Record<ArtifactKind, string> = {
  document: 'Write a complete Markdown document. Identify estimates and missing facts.',
  table: 'Produce valid comma-separated data with a header row. Quote cells containing commas. Do not use formulas or links.',
  prototype: 'Create one complete, accessible self-contained HTML document. Include working form controls and calculations as appropriate. Use inline CSS and JavaScript only. No requests, external assets, navigation or storage. It will run in an isolated preview.',
  sheet: 'Return JSON with v set to 1 and rows set to a two-dimensional array of strings. Include headers. Formulas may reference cells, for example =B2*C2. Label assumptions.',
  slides: 'Write a presentation in Markdown. Separate slides with --- on its own line. Use a heading per slide. Speaker notes start with Note: on a new line.',
  chart: 'Return a JSON object like {"v":1,"type":"bar","title":"","yLabel":"","categories":["A","B"],"series":[{"name":"Count","values":[1,2]}]}. Use only supplied data. Use null for unknown values.',
};

function formatFor(instruction: string): ArtifactKind {
  if (/\b(csv|table)\b/i.test(instruction)) return 'table';
  if (/\b(spreadsheet|xlsx|workbook)\b/i.test(instruction)) return 'sheet';
  if (/\b(slides?|presentation|slide deck)\b/i.test(instruction)) return 'slides';
  if (/\b(calculator|interactive|prototype|landing page|html|dashboard)\b/i.test(instruction)) return 'prototype';
  if (/\b(chart|graph)\b/i.test(instruction)) return 'chart';
  return 'document';
}

function unwrap(text: string) {
  const fenced = /^\s*```[a-z]*\s*\n([\s\S]*?)\n```\s*$/i.exec(text);
  return (fenced?.[1] ?? text).trim();
}

/** Only return an editable draft. The server chooses the destination and the viewer controls execution. */
export async function authorOutput(
  capacity: Pick<OperatorCapacity, 'analyze'>,
  instruction: string,
  signal: AbortSignal,
  prior?: AuthoredOutput,
  /** Told which provider and model actually wrote the draft, when the provider confirmed it. */
  onSource?: (source: string) => void,
): Promise<AuthoredOutput> {
  signal.throwIfAborted();
  const format = prior?.format ?? formatFor(instruction);
  const prompt = [directions[format], 'Return the file content alone without a conversational preface or code fences.',
    prior ? 'Revise the supplied draft. Preserve unaffected content.' : '', instruction].filter(Boolean).join('\n');
  if (prior && prior.body.length > 32000) throw new Error('This draft is too large for a single edit. Select a smaller section.');
  if (prompt.length > 6000) throw new Error('Shorten the request before generating this draft.');
  const body = unwrap(await capacity.analyze(prompt, prior?.body ?? '', signal, onSource));
  signal.throwIfAborted();
  if (!body) throw new Error('No content was returned.');
  if (format === 'prototype' && !/<html\b[\s\S]*<\/html>/i.test(body)) throw new Error('The preview was incomplete. Try generating it again.');
  const verdict = validateBody(format, body);
  if (!verdict.ok) throw new Error(verdict.error);
  const title = prior?.title ?? instruction.replace(/^(?:build|create|write|design|generate|draft|make)\s+(?:me\s+)?(?:an?\s+)?/i, '').trim().slice(0, 90);
  return { title: title || 'Untitled draft', body, format };
}
