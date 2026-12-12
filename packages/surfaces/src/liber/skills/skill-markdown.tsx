import { Card, CheckCircleIcon, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/*
 * Pure React + Inter Markdown renderer for skill documents. Nothing is parsed into HTML and no
 * dangerouslySetInnerHTML is used: headings (# / ## / ###), paragraphs, bullet and ordered lists,
 * checklists, blockquotes, fenced code blocks, tables, horizontal rules, inline code, bold, upright
 * emphasis, and safe links (https / http / mailto).
 */

interface ListEntry {
  readonly text: string;
  readonly check: boolean | null;
}

type Block =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly ListEntry[] }
  | { readonly kind: "quote"; readonly text: string }
  | { readonly kind: "code"; readonly language: string; readonly text: string }
  | { readonly kind: "table"; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "rule" };

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^([-*+]|\d+[.)])\s+(.*)$/;
const TASK = /^\[( |x|X)\]\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const FENCE = /^(?:```|~~~)(.*)$/;
const STARTS_BLOCK = /^(?:#{1,6}\s|>|```|~~~|[-*+]\s|\d+[.)]\s)/;

const tableCellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isTableRow = (line: string): boolean => {
  const trimmed = line.trim();
  const firstPipe = trimmed.indexOf("|");
  return trimmed.startsWith("|") && firstPipe > -1 && trimmed.includes("|", firstPipe + 1);
};

const isTableRule = (line: string): boolean =>
  isTableRow(line) && tableCellsOf(line).every((cell) => /^:?-{2,}:?$/.test(cell));

function parseBlocks(source: string): readonly Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const at = (index: number) => (lines[index] ?? "").trim();
  let i = 0;

  while (i < lines.length) {
    const line = at(i);
    if (line === "") {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = line.slice(0, 3);
      const language = (fence[1] ?? "").trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !at(i).startsWith(marker)) {
        body.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ kind: "code", language, text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: Math.min(3, heading[1]?.length ?? 1) as 1 | 2 | 3,
        text: heading[2] ?? "",
      });
      i++;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }

    if (isTableRow(line) && isTableRule(at(i + 1))) {
      const head = tableCellsOf(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isTableRow(at(i))) {
        const cells = tableCellsOf(at(i));
        rows.push(head.map((_, col) => cells[col] ?? ""));
        i++;
      }
      blocks.push({ kind: "table", head, rows });
      continue;
    }

    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && at(i).startsWith(">")) {
        body.push(at(i).replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", text: body.join(" ") });
      continue;
    }

    const first = ITEM.exec(line);
    if (first) {
      const ordered = /^\d/.test(first[1] ?? "");
      const items: ListEntry[] = [];
      while (i < lines.length) {
        const match = ITEM.exec(at(i));
        if (!match || /^\d/.test(match[1] ?? "") !== ordered) break;
        const rest = match[2] ?? "";
        const task = TASK.exec(rest);
        items.push(task ? { text: task[2] ?? "", check: task[1] !== " " } : { text: rest, check: null });
        i++;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    const body: string[] = [];
    while (i < lines.length) {
      const next = at(i);
      if (
        next === "" ||
        STARTS_BLOCK.test(next) ||
        RULE.test(next) ||
        (isTableRow(next) && isTableRule(at(i + 1)))
      ) {
        break;
      }
      body.push(next);
      i++;
    }
    blocks.push({ kind: "paragraph", text: body.join(" ") });
  }

  return blocks;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*|(?<![A-Za-z0-9])_[^_\s][^_]*_(?![A-Za-z0-9]))/g;

function safeLink(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Inline marks: code chips, bold, safe web/mail links, and emphasis kept upright in Inter. */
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
            rel="noreferrer noopener"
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

const HEADING_LOOK: Readonly<Record<1 | 2 | 3, string>> = {
  1: "text-title-sm text-ink not-first:mt-7",
  2: "text-lead text-ink not-first:mt-5.5",
  3: "text-subhead text-ink not-first:mt-4",
};

function BlockView({ block }: { readonly block: Block }) {
  switch (block.kind) {
    case "heading": {
      const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
      return <Tag className={HEADING_LOOK[block.level]}>{inline(block.text)}</Tag>;
    }
    case "paragraph":
      return <p className="text-body text-pretty text-ink-2">{inline(block.text)}</p>;
    case "quote":
      return <blockquote className="border-s-2 border-line-2 ps-4 text-body text-pretty text-ink-3">{inline(block.text)}</blockquote>;
    case "code":
      return block.language ? (
        <div className="overflow-hidden rounded-sm bg-sunken">
          <div className="px-4 pt-2.5 pb-1 text-micro text-ink-3">{block.language}</div>
          <pre className="overflow-x-auto px-4 pt-0.5 pb-3 text-code whitespace-pre-wrap text-ink-2 scrollbar-quiet">
            <code>{block.text}</code>
          </pre>
        </div>
      ) : (
        <pre className="overflow-x-auto rounded-sm bg-sunken px-4 py-3 text-code whitespace-pre-wrap text-ink-2 scrollbar-quiet">
          <code>{block.text}</code>
        </pre>
      );
    case "table":
      return (
        <Card variant="raised" padding="none" clip>
          <div className="overflow-x-auto scrollbar-quiet">
            <table className="w-full border-collapse text-body-sm">
              <thead>
                <tr className="bg-sunken text-ink-3">
                  {block.head.map((cell, cellIdx) => (
                    <th key={String(cellIdx)} scope="col" className="px-3.5 py-2 text-start text-label text-ink-3">
                      {inline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {block.rows.map((row, rowIdx) => (
                  <tr key={String(rowIdx)}>
                    {row.map((cell, cellIdx) => (
                      <td key={String(cellIdx)} className={cn("px-3.5 py-2 text-start align-top", cellIdx === 0 ? "text-ink" : "text-ink-2")}>
                        {inline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      );
    case "rule":
      return <hr className="my-2 border-0 border-t border-line" />;
    case "list": {
      const checklist = block.items.every((item) => item.check !== null);
      if (checklist) {
        return (
          <ul className="flex flex-col gap-1.5">
            {block.items.map((item, index) => (
              <li key={`${String(index)}:${item.text}`} className="flex items-start gap-2.5 text-body">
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
            <li key={`${String(index)}:${item.text}`} className="ps-1 text-pretty">
              {item.check === null ? null : <span className="text-ink-3">{item.check ? "Done · " : "To do · "}</span>}
              {inline(item.text)}
            </li>
          ))}
        </List>
      );
    }
  }
}

export interface SkillMarkdownProps {
  readonly text: string;
  /** Shown when there are no instructions yet. */
  readonly empty?: ReactNode;
  /** Tighter vertical rhythm for template/example blocks. */
  readonly compact?: boolean;
  readonly className?: string;
}

/** Renders a skill's Markdown instructions as calm, readable Inter nodes. */
export function SkillMarkdown({ text, empty = null, compact = false, className }: SkillMarkdownProps) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return <>{empty}</>;
  return (
    <div className={cn("flex max-w-prose min-w-0 flex-col wrap-break-word", compact ? "gap-2.5" : "gap-3.5", className)}>
      {blocks.map((block, index) => (
        <BlockView key={`${String(index)}:${block.kind}`} block={block} />
      ))}
    </div>
  );
}
