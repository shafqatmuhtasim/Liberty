/** Tolerant, dependency-free page reader. It turns HTML into plain data and never evaluates or follows anything in it. */

export interface PageLink {
  readonly href: string;
  readonly text: string;
}

export interface ExtractedPage {
  readonly title: string | null;
  readonly description: string | null;
  readonly lang: string | null;
  readonly isHtml: boolean;
  readonly hasViewport: boolean;
  readonly generator: string | null;
  readonly text: string;
  readonly links: readonly PageLink[];
  readonly scriptCount: number;
  readonly hasAppRoot: boolean;
  readonly noscriptText: string;
}

export const MAX_TEXT_CHARS = 60_000;
const MAX_LINKS = 400;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  pound: '£',
  euro: '€',
  middot: '·',
  bull: '•',
};

function codePoint(value: number): string {
  return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '';
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) return codePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return codePoint(Number.parseInt(body.slice(1), 10));
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const ATTR = (name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');

function attr(tag: string, name: string): string | null {
  const m = ATTR(name).exec(tag);
  const value = m?.[1] ?? m?.[2] ?? m?.[3];
  return value === undefined ? null : decodeEntities(value);
}

function metaContent(html: string, name: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (attr(tag, 'name') ?? attr(tag, 'property') ?? '').toLowerCase();
    if (key === name) return squash(attr(tag, 'content') ?? '') || null;
  }
  return null;
}

function stripNonContent(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template|svg|iframe|object|canvas)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, ' ');
}

function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|nav|main|aside|li|ul|ol|h[1-6]|tr|table|form|blockquote)\s*>/gi, '\n')
    .replace(/<(p|div|section|article|header|footer|nav|main|aside|li|h[1-6]|tr|table|form|blockquote)\b[^>]*>/gi, '\n');
  const plain = decodeEntities(withBreaks.replace(/<[^>]*>/g, ' '));
  return plain
    .split('\n')
    .map(squash)
    .filter((line) => line !== '')
    .join('\n');
}

function extractLinks(html: string, base: URL): PageLink[] {
  const links: PageLink[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attr(m[1] ?? '', 'href');
    if (href === null || /^\s*(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    try {
      const resolved = new URL(href, base);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      links.push({ href: resolved.href, text: squash(decodeEntities((m[2] ?? '').replace(/<[^>]*>/g, ' '))).slice(0, 160) });
    } catch {
      continue;
    }
    if (links.length >= MAX_LINKS) break;
  }
  return links;
}

function titleOf(html: string): string | null {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  return m ? squash(decodeEntities(m[1] ?? '').replace(/<[^>]*>/g, ' ')).slice(0, 200) || null : null;
}

function noscriptOf(html: string): string {
  const parts = [...html.matchAll(/<noscript\b[^>]*>([\s\S]*?)<\/noscript\s*>/gi)].map((m) => squash(decodeEntities((m[1] ?? '').replace(/<[^>]*>/g, ' '))));
  return parts.join(' ').slice(0, 400);
}

/** Reads one HTML (or plain text) document. `base` is the final fetched URL, used to resolve links. */
export function extractPage(source: string, base: URL): ExtractedPage {
  const head = source.slice(0, 200_000);
  const stripped = stripNonContent(source);
  const htmlTag = /<html\b[^>]*>/i.exec(head)?.[0] ?? null;
  const viewportTag = [...head.matchAll(/<meta\b[^>]*>/gi)].some((m) => (attr(m[0], 'name') ?? '').toLowerCase() === 'viewport');
  return {
    title: titleOf(head),
    description: metaContent(head, 'description') ?? metaContent(head, 'og:description'),
    lang: htmlTag ? attr(htmlTag, 'lang') : null,
    isHtml: htmlTag !== null || /<(head|body)\b/i.test(head),
    hasViewport: viewportTag,
    generator: metaContent(head, 'generator'),
    text: htmlToText(stripped).slice(0, MAX_TEXT_CHARS),
    links: extractLinks(stripped, base),
    scriptCount: (source.match(/<script\b/gi) ?? []).length,
    hasAppRoot: /\bid\s*=\s*["'](root|app|__next|__nuxt|svelte)["']/i.test(source),
    noscriptText: noscriptOf(source),
  };
}
