import { CheckCircleIcon, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/*
 * Native Inter Markdown renderer for document artifacts. Nothing is parsed into HTML, so nothing can execute:
 * headings, paragraphs, bullet/ordered lists, checklists, blockquotes, fenced code blocks, rules, pipe tables,
 * bold, upright emphasis, inline code, and safe external links.
 */

type TableAlign = "start" | "center" | "end";

interface ListEntry {
  readonly text: string;
  readonly check: boolean | null;
  readonly level: number;
}

type Block =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly ListEntry[] }
  | { readonly kind: "quote"; readonly text: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "table"; readonly headers: readonly string[]; readonly align: readonly TableAlign[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "rule" };

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TASK = /^\[( |x|X)\]\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_SEP = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
const STARTS_BLOCK = /^(?:#{1,6}\s|>|```|[-*+]\s|\d+[.)]\s)/;

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

const parseAlign = (line: string): TableAlign[] =>
  splitRow(line).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "end";
    return "start";
  });

const isTableStart = (lines: readonly string[], at: number): boolean => {
  const head = (lines[at] ?? "").trim();
  const sep = (lines[at + 1] ?? "").trim();
  return head.includes("|") && TABLE_SEP.test(sep);
};

export function parseDocumentBlocks(source: string): readonly Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const trimmedAt = (index: number) => (lines[index] ?? "").trim();
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const line = raw.trim();
    if (line === "") {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !trimmedAt(i).startsWith("```")) {
        body.push(lines[i] ?? "");
        i++;
      }
      i++;
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(6, Math.max(1, heading[1]?.length ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ kind: "heading", level, text: (heading[2] ?? "").replace(/\s+#+\s*$/, "") });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }
    if (isTableStart(lines, i)) {
      const headers = splitRow(line);
      const align = parseAlign(trimmedAt(i + 1));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const next = trimmedAt(i);
        if (next === "" || !next.includes("|")) break;
        rows.push(splitRow(next));
        i++;
      }
      blocks.push({ kind: "table", headers, align, rows });
      continue;
    }
    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && trimmedAt(i).startsWith(">")) {
        body.push(trimmedAt(i).replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", text: body.join(" ") });
      continue;
    }
    const first = ITEM.exec(raw);
    if (first) {
      const ordered = /^\d/.test(first[2] ?? "");
      const items: ListEntry[] = [];
      while (i < lines.length) {
        const match = ITEM.exec(lines[i] ?? "");
        if (!match || /^\d/.test(match[2] ?? "") !== ordered) break;
        const level = Math.min(4, Math.floor((match[1] ?? "").length / 2));
        const rest = match[3] ?? "";
        const task = TASK.exec(rest);
        items.push(task ? { text: task[2] ?? "", check: task[1] !== " ", level } : { text: rest, check: null, level });
        i++;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length) {
      const next = trimmedAt(i);
      if (next === "" || STARTS_BLOCK.test(next) || RULE.test(next) || isTableStart(lines, i)) break;
      body.push(next);
      i++;
    }
    blocks.push({ kind: "paragraph", text: body.join(" ") });
  }
  return blocks;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function safeLink(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Strips inline Markdown markers so a leading `# Title` can be compared against the artifact's own title. */
export function plainMarkdownText(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, "$1$2")
    .replace(/\*([^*\s][^*]*)\*|_([^_\s][^_]*)_/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const start = match.index;
    const token = match[0];
    if (start > last) out.push(text.slice(last, start));
    const key = `${String(start)}:${token}`;
    if (match[1]) {
      out.push(
        <code key={key} className="rounded-2xs bg-sunken px-1.25 py-px text-code text-ink">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (match[2]) {
      out.push(
        <strong key={key} className="text-ink">
          {inline(token.slice(2, -2))}
        </strong>,
      );
    } else if (match[3]) {
      const split = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      const words = split?.[1] ?? token;
      const href = safeLink(split?.[2] ?? "");
      out.push(
        href ? (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-line-2-more underline-offset-3 transition-[text-decoration-color] duration-hover ease-out hover-fine:decoration-ink"
          >
            {words}
          </a>
        ) : (
          <span key={key}>{words}</span>
        ),
      );
    } else {
      out.push(
        <em key={key} className="text-ink">
          {inline(token.slice(1, -1))}
        </em>,
      );
    }
    last = start + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const HEADING_LOOK: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, string>> = {
  1: "text-title-sm text-ink not-first:mt-7",
  2: "text-lead text-ink not-first:mt-6",
  3: "text-subhead text-ink not-first:mt-5",
  4: "text-section text-ink not-first:mt-4",
  5: "text-section text-ink-2 not-first:mt-4",
  6: "text-label text-ink-2 not-first:mt-4",
};

const ALIGN_CLASS: Readonly<Record<TableAlign, string>> = {
  start: "text-start",
  center: "text-center",
  end: "text-end",
};

function BlockView({ block }: { readonly block: Block }) {
  switch (block.kind) {
    case "heading": {
      const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : block.level === 3 ? "h4" : block.level === 4 ? "h5" : "h6";
      return <Tag className={HEADING_LOOK[block.level]}>{inline(block.text)}</Tag>;
    }
    case "paragraph":
      return <p className="text-body text-pretty text-ink-2">{inline(block.text)}</p>;
    case "quote":
      return <blockquote className="border-s-2 border-line-2 ps-4 text-body text-pretty text-ink-3">{inline(block.text)}</blockquote>;
    case "code":
      return (
        <pre className="overflow-x-auto rounded-sm bg-sunken px-4 py-3 text-code whitespace-pre-wrap text-ink-2 scrollbar-quiet">
          <code>{block.text}</code>
        </pre>
      );
    case "rule":
      return <hr className="my-2 border-0 border-t border-line" />;
    case "table":
      return (
        <div className="overflow-x-auto scrollbar-quiet">
          <table className="w-full border-collapse text-body-sm tabular-nums">
            <thead>
              <tr className="border-b border-line-2 text-ink">
                {block.headers.map((cell, index) => (
                  <th key={`${String(index)}:${cell}`} className={cn("py-2 pe-4 text-section", ALIGN_CLASS[block.align[index] ?? "start"])}>
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {block.headers.map((_, cellIndex) => (
                    <td key={cellIndex} className={cn("py-2 pe-4 text-ink-2", ALIGN_CLASS[block.align[cellIndex] ?? "start"])}>
                      {inline(row[cellIndex] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list": {
      const checklist = block.items.every((item) => item.check !== null);
      if (checklist) {
        return (
          <ul className="flex flex-col gap-1.5">
            {block.items.map((item, index) => (
              <li
                key={`${String(index)}:${item.text}`}
                style={item.level > 0 ? { marginInlineStart: `${String(item.level * 1.25)}rem` } : undefined}
                className="flex items-start gap-2.5 text-body"
              >
                <span aria-hidden="true" className={cn("mt-0.75 inline-grid shrink-0", item.check ? "text-ink" : "text-ink-4")}>
                  {item.check ? <CheckCircleIcon size={18} filled /> : <span className="m-0.5 block size-3.5 rounded-full border border-control-line" />}
                </span>
                <span className="sr-only">{item.check ? "Done: " : "To do: "}</span>
                <span className={cn("min-w-0 text-pretty", item.check ? "text-ink-3 line-through decoration-line-2" : "text-ink-2")}>{inline(item.text)}</span>
              </li>
            ))}
          </ul>
        );
      }
      const List = block.ordered ? "ol" : "ul";
      return (
        <List className={cn("flex flex-col gap-1.5 ps-5.5 text-body text-ink-2 marker:text-ink-4", block.ordered ? "list-decimal marker:tabular-nums" : "list-disc")}>
          {block.items.map((item, index) => (
            <li
              key={`${String(index)}:${item.text}`}
              style={item.level > 0 ? { marginInlineStart: `${String(item.level * 1.25)}rem` } : undefined}
              className="ps-1 text-pretty"
            >
              {item.check === null ? null : <span className="text-ink-3">{item.check ? "Done · " : "To do · "}</span>}
              {inline(item.text)}
            </li>
          ))}
        </List>
      );
    }
  }
}

export interface DocumentProseProps {
  readonly markdown: string;
  /** Artifact title; suppresses a duplicate leading `# Title` when it matches. */
  readonly title?: string;
  readonly className?: string;
}

/** Native Inter Markdown renderer for document outputs: unboxed, calm hierarchy, comfortable reading measure. */
export function DocumentProse({ markdown, title, className }: DocumentProseProps) {
  const parsed = parseDocumentBlocks(markdown);
  const first = parsed[0];
  const normalizedTitle = (title ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const blocks =
    first?.kind === "heading" &&
    first.level === 1 &&
    normalizedTitle !== "" &&
    plainMarkdownText(first.text).toLowerCase() === normalizedTitle
      ? parsed.slice(1)
      : parsed;

  if (blocks.length === 0) {
    return <p className="text-label text-ink-3">Nothing written yet.</p>;
  }
  return (
    <div className={cn("flex max-w-prose min-w-0 flex-col gap-3.5 pb-8 wrap-break-word", className)}>
      {blocks.map((block, index) => (
        <BlockView key={`${String(index)}:${block.kind}`} block={block} />
      ))}
    </div>
  );
}
