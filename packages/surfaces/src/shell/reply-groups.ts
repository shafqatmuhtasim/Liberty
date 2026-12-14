import type { ChatMention, ChatMentionData, CoreBlock, ReplyPart } from "@liberty/domain";

export type ReplyGridVariant = "habits" | "metrics";

export type NonTextReplyPart = Exclude<ReplyPart, { readonly part: "text" }>;
export type ImageReplyPart = Extract<ReplyPart, { readonly part: "image" }>;

export type ReplyGroup =
  | { readonly kind: "text"; readonly key: string; readonly text: string; readonly inline?: ChatMentionData }
  | { readonly kind: "images"; readonly key: string; readonly start: number; readonly images: readonly ImageReplyPart[] }
  | { readonly kind: "grid"; readonly key: string; readonly variant: ReplyGridVariant; readonly blocks: readonly CoreBlock[] }
  /** `index` is the part's place in `message.parts`: a saved confirm card is answered by that position. */
  | { readonly kind: "part"; readonly key: string; readonly index: number; readonly part: NonTextReplyPart };

type TextReplyPart = Extract<ReplyPart, { readonly part: "text" }>;
type GridBlockType = "habit_rhythm" | "metric_chart";

function gridTypeOf(part: ReplyPart): GridBlockType | null {
  if (part.part !== "block") return null;
  if (part.block.type === "habit_rhythm" || part.block.type === "metric_chart") return part.block.type;
  return null;
}

function shiftMentions(inline: ChatMentionData | undefined, offset: number): readonly ChatMention[] {
  if (!inline || inline.mentions.length === 0) return [];
  if (offset === 0) return inline.mentions;
  return inline.mentions.map((mention) => ({
    ...mention,
    start: mention.start + offset,
    end: mention.end + offset,
  }));
}

function appendTextGroup(out: ReplyGroup[], part: TextReplyPart, index: number): void {
  const prev = out.at(-1);
  if (prev?.kind !== "text") {
    out.push({
      kind: "text",
      key: `text-${String(index)}`,
      text: part.text,
      ...(part.inline ? { inline: part.inline } : {}),
    });
    return;
  }
  const combinedText = prev.text + part.text;
  const mentions = [...(prev.inline?.mentions ?? []), ...shiftMentions(part.inline, prev.text.length)];
  out[out.length - 1] = {
    kind: "text",
    key: prev.key,
    text: combinedText,
    ...(mentions.length > 0 ? { inline: { version: 1, mentions } } : {}),
  };
}

function flushBlockRun(out: ReplyGroup[], run: { type: GridBlockType; parts: readonly NonTextReplyPart[]; start: number }): void {
  if (run.parts.length >= 2) {
    const blocks = run.parts.map((entry) => (entry as Extract<NonTextReplyPart, { readonly part: "block" }>).block as CoreBlock);
    out.push({
      kind: "grid",
      key: `grid-${run.type}-${String(run.start)}`,
      variant: run.type === "habit_rhythm" ? "habits" : "metrics",
      blocks,
    });
    return;
  }
  const only = run.parts[0];
  if (only) {
    out.push({ kind: "part", key: `part-${String(run.start)}`, index: run.start, part: only });
  }
}

/**
 * Preserves the exact order of `message.parts`, merging only adjacent text parts and grouping
 * runs of 2+ consecutive `habit_rhythm` or `metric_chart` blocks into responsive `WidgetGrid`s.
 */
export function groupReplyParts(parts: readonly ReplyPart[]): readonly ReplyGroup[] {
  const out: ReplyGroup[] = [];
  let i = 0;

  while (i < parts.length) {
    const part = parts[i];
    if (!part) {
      i += 1;
      continue;
    }
    if (part.part === "text") {
      appendTextGroup(out, part, i);
      i += 1;
      continue;
    }
    if (part.part === "image") {
      const start = i;
      const images: ImageReplyPart[] = [];
      while (i < parts.length) {
        const candidate = parts[i];
        if (!candidate || candidate.part !== "image") break;
        images.push(candidate);
        i += 1;
      }
      out.push({ kind: "images", key: `images-${String(start)}`, start, images });
      continue;
    }
    const gridType = gridTypeOf(part);
    if (gridType === null) {
      out.push({ kind: "part", key: `part-${String(i)}`, index: i, part });
      i += 1;
      continue;
    }
    const start = i;
    const grouped: NonTextReplyPart[] = [];
    while (i < parts.length) {
      const candidate = parts[i];
      if (!candidate || gridTypeOf(candidate) !== gridType) break;
      grouped.push(candidate as NonTextReplyPart);
      i += 1;
    }
    flushBlockRun(out, { type: gridType, parts: grouped, start });
  }

  return out;
}
