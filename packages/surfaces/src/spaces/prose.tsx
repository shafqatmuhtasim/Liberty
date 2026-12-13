import { CheckCircleIcon, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/*
 * Markdown, read: the few shapes a working doc needs, drawn in Inter as React nodes. Nothing is parsed into HTML,
 * so nothing can run: headings, lists, checklists, quotes, fenced blocks, rules, bold, inline code and links.
 * There is no italic face in Liberty, so emphasis keeps its words and drops its slant.
 */

interface ListEntry {
  readonly text: string;
  /** null for a plain item; true or false for a checklist row. */
  readonly check: boolean | null;
}

type Block =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly ListEntry[] }
  | { readonly kind: "quote"; readonly text: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "rule" };

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^([-*+]|\d+[.)])\s+(.*)$/;
const TASK = /^\[( |x|X)\]\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const STARTS_BLOCK = /^(?:#{1,6}\s|>|```|[-*+]\s|\d+[.)]\s)/;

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
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !at(i).startsWith("```")) {
        body.push(lines[i] ?? "");
        i++;
      }
      i++;
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", level: Math.min(3, heading[1]?.length ?? 1) as 1 | 2 | 3, text: heading[2] ?? "" });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i++;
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
      if (next === "" || STARTS_BLOCK.test(next) || RULE.test(next)) break;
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
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Inline marks inside a line: code chips, bold, links (web and mail only), and emphasis kept upright. */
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
        <code key={key} className="rounded-2xs bg-sunken px-1.25 py-px text-body-sm text-ink">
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
      out.push(<span key={key}>{inline(token.slice(1, -1))}</span>);
    }
    last = start + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const HEADING_LOOK: Readonly<Record<1 | 2 | 3, string>> = {
  1: "text-title-sm text-ink not-first:mt-8",
  2: "text-lead text-ink not-first:mt-7",
  3: "text-subhead text-ink not-first:mt-5",
};

function BlockView({ block }: { block: Block }) {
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
      return <pre className="overflow-x-auto rounded-sm bg-sunken px-4 py-3 text-body-sm whitespace-pre-wrap text-ink-2 scrollbar-quiet">{block.text}</pre>;
    case "rule":
      return <hr className="my-2 border-line" />;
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
        <List className={cn("flex flex-col gap-1.25 ps-5.5 text-body text-ink-2 marker:text-ink-4", block.ordered ? "list-decimal marker:tabular-nums" : "list-disc")}>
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

export interface ProseProps {
  readonly text: string;
  /** Shown when there are no words yet. */
  readonly empty?: ReactNode;
  /** Tighter rhythm, for a rationale or a note inside a card. */
  readonly compact?: boolean;
  /** Omit a leading `# H1` whose plain text matches this title so a page header and Markdown doc never repeat the same heading. */
  readonly hideTitle?: string;
  readonly className?: string;
}

/** A Markdown doc as calm, readable Inter: a comfortable measure, quiet headings and generous rhythm. */
export function Prose({ text, empty = null, compact = false, hideTitle, className }: ProseProps) {
  const all = parseBlocks(text);
  const first = all[0];
  const skipFirst =
    hideTitle !== undefined &&
    first?.kind === "heading" &&
    first.level === 1 &&
    first.text.trim().toLowerCase() === hideTitle.trim().toLowerCase();
  const blocks = skipFirst ? all.slice(1) : all;
  if (blocks.length === 0) return <>{empty}</>;
  return (
    <div className={cn("flex max-w-prose min-w-0 flex-col wrap-break-word", compact ? "gap-2.5" : "gap-3.5", className)}>
      {blocks.map((block, index) => (
        <BlockView key={`${String(index)}:${block.kind}`} block={block} />
      ))}
    </div>
  );
}
