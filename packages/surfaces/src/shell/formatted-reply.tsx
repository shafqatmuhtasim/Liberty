import { cn } from "@liberty/ds";
import type { ReactNode } from "react";

/** Groups words into stable 3-word phrases so streaming chunks fade in smoothly without re-animating prior text. */
function renderAnimatedRun(text: string, prefix: string, streaming: boolean): ReactNode {
  if (!streaming) return text;
  const tokens = text.match(/\S+\s*|\s+/g);
  if (!tokens || tokens.length === 0) return text;
  const chunks: string[] = [];
  for (let i = 0; i < tokens.length; i += 3) {
    chunks.push(tokens.slice(i, i + 3).join(""));
  }
  return chunks.map((chunk, idx) => (
    <span key={`${prefix}-c-${String(idx)}`} className="stream-chunk">
      {chunk}
    </span>
  ));
}

/** Closes an in-flight bold marker while streaming so raw `**` asterisks never flash mid-phrase. */
function stabilizeInline(text: string, streaming: boolean): string {
  if (!streaming) return text;
  const markers = text.match(/\*\*/g)?.length ?? 0;
  return markers % 2 === 1 ? `${text}**` : text;
}

/**
 * Renders inline formatting (**bold**, `code` as crisp medium weight without monospace, and safe links)
 * strictly in pure Inter (zero serif, zero monospace, zero italics).
 */
function renderInline(rawText: string, streaming: boolean): ReactNode[] {
  const text = stabilizeInline(rawText, streaming);
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const id = key++;
      nodes.push(<span key={String(id)}>{renderAnimatedRun(text.slice(lastIndex, match.index), `t${String(id)}`, streaming)}</span>);
    }
    const token = match[0];
    const id = key++;
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={String(id)} className="text-ink">
          {renderAnimatedRun(token.slice(2, -2), `b${String(id)}`, streaming)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <span key={String(id)} className={cn("rounded-tag bg-sunken px-1.5 py-0.5 text-[0.92em] text-ink", streaming && "stream-chunk")}>
          {token.slice(1, -1)}
        </span>,
      );
    } else if (match[2] && match[3]) {
      nodes.push(
        <a
          key={String(id)}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent", streaming && "stream-chunk")}
        >
          {match[2]}
        </a>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    const id = key++;
    nodes.push(<span key={String(id)}>{renderAnimatedRun(text.slice(lastIndex), `e${String(id)}`, streaming)}</span>);
  }
  return nodes;
}

type Block =
  | { readonly type: "heading"; readonly text: string }
  | { readonly type: "paragraph"; readonly lines: readonly string[] }
  | { readonly type: "ul"; readonly items: readonly string[] }
  | { readonly type: "ol"; readonly items: readonly { readonly num: string; readonly text: string }[] }
  | { readonly type: "quote"; readonly lines: readonly string[] }
  | { readonly type: "table"; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] };

/** The cells of one `| a | b |` line. */
const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isRow = (line: string): boolean => line.trim().startsWith("|") && line.includes("|", line.indexOf("|") + 1);
const isRule = (line: string): boolean => isRow(line) && cellsOf(line).every((cell) => /^:?-{2,}:?$/.test(cell));

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (trimmed === "") {
      i++;
      continue;
    }

    const heading = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (heading?.[1]) {
      blocks.push({ type: "heading", text: heading[1].trim() });
      i++;
      continue;
    }

    if (isRow(trimmed) && isRule(lines[i + 1] ?? "")) {
      const head = cellsOf(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isRow(lines[i] ?? "")) {
        const cells = cellsOf(lines[i] ?? "");
        rows.push(head.map((_, column) => cells[column] ?? ""));
        i++;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const m = /^[-*•]\s+(.+)$/.exec(cur);
        if (!m?.[1]) break;
        items.push(m[1]);
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const m = /^(\d+)[.)]\s+(.+)$/.exec(cur);
        if (!m?.[1] || !m[2]) break;
        items.push({ num: m[1], text: m[2] });
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        if (!cur.startsWith("> ")) break;
        quoteLines.push(cur.slice(2));
        i++;
      }
      blocks.push({ type: "quote", lines: quoteLines });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (cur === "" || /^#{1,3}\s+/.test(cur) || /^[-*•]\s+/.test(cur) || /^\d+[.)]\s+/.test(cur) || cur.startsWith("> ") || (isRow(cur) && isRule(lines[i + 1] ?? ""))) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", lines: paraLines });
    }
  }

  return blocks;
}

/**
 * Formats Liber's text responses with clean editorial spacing, crisp headings,
 * bullet/numbered lists, tables, bold emphasis, and subtle callouts — 100% pure Inter.
 * When `streaming` is true, each new block glides in and each new phrase settles out of a soft blur.
 */
export function FormattedReply({ text, streaming = false }: { readonly text: string; readonly streaming?: boolean }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className="flex flex-col gap-3 text-body leading-relaxed text-ink">
      {blocks.map((block, index) => {
        const blockClass = streaming ? "stream-block" : undefined;
        switch (block.type) {
          case "heading":
            return (
              <p key={String(index)} className={cn("pt-0.5 text-subhead text-ink", blockClass)}>
                {renderInline(block.text, streaming)}
              </p>
            );
          case "paragraph":
            return (
              <p key={String(index)} className={cn("text-body leading-relaxed text-ink", blockClass)}>
                {block.lines.map((line, lineIdx) => (
                  <span key={String(lineIdx)}>
                    {lineIdx > 0 ? <br /> : null}
                    {renderInline(line, streaming)}
                  </span>
                ))}
              </p>
            );
          case "ul":
            return (
              <ul key={String(index)} className="flex flex-col gap-1.5 ps-0.5">
                {block.items.map((item, itemIdx) => (
                  <li key={String(itemIdx)} className={cn("flex items-start gap-2.5 text-body leading-relaxed", blockClass)}>
                    <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink-3" />
                    <span className="min-w-0 flex-1">{renderInline(item, streaming)}</span>
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={String(index)} className="flex flex-col gap-1.5 ps-0.5">
                {block.items.map((item, itemIdx) => (
                  <li key={String(itemIdx)} className={cn("flex items-start gap-2.5 text-body leading-relaxed", blockClass)}>
                    <span className="mt-px min-w-4 shrink-0 text-label text-ink-3 tabular-nums">{item.num}.</span>
                    <span className="min-w-0 flex-1">{renderInline(item.text, streaming)}</span>
                  </li>
                ))}
              </ol>
            );
          case "table":
            return (
              <div key={String(index)} className={cn("overflow-hidden rounded-sm ring-1 ring-line", blockClass)}>
                <div className="overflow-x-auto scrollbar-quiet">
                  <table className="w-full min-w-max border-collapse text-body-sm">
                    <thead>
                      <tr className="bg-rail text-ink-3">
                        {block.head.map((cell, cellIdx) => (
                          <th key={String(cellIdx)} scope="col" className="h-10.5 px-4 text-start text-body-sm">
                            {renderInline(cell, streaming)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.map((row, rowIdx) => (
                        <tr key={String(rowIdx)} className="border-t border-line">
                          {row.map((cell, cellIdx) => (
                            <td key={String(cellIdx)} className={cn("h-10.5 px-4 text-start tabular-nums", cellIdx === 0 && "text-control")}>
                              {renderInline(cell, streaming)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          case "quote":
            return (
              <blockquote key={String(index)} className={cn("border-s-2 border-line-2 ps-3 text-body text-ink-2", blockClass)}>
                {block.lines.map((line, lineIdx) => (
                  <span key={String(lineIdx)}>
                    {lineIdx > 0 ? <br /> : null}
                    {renderInline(line, streaming)}
                  </span>
                ))}
              </blockquote>
            );
        }
      })}
    </div>
  );
}
