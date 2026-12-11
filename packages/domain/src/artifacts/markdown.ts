/*
 * Markdown to HTML for documents and slides. Every character of input is escaped before any markup is added,
 * and links keep only web and mail schemes, so the output carries no script and no attribute an author chose.
 */
export const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const SAFE_URL = /^(?:https?:\/\/|mailto:)[^\s"'<>`]+$/i;
export const safeUrl = (url: string): string | null => (SAFE_URL.test(url.trim()) ? url.trim() : null);

const INLINE: readonly (readonly [RegExp, (a: string, b: string) => string])[] = [
  [/`([^`]+)`/g, (a) => `<code>${a}</code>`],
  [/\*\*([^*]+)\*\*/g, (a) => `<strong>${a}</strong>`],
  [/(?<![*\w])\*([^*\s][^*]*)\*(?!\*)/g, (a) => `<em>${a}</em>`],
  [
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (text, url) => {
      const href = safeUrl(url.replaceAll('&amp;', '&'));
      return href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">${text}</a>` : text;
    },
  ],
];

export function inlineHtml(text: string): string {
  let out = escapeHtml(text);
  for (const [pattern, render] of INLINE) out = out.replace(pattern, (_match: string, a: string, b: string) => render(a, b));
  return out;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_SEP = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

type Out = string[];

function codeBlock(lines: readonly string[], at: number, out: Out): number {
  const body: string[] = [];
  let i = at + 1;
  while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) body.push(lines[i++] ?? '');
  out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`);
  return i + 1;
}

function tableBlock(lines: readonly string[], at: number, out: Out): number {
  const head = splitRow(lines[at] ?? '');
  const rows: string[][] = [];
  let i = at + 2;
  while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim() !== '') rows.push(splitRow(lines[i++] ?? ''));
  const th = head.map((c) => `<th>${inlineHtml(c)}</th>`).join('');
  const tr = rows.map((r) => `<tr>${head.map((_, c) => `<td>${inlineHtml(r[c] ?? '')}</td>`).join('')}</tr>`).join('');
  out.push(`<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`);
  return i;
}

function listBlock(lines: readonly string[], at: number, out: Out): number {
  const first = ITEM.exec(lines[at] ?? '');
  const ordered = /\d/.test(first?.[2] ?? '');
  const items: string[] = [];
  let i = at;
  for (let m = ITEM.exec(lines[i] ?? ''); m; m = ITEM.exec(lines[i] ?? '')) {
    const box = m[3] === undefined ? '' : `<input type="checkbox" disabled${m[3] === ' ' ? '' : ' checked'}> `;
    items.push(`<li style="margin-inline-start:${String(Math.min(Math.floor((m[1] ?? '').length / 2), 4) * 1.25)}em">${box}${inlineHtml(m[4] ?? '')}</li>`);
    i++;
  }
  out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
  return i;
}

function quoteBlock(lines: readonly string[], at: number, out: Out): number {
  const body: string[] = [];
  let i = at;
  while (i < lines.length && /^\s*>/.test(lines[i] ?? '')) body.push((lines[i++] ?? '').replace(/^\s*>\s?/, ''));
  out.push(`<blockquote>${inlineHtml(body.join(' '))}</blockquote>`);
  return i;
}

const startsBlock = (line: string): boolean => line.trim() === '' || HEADING.test(line) || ITEM.test(line) || /^\s*(```|>)/.test(line) || RULE.test(line.trim());

function paragraph(lines: readonly string[], at: number, out: Out): number {
  const body: string[] = [];
  let i = at;
  while (i < lines.length && !(i > at && startsBlock(lines[i] ?? ''))) body.push((lines[i++] ?? '').trim());
  out.push(`<p>${inlineHtml(body.join(' '))}</p>`);
  return i;
}

function block(lines: readonly string[], at: number, out: Out): number {
  const line = lines[at] ?? '';
  const trimmed = line.trim();
  const heading = HEADING.exec(trimmed);
  if (trimmed === '') return at + 1;
  if (trimmed.startsWith('```')) return codeBlock(lines, at, out);
  if (heading) {
    out.push(`<h${String(heading[1]?.length)}>${inlineHtml(heading[2] ?? '')}</h${String(heading[1]?.length)}>`);
    return at + 1;
  }
  if (RULE.test(trimmed)) {
    out.push('<hr>');
    return at + 1;
  }
  if (trimmed.includes('|') && TABLE_SEP.test((lines[at + 1] ?? '').trim())) return tableBlock(lines, at, out);
  if (ITEM.test(line)) return listBlock(lines, at, out);
  if (trimmed.startsWith('>')) return quoteBlock(lines, at, out);
  return paragraph(lines, at, out);
}

export function markdownToHtml(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Out = [];
  let i = 0;
  while (i < lines.length) i = block(lines, i, out);
  return out.join('\n');
}
