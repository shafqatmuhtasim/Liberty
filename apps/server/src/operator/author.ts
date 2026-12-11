import type { OperatorCapacity } from './capacity';

type Format = 'html' | 'markdown' | 'csv';

export interface AuthoredOutput {
  readonly title: string;
  readonly body: string;
  readonly format: Format;
}

const directions: Record<Format, string> = {
  markdown: 'Write a complete Markdown document. Identify estimates and missing facts.',
  csv: 'Produce valid comma-separated data with a header row. Quote cells containing commas. Do not use formulas or links.',
  html: 'Create one complete, accessible self-contained HTML document. Include working form controls and calculations as appropriate. Use inline CSS and JavaScript only. No requests, external assets, navigation or storage. It will run in an isolated preview.',
};

function formatFor(instruction: string): Format {
  if (/\b(csv|spreadsheet)\b/i.test(instruction)) return 'csv';
  if (/\b(calculator|interactive|prototype|landing page|html|slides?|presentation|dashboard)\b/i.test(instruction)) return 'html';
  return 'markdown';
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
): Promise<AuthoredOutput> {
  signal.throwIfAborted();
  const format = prior?.format ?? formatFor(instruction);
  const prompt = [directions[format], 'Return the file content alone without a conversational preface or code fences.',
    prior ? 'Revise the supplied draft. Preserve unaffected content.' : '', instruction].filter(Boolean).join('\n');
  if (prior && prior.body.length > 32000) throw new Error('This draft is too large for a single edit. Select a smaller section.');
  if (prompt.length > 6000) throw new Error('Shorten the request before generating this draft.');
  const body = unwrap(await capacity.analyze(prompt, prior?.body ?? '', signal));
  signal.throwIfAborted();
  if (!body) throw new Error('No content was returned.');
  if (format === 'html' && !/<html\b[\s\S]*<\/html>/i.test(body)) throw new Error('The preview was incomplete. Try generating it again.');
  const title = prior?.title ?? instruction.replace(/^(?:build|create|write|design|generate|draft|make)\s+(?:me\s+)?(?:an?\s+)?/i, '').trim().slice(0, 90);
  return { title: title || 'Untitled draft', body, format };
}
