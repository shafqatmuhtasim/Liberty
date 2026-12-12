import { Card, ScoreMeter, cn } from "@liberty/ds";
import type { ReactNode } from "react";
import { EntityReference } from "./entity-navigation";
import { CitationChip, splitCitations } from "./reply-citations";
import type { CitationMap } from "./reply-citations";
import { EMPTY_ENTITY_INDEX, splitProseEntities, useReplyEntityIndex } from "./reply-entities";
import type { EntityIndex } from "./reply-entities";

interface InlineContext {
  readonly streaming: boolean;
  readonly citations: CitationMap;
  readonly entities: EntityIndex;
}

const EMPTY_CITATIONS: CitationMap = new Map();
const SCORED_HEADERS = new Set(["fit", "score", "recall", "mastery", "%"]);
const SCORE_CELL_RE = /^(?:100(?:\.0+)?|[1-9]?\d(?:\.\d+)?)%?$/;
const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;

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

function renderPlainRun(text: string, prefix: string, ctx: InlineContext): ReactNode {
  const citeSegments = ctx.streaming ? [{ kind: "text" as const, text }] : splitCitations(text, ctx.citations);
  const nodes: ReactNode[] = [];
  let key = 0;

  for (const citeSeg of citeSegments) {
    if (citeSeg.kind === "citation") {
      nodes.push(<CitationChip key={`${prefix}-cite-${String(key++)}`} citation={citeSeg.citation} />);
      continue;
    }
    const entitySegments = ctx.streaming
      ? [{ kind: "text" as const, text: citeSeg.text }]
      : splitProseEntities(citeSeg.text, ctx.entities);
    for (const seg of entitySegments) {
      const id = key++;
      if (seg.kind === "entity") {
        nodes.push(
          <EntityReference
            key={`${prefix}-ent-${String(id)}`}
            target={seg.entity.target}
            label={seg.entity.name}
            {...(seg.entity.artifactKind ? { artifactKind: seg.entity.artifactKind } : {})}
            variant="link"
          />,
        );
      } else {
        nodes.push(
          <span key={`${prefix}-txt-${String(id)}`}>
            {renderAnimatedRun(seg.text, `${prefix}-${String(id)}`, ctx.streaming)}
          </span>,
        );
      }
    }
  }
  return nodes;
}

function renderInlineToken(match: RegExpExecArray, id: number, ctx: InlineContext): ReactNode {
  const token = match[0];
  if (token.startsWith("**") && token.endsWith("**")) {
    return (
      <strong key={String(id)} className="text-ink">
        {renderPlainRun(token.slice(2, -2), `b${String(id)}`, ctx)}
      </strong>
    );
  }
  if (token.startsWith("`") && token.endsWith("`")) {
    return (
      <span key={String(id)} className={cn("rounded-tag bg-sunken px-1.5 py-0.5 text-[0.92em] text-ink", ctx.streaming && "stream-chunk")}>
        {token.slice(1, -1)}
      </span>
    );
  }
  if (match[2] && match[3]) {
    return (
      <a
        key={String(id)}
        href={match[3]}
        target="_blank"
        rel="noopener noreferrer"
        className={cn("text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent", ctx.streaming && "stream-chunk")}
      >
        {match[2]}
      </a>
    );
  }
  return token;
}

/**
 * Renders inline formatting (**bold**, `code` without monospace, safe links, verified citations,
 * and unambiguous inline entity links) strictly in pure Inter.
 */
function renderInline(rawText: string, ctx: InlineContext): ReactNode[] {
  const text = stabilizeInline(rawText, ctx.streaming);
  const nodes: ReactNode[] = [];
  const pattern = new RegExp(INLINE_TOKEN_RE.source, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const id = key++;
      nodes.push(
        <span key={String(id)}>
          {renderPlainRun(text.slice(lastIndex, match.index), `t${String(id)}`, ctx)}
        </span>,
      );
    }
    nodes.push(renderInlineToken(match, key++, ctx));
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    const id = key++;
    nodes.push(<span key={String(id)}>{renderPlainRun(text.slice(lastIndex), `e${String(id)}`, ctx)}</span>);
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

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isRow = (line: string): boolean => line.trim().startsWith("|") && line.includes("|", line.indexOf("|") + 1);
const isRule = (line: string): boolean => isRow(line) && cellsOf(line).every((cell) => /^:?-{2,}:?$/.test(cell));
const isSpecialLine = (cur: string, next: string): boolean =>
  cur === "" || /^#{1,3}\s+/.test(cur) || /^[-*•]\s+/.test(cur) || /^\d+[.)]\s+/.test(cur) || cur.startsWith("> ") || (isRow(cur) && isRule(next));

function readTable(lines: readonly string[], start: number): { readonly block: Block; readonly next: number } {
  const head = cellsOf(lines[start] ?? "");
  const rows: string[][] = [];
  let i = start + 2;
  while (i < lines.length && isRow(lines[i] ?? "")) {
    const cells = cellsOf(lines[i] ?? "");
    rows.push(head.map((_, column) => cells[column] ?? ""));
    i++;
  }
  return { block: { type: "table", head, rows }, next: i };
}

function readUnordered(lines: readonly string[], start: number): { readonly block: Block; readonly next: number } {
  const items: string[] = [];
  let i = start;
  while (i < lines.length) {
    const m = /^[-*•]\s+(.+)$/.exec((lines[i] ?? "").trim());
    if (!m?.[1]) break;
    items.push(m[1]);
    i++;
  }
  return { block: { type: "ul", items }, next: i };
}

function readOrdered(lines: readonly string[], start: number): { readonly block: Block; readonly next: number } {
  const items: { num: string; text: string }[] = [];
  let i = start;
  while (i < lines.length) {
    const m = /^(\d+)[.)]\s+(.+)$/.exec((lines[i] ?? "").trim());
    if (!m?.[1] || !m[2]) break;
    items.push({ num: m[1], text: m[2] });
    i++;
  }
  return { block: { type: "ol", items }, next: i };
}

function readQuote(lines: readonly string[], start: number): { readonly block: Block; readonly next: number } {
  const quoteLines: string[] = [];
  let i = start;
  while (i < lines.length) {
    const cur = (lines[i] ?? "").trim();
    if (!cur.startsWith("> ")) break;
    quoteLines.push(cur.slice(2));
    i++;
  }
  return { block: { type: "quote", lines: quoteLines }, next: i };
}

function readParagraph(lines: readonly string[], start: number): { readonly block: Block | null; readonly next: number } {
  const paraLines: string[] = [];
  let i = start;
  while (i < lines.length) {
    const cur = (lines[i] ?? "").trim();
    if (isSpecialLine(cur, lines[i + 1] ?? "")) break;
    paraLines.push(cur);
    i++;
  }
  return { block: paraLines.length > 0 ? { type: "paragraph", lines: paraLines } : null, next: i };
}

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = (lines[i] ?? "").trim();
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
    const read = isRow(trimmed) && isRule(lines[i + 1] ?? "")
      ? readTable(lines, i)
      : /^[-*•]\s+/.test(trimmed)
        ? readUnordered(lines, i)
        : /^\d+[.)]\s+/.test(trimmed)
          ? readOrdered(lines, i)
          : trimmed.startsWith("> ")
            ? readQuote(lines, i)
            : readParagraph(lines, i);
    if (read.block) blocks.push(read.block);
    i = read.next;
  }

  return blocks;
}

function stripInlineWrapper(text: string): string {
  return text.trim().replace(/^[*`]+|[*`]+$/g, "").trim();
}

/** Returns true when a markdown table column header explicitly names a 0-100 score metric. */
export function isScoredColumnHeader(header: string): boolean {
  return SCORED_HEADERS.has(stripInlineWrapper(header).toLowerCase());
}

/** Parses an unambiguous 0-100 numeric cell (with optional `%`), or null otherwise. */
export function parseScoreCell(cell: string): number | null {
  const clean = stripInlineWrapper(cell);
  if (!SCORE_CELL_RE.test(clean)) return null;
  const num = Number(clean.replace(/%$/, ""));
  return Number.isFinite(num) && num >= 0 && num <= 100 ? num : null;
}

/**
 * A column gets meters only when its header names a score, every filled cell is a 0-100 number, and the scale is
 * plainly out of 100: a lone column of small numbers might be out of 5 or 10.
 */
export function isScoredColumn(header: string, cells: readonly string[]): boolean {
  if (!isScoredColumnHeader(header)) return false;
  const filled = cells.filter((cell) => stripInlineWrapper(cell) !== "" && !/^[-\u2013\u2014]$/.test(stripInlineWrapper(cell)));
  const scores = filled.map(parseScoreCell);
  if (filled.length === 0 || scores.includes(null)) return false;
  if (stripInlineWrapper(header) === "%" || filled.some((cell) => cell.includes("%"))) return true;
  return scores.some((score) => (score ?? 0) > 10);
}

function MarkdownTable({
  block,
  ctx,
  blockClass,
}: {
  readonly block: Extract<Block, { readonly type: "table" }>;
  readonly ctx: InlineContext;
  readonly blockClass: string | undefined;
}) {
  const scoredCols = block.head.map((header, column) => isScoredColumn(header, block.rows.map((row) => row[column] ?? "")));
  return (
    <div className={cn("@container", blockClass)}>
      <Card variant="raised" padding="none" clip>
        <div className="overflow-x-auto scrollbar-quiet">
          <table className="w-full border-collapse text-body-sm">
            <thead>
              <tr className="bg-rail text-ink-3">
                {block.head.map((cell, cellIdx) => (
                  <th key={String(cellIdx)} scope="col" className="h-10.5 px-4 text-start text-body-sm @max-widget-three:px-3">
                    {renderInline(cell, ctx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr key={String(rowIdx)} className="border-t border-line">
                  {row.map((cell, cellIdx) => {
                    const headerLabel = stripInlineWrapper(block.head[cellIdx] ?? "Score") || "Score";
                    const score = scoredCols[cellIdx] ? parseScoreCell(cell) : null;
                    return (
                      <td key={String(cellIdx)} className={cn("h-11.5 px-4 py-2 text-start tabular-nums @max-widget-three:px-3", cellIdx === 0 && "text-section text-ink")}>
                        {score !== null ? <ScoreMeter value={score} label={`${headerLabel}: ${String(score)}`} /> : renderInline(cell, ctx)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function renderReplyBlock(block: Block, index: number, ctx: InlineContext): ReactNode {
  const blockClass = ctx.streaming ? "stream-block" : undefined;
  switch (block.type) {
    case "heading":
      return (
        <p key={String(index)} className={cn("pt-0.5 text-subhead text-ink", blockClass)}>
          {renderInline(block.text, ctx)}
        </p>
      );
    case "paragraph":
      return (
        <p key={String(index)} className={cn("text-body leading-relaxed text-ink", blockClass)}>
          {block.lines.map((line, lineIdx) => (
            <span key={String(lineIdx)}>
              {lineIdx > 0 ? <br /> : null}
              {renderInline(line, ctx)}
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
              <span className="min-w-0 flex-1">{renderInline(item, ctx)}</span>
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
              <span className="min-w-0 flex-1">{renderInline(item.text, ctx)}</span>
            </li>
          ))}
        </ol>
      );
    case "table":
      return <MarkdownTable key={String(index)} block={block} ctx={ctx} blockClass={blockClass} />;
    case "quote":
      return (
        <blockquote key={String(index)} className={cn("border-s-2 border-line-2 ps-3 text-body text-ink-2", blockClass)}>
          {block.lines.map((line, lineIdx) => (
            <span key={String(lineIdx)}>
              {lineIdx > 0 ? <br /> : null}
              {renderInline(line, ctx)}
            </span>
          ))}
        </blockquote>
      );
  }
}

export interface FormattedReplyProps {
  readonly text: string;
  readonly streaming?: boolean;
  readonly citations?: CitationMap;
  readonly entityIndex?: EntityIndex;
}

/**
 * Formats Liber's text responses with clean editorial spacing, crisp headings,
 * bullet/numbered lists, scored tables, bold emphasis, verified citations, and inline entity links — 100% pure Inter.
 */
export function FormattedReply({ text, streaming = false, citations = EMPTY_CITATIONS, entityIndex }: FormattedReplyProps) {
  const liveEntities = useReplyEntityIndex();
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;

  const ctx: InlineContext = {
    streaming,
    citations,
    entities: streaming ? EMPTY_ENTITY_INDEX : (entityIndex ?? liveEntities),
  };

  return (
    <div className="flex flex-col gap-3 text-body leading-relaxed text-ink">
      {blocks.map((block, index) => renderReplyBlock(block, index, ctx))}
    </div>
  );
}
