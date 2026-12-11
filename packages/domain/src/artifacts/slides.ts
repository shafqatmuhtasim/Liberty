import { escapeHtml, markdownToHtml } from './markdown';

export interface Slide {
  readonly markdown: string;
  readonly notes: string;
  readonly layout: 'title' | 'content';
}

const NOTE = /^notes?:\s?(.*)$/i;

/** Slides are Markdown split by a line holding only three dashes (not inside a code fence). A "Note:" line is for the speaker. */
export function parseSlides(body: string): Slide[] {
  const groups: string[][] = [[]];
  let fenced = false;
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    if (!fenced && line.trim() === '---') groups.push([]);
    else groups[groups.length - 1]?.push(line);
  }
  return groups
    .map((lines) => ({ lines, text: lines.join('\n').trim() }))
    .filter((g) => g.text !== '')
    .map((g) => toSlide(g.lines));
}

function toSlide(lines: readonly string[]): Slide {
  const notes: string[] = [];
  const shown: string[] = [];
  for (const line of lines) {
    const note = NOTE.exec(line.trim());
    if (note) notes.push(note[1] ?? '');
    else shown.push(line);
  }
  const markdown = shown.join('\n').trim();
  const headings = markdown.split('\n').filter((l) => /^#{1,6}\s/.test(l));
  const rest = markdown.split('\n').filter((l) => l.trim() !== '' && !/^#{1,6}\s/.test(l));
  const title = headings.length === 1 && /^#\s/.test(headings[0] ?? '') && rest.length <= 2 && !rest.some((l) => /^\s*([-*+]|\d+[.)])\s/.test(l));
  return { markdown, notes: notes.join('\n'), layout: title ? 'title' : 'content' };
}

export const slideHtml = (slide: Slide, index: number, total: number): string =>
  `<section class="slide ${slide.layout}" aria-label="Slide ${String(index + 1)} of ${String(total)}">${markdownToHtml(slide.markdown)}<footer>${String(index + 1)} / ${String(total)}</footer></section>`;

export const slidesTitle = (body: string, fallback: string): string => {
  const first = parseSlides(body)[0];
  const heading = first ? /^#{1,6}\s+(.*)$/m.exec(first.markdown) : null;
  return heading?.[1] ? escapeHtml(heading[1]) : escapeHtml(fallback);
};
