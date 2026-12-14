import { ATTACHED_MARK, IMAGE_ATTACHMENT_MIMES } from "@liberty/domain";
export { ATTACHED_MARK };
import type { ImageAttachmentInput, ImageAttachmentMime } from "@liberty/domain";
import { browserDevice } from "@liberty/client";
import type { ViewContext } from "@liberty/client";

/**
 * Context the owner chooses to send with one message: a text file, a parsed document (PDF/DOCX/XLSX),
 * or an image sent natively for vision alongside an optional caption.
 */

/** How much of anything goes into a message. Every limit is stated to the owner when it bites. */
export const LIMITS = {
  files: 4,
  /** The most of a plain-text file that is read at all. */
  readBytes: 96 * 1024,
  charsPerFile: 12000,
  charsTotal: 24000,
  caption: 400,
  name: 80,
  /** Compressed base64-decoded byte limit per image. */
  maxImageBytes: 4 * 1024 * 1024,
  /** Raw pre-compression byte limit per image file. */
  maxImageInputBytes: 12 * 1024 * 1024,
  /** Maximum uploaded document size sent to server text extraction. */
  maxDocBytes: 15 * 1024 * 1024,
} as const;

export const IMAGE_NOTE = "Liber sees this image directly alongside any caption you add.";

export interface TextAttachment {
  readonly id: string;
  readonly kind: "text";
  readonly name: string;
  readonly size: number;
  /** What goes to Liber, already cut to the limits. */
  readonly text: string;
  readonly truncated: boolean;
  /** Optional metadata summary such as `"3 pages"` or `"2 sheets"`. */
  readonly detail?: string;
}

export interface ImageAttachment {
  readonly id: string;
  readonly kind: "image";
  readonly name: string;
  readonly size: number;
  readonly mime: ImageAttachmentMime;
  /** Base64 image bytes (no data URL prefix). */
  readonly data: string;
  /** Data URL rendered directly for composer thumbnail previews. */
  readonly previewUrl: string;
  /** Optional owner caption sent beside the image. */
  readonly caption: string;
}

export type Attachment = TextAttachment | ImageAttachment;

export type Read = { readonly ok: true; readonly attachment: Attachment } | { readonly ok: false; readonly name: string; readonly reason: string };

/** The part of a File that is read. A slice is read cleanly without holding arbitrary huge files. */
export interface PickedFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export type ExtractDocumentResult =
  | { readonly ok: true; readonly text: string; readonly truncated: boolean; readonly detail?: string }
  | { readonly ok: false; readonly error: string };

export type ExtractDocumentFn = (file: PickedFile, maxChars: number) => Promise<ExtractDocumentResult>;

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "ini", "env", "xml", "html", "htm", "css", "scss",
  "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cs", "php", "sql", "sh",
  "ps1", "bat", "log", "diff", "patch", "svg", "tex", "rst", "conf", "cfg",
]);
const TEXT_MIMES = new Set(["application/json", "application/xml", "application/x-yaml", "application/yaml", "application/toml", "application/x-sh", "image/svg+xml"]);
const IMAGE_MIMES: ReadonlySet<string> = new Set(IMAGE_ATTACHMENT_MIMES);
const DOCUMENT_EXTENSIONS = new Set(["pdf", "docx", "xlsx"]);
const DOCUMENT_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const KNOWN_BINARY: Readonly<Record<string, string>> = {
  doc: "old .doc Word files",
  xls: "old .xls spreadsheets",
  ppt: "slide decks",
  pptx: "slide decks",
  zip: "archives",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
  mp4: "video",
  mov: "video",
  exe: "programs",
};

/** The file types the picker offers. Anything else can still be dropped in and is explained, not silently skipped. */
export const ACCEPT = [
  ...[...TEXT_EXTENSIONS].map((ext) => `.${ext}`),
  ".pdf",
  ".docx",
  ".xlsx",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
].join(",");

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/** A name safe to put on one line: no line breaks, no runs of space, short. */
export const cleanName = (name: string): string => {
  const flat = name.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  const base = flat === "" ? "untitled" : flat;
  return base.length > LIMITS.name ? `${base.slice(0, LIMITS.name - 1)}…` : base;
};

export const sizeWords = (bytes: number): string =>
  bytes < 1024 ? `${String(bytes)} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export type Kind = "text" | "image" | "document" | { readonly refuse: string };

const IMAGE_EXT_MIME: Readonly<Record<string, ImageAttachmentMime>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

const resolvedImageMime = (file: Pick<PickedFile, "name" | "type">): ImageAttachmentMime | null => {
  const mime = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
  if (IMAGE_MIMES.has(mime)) return mime as ImageAttachmentMime;
  const ext = extensionOf(file.name);
  return IMAGE_EXT_MIME[ext] ?? null;
};

/** What a file is, from its type and name alone. Nothing is read to decide. */
export function classify(file: Pick<PickedFile, "name" | "type">): Kind {
  const mime = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
  const ext = extensionOf(file.name);
  if (resolvedImageMime(file)) return "image";
  if (mime.startsWith("image/") && mime !== "image/svg+xml") return { refuse: "Liber supports PNG, JPEG, GIF, and WebP images." };
  if (DOCUMENT_MIMES.has(mime) || DOCUMENT_EXTENSIONS.has(ext)) return "document";
  if (mime.startsWith("text/") || TEXT_MIMES.has(mime) || TEXT_EXTENSIONS.has(ext)) return "text";
  const known = KNOWN_BINARY[ext];
  if (known) return { refuse: `Liber can’t read ${known} here. Convert to .docx/.xlsx/.pdf or paste the text that matters.` };
  return { refuse: "Liber reads text files, PDF/DOCX/XLSX documents, and PNG/JPEG/GIF/WebP images." };
}

/** True when the decoded bytes read like text: no NUL, few control characters, no run of replacement characters. */
export function looksLikeText(sample: string): boolean {
  if (sample.length === 0) return true;
  let bad = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const code = sample.charCodeAt(i);
    if (code === 0) return false;
    if (code === 0xfffd || (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12)) bad += 1;
  }
  return bad / sample.length < 0.02;
}

/** Cuts text to a character limit without splitting a surrogate pair. */
export function cut(text: string, limit: number): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  const last = text.charCodeAt(limit - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit;
  return { text: text.slice(0, end), truncated: true };
}

const newId = (): string => globalThis.crypto.randomUUID();

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === "function") {
    const CHUNK = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += CHUNK) {
      parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
    }
    return globalThis.btoa(parts.join(""));
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += BASE64_ALPHABET[(triplet >> 18) & 63] ?? "";
    out += BASE64_ALPHABET[(triplet >> 12) & 63] ?? "";
    out += i + 1 < bytes.length ? (BASE64_ALPHABET[(triplet >> 6) & 63] ?? "") : "=";
    out += i + 2 < bytes.length ? (BASE64_ALPHABET[triplet & 63] ?? "") : "=";
  }
  return out;
}

async function normalizeImageBytes(
  rawBytes: Uint8Array,
  rawMime: ImageAttachmentMime,
): Promise<{ readonly mime: ImageAttachmentMime; readonly data: string; readonly size: number }> {
  if (rawMime !== "image/gif" && typeof createImageBitmap === "function" && typeof document !== "undefined") {
    let bitmap: ImageBitmap | null = null;
    try {
      const copy = new Uint8Array(rawBytes.byteLength);
      copy.set(rawBytes);
      bitmap = await createImageBitmap(new Blob([copy], { type: rawMime }));
      const maxDim = Math.max(bitmap.width, bitmap.height);
      if (maxDim > 1600 || rawBytes.byteLength > 1_500_000) {
        const scale = Math.min(1, 1600 / maxDim);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const outMime: ImageAttachmentMime = rawMime === "image/png" ? "image/webp" : rawMime;
          const compressed = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, 0.86));
          if (compressed && compressed.size > 0 && compressed.size < rawBytes.byteLength) {
            const compressedBytes = new Uint8Array(await compressed.arrayBuffer());
            const finalMime = (IMAGE_MIMES.has(compressed.type) ? compressed.type : outMime) as ImageAttachmentMime;
            return { mime: finalMime, data: bytesToBase64(compressedBytes), size: compressedBytes.byteLength };
          }
        }
      }
    } catch {
      // Fall back to original image bytes when canvas decoding is unavailable.
    } finally {
      bitmap?.close();
    }
  }
  return { mime: rawMime, data: bytesToBase64(rawBytes), size: rawBytes.byteLength };
}

export async function defaultExtractDocument(file: PickedFile, maxChars: number): Promise<ExtractDocumentResult> {
  try {
    const buffer = await file.slice(0, file.size).arrayBuffer();
    const res = await fetch(
      `/api/v1/chat/extract?name=${encodeURIComponent(cleanName(file.name))}&maxChars=${String(maxChars)}`,
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": file.type || "application/octet-stream",
          "x-liberty-device": browserDevice(),
        },
        body: buffer,
        cache: "no-store",
      },
    );
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; truncated?: boolean; detail?: string; error?: string };
    if (!res.ok || !json.ok || typeof json.text !== "string") {
      return { ok: false, error: typeof json.error === "string" ? json.error : "Couldn’t extract text from this document." };
    }
    return {
      ok: true,
      text: json.text,
      truncated: Boolean(json.truncated),
      ...(typeof json.detail === "string" && json.detail ? { detail: json.detail } : {}),
    };
  } catch {
    return { ok: false, error: "Couldn’t reach the server to read this document." };
  }
}

/**
 * Reads one picked/pasted/dropped file for this message:
 * - Images are encoded as base64 (downscaled/compressed when huge) and sent natively as vision parts.
 * - PDF/DOCX/XLSX documents are extracted server-side into bounded reference text without persisting raw binaries.
 * - Plain-text files are read locally from a bounded UTF-8 slice.
 */
export async function readAttachment(
  file: PickedFile,
  room: number,
  options: { readonly extractDocument?: ExtractDocumentFn } = {},
): Promise<Read> {
  const name = cleanName(file.name);
  const kind = classify(file);
  if (typeof kind === "object") return { ok: false, name, reason: kind.refuse };

  if (kind === "image") {
    if (file.size === 0) return { ok: false, name, reason: "This image is empty." };
    if (file.size > LIMITS.maxImageInputBytes) {
      return { ok: false, name, reason: `Images must be under ${String(LIMITS.maxImageInputBytes / (1024 * 1024))} MB.` };
    }
    const mime = resolvedImageMime(file);
    if (!mime) return { ok: false, name, reason: "Liber supports PNG, JPEG, GIF, and WebP images." };
    let rawBytes: Uint8Array;
    try {
      rawBytes = new Uint8Array(await file.slice(0, file.size).arrayBuffer());
    } catch {
      return { ok: false, name, reason: "Couldn’t read this image." };
    }
    if (rawBytes.byteLength === 0) return { ok: false, name, reason: "This image is empty." };
    const normalized = await normalizeImageBytes(rawBytes, mime);
    if (normalized.size > LIMITS.maxImageBytes) {
      return { ok: false, name, reason: `Image is still over ${String(LIMITS.maxImageBytes / (1024 * 1024))} MB after compression.` };
    }
    return {
      ok: true,
      attachment: {
        id: newId(),
        kind: "image",
        name,
        size: normalized.size,
        mime: normalized.mime,
        data: normalized.data,
        previewUrl: `data:${normalized.mime};base64,${normalized.data}`,
        caption: "",
      },
    };
  }

  if (file.size === 0) return { ok: false, name, reason: "This file is empty." };
  if (room <= 0) return { ok: false, name, reason: "This message already carries as much file text as it can." };

  if (kind === "document") {
    if (file.size > LIMITS.maxDocBytes) {
      return { ok: false, name, reason: `Documents must be under ${String(LIMITS.maxDocBytes / (1024 * 1024))} MB.` };
    }
    const extractFn = options.extractDocument ?? defaultExtractDocument;
    const cap = Math.min(LIMITS.charsPerFile, room);
    const extracted = await extractFn(file, cap);
    if (!extracted.ok) return { ok: false, name, reason: extracted.error };
    const cutText = cut(extracted.text, cap);
    if (cutText.text.trim() === "") return { ok: false, name, reason: "This document has no readable text." };
    return {
      ok: true,
      attachment: {
        id: newId(),
        kind: "text",
        name,
        size: file.size,
        text: cutText.text,
        truncated: extracted.truncated || cutText.truncated,
        ...(extracted.detail ? { detail: extracted.detail } : {}),
      },
    };
  }

  let decoded: string;
  try {
    const bytes = await file.slice(0, LIMITS.readBytes).arrayBuffer();
    decoded = new TextDecoder("utf-8").decode(bytes);
  } catch {
    return { ok: false, name, reason: "Couldn’t read this file." };
  }
  const cutOffByBytes = file.size > LIMITS.readBytes;
  // A slice can end in the middle of a character; that one broken tail is not a sign of binary content.
  const sample = cutOffByBytes ? decoded.replace(/�$/, "") : decoded;
  if (!looksLikeText(sample)) return { ok: false, name, reason: "This doesn’t read as text, so it can’t go along." };
  const cutText = cut(sample.replace(/\r\n/g, "\n").replace(/^﻿/, ""), Math.min(LIMITS.charsPerFile, room));
  if (cutText.text.trim() === "") return { ok: false, name, reason: "This file has no readable text." };
  return {
    ok: true,
    attachment: { id: newId(), kind: "text", name, size: file.size, text: cutText.text, truncated: cutText.truncated || cutOffByBytes },
  };
}

/** How many characters of file text the message already carries. */
export const usedChars = (attachments: readonly Attachment[]): number => attachments.reduce((sum, a) => sum + (a.kind === "text" ? a.text.length : 0), 0);

export const remainingChars = (attachments: readonly Attachment[]): number => LIMITS.charsTotal - usedChars(attachments);

/** What the owner is told about one attachment: what of it Liber gets. */
export function honestLine(attachment: Attachment): string {
  if (attachment.kind === "image") return attachment.caption.trim() === "" ? "Image sent natively to Liber." : "Image and your caption go along.";
  const prefix = attachment.detail ? `${attachment.detail} · ` : "";
  return attachment.truncated
    ? `${prefix}First ${attachment.text.length.toLocaleString("en")} characters go along.`
    : `${prefix}All extracted text goes along.`;
}

const fenceFor = (text: string): string => {
  let longest = 0;
  for (const run of text.match(/~+/g) ?? []) longest = Math.max(longest, run.length);
  return "~".repeat(Math.max(4, longest + 1));
};

function block(attachment: Attachment): string {
  const name = cleanName(attachment.name);
  if (attachment.kind === "image") {
    const caption = attachment.caption.trim().replace(/\s+/g, " ").slice(0, LIMITS.caption);
    return [`[image] ${name} · ${sizeWords(attachment.size)}`, caption === "" ? "No caption was given." : `Caption: ${caption}`].join("\n");
  }
  const fence = fenceFor(attachment.text);
  const shown = attachment.truncated ? `first ${attachment.text.length.toLocaleString("en")} characters` : "whole file";
  return [`[file] ${name} · ${sizeWords(attachment.size)} · ${shown}`, fence, attachment.text.replace(/\n$/, ""), fence].join("\n");
}

/** Maps image attachments into wire `ImageAttachmentInput` payloads for multimodal turns. */
export function imageInputsOf(attachments: readonly Attachment[]): readonly ImageAttachmentInput[] {
  return attachments
    .filter((a): a is ImageAttachment => a.kind === "image" && a.data !== "")
    .map((img) => ({
      name: cleanName(img.name),
      mime: img.mime,
      data: img.data,
      size: img.size,
      ...(img.caption.trim() ? { caption: img.caption.trim().slice(0, LIMITS.caption) } : {}),
    }));
}

/**
 * The message text as it is sent: what was typed, then any text-file/document attachments under ATTACHED_MARK.
 * Image attachments go natively in `UserInput.images`, unless `includeImageNotes` is true (e.g. stateless temporary chat).
 */
export function composeMessage(text: string, attachments: readonly Attachment[], includeImageNotes = false): string {
  const included = includeImageNotes ? attachments : attachments.filter((a) => a.kind === "text");
  if (included.length === 0) return text;
  return `${text}\n\n${ATTACHED_MARK}\n\n${included.map(block).join("\n\n")}`;
}

/** A sent message taken apart again: the owner's words, and the name line of each attachment. */
export function splitAttached(text: string): { readonly words: string; readonly attached: readonly string[] } {
  const at = text.indexOf(`\n\n${ATTACHED_MARK}`);
  if (at < 0) return { words: text, attached: [] };
  const attached = text
    .slice(at)
    .split("\n")
    .filter((line) => line.startsWith("[file] ") || line.startsWith("[image] "))
    .map((line) => line.replace(/^\[(file|image)\] /, (_all, tag: string) => `${tag === "image" ? "Image" : "File"}: `));
  return { words: text.slice(0, at), attached };
}

export type ContextPart = "room" | "space" | "page";

export interface ContextChip {
  readonly part: ContextPart;
  /** What it is, for a screen reader: "Room", "Space" or "Page". */
  readonly kind: string;
  readonly label: string;
}

/** A tab id as words: "ai-brain" reads "Ai brain", while a label someone already wrote is kept as it is. */
export function crumbWords(value: string): string {
  if (/[A-Z\s]/.test(value)) return value;
  const words = value.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const present = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

/** The page's own crumbs: the track, the tab, the skill, open artifact and the thing open in it. */
export function pageCrumbs(view: ViewContext): readonly string[] {
  return [view.trackGoal, view.tab ? crumbWords(view.tab) : null, view.subskillName, view.itemTitle, view.activeArtifactTitle].filter(present);
}

/** What Liber would be shown with the next message, as removable pieces: the room, the Space, and the page open in it. */
export function contextChips(view: ViewContext, roomName: string, spaceName: string | null): readonly ContextChip[] {
  const chips: ContextChip[] = [{ part: "room", kind: "Room", label: roomName }];
  const space = present(view.spaceName) ? view.spaceName : spaceName;
  if (present(space)) chips.push({ part: "space", kind: "Space", label: space });
  const page = pageCrumbs(view);
  if (page.length > 0) chips.push({ part: "page", kind: "Page", label: page.join(" · ") });
  return chips;
}

/**
 * The view context a message carries once the owner has removed some of it. Everything removed is really left out:
 * the Space's id goes with its name, the page's ids with its titles. When nothing is left, there is no context at all.
 * The room is the one required field, so removing it leaves it empty and keeps the rest.
 */
export function applyContext(view: ViewContext, dropped: ReadonlySet<ContextPart>): ViewContext | undefined {
  if (dropped.size === 0) return view;
  const hasSpace = present(view.spaceId) || present(view.spaceName);
  const hasPage = pageCrumbs(view).length > 0 || present(view.trackId) || present(view.subskillId) || present(view.activeArtifactId);
  const keepRoom = !dropped.has("room");
  const keepSpace = hasSpace && !dropped.has("space");
  const keepPage = hasPage && !dropped.has("page");
  if (!keepRoom && !keepSpace && !keepPage) return undefined;
  return {
    room: keepRoom ? view.room : "",
    ...(keepSpace && view.spaceId !== undefined ? { spaceId: view.spaceId } : {}),
    ...(keepSpace && view.spaceName !== undefined ? { spaceName: view.spaceName } : {}),
    ...(keepPage && view.tab !== undefined ? { tab: view.tab } : {}),
    ...(keepPage && view.trackId !== undefined ? { trackId: view.trackId } : {}),
    ...(keepPage && view.trackGoal !== undefined ? { trackGoal: view.trackGoal } : {}),
    ...(keepPage && view.subskillId !== undefined ? { subskillId: view.subskillId } : {}),
    ...(keepPage && view.subskillName !== undefined ? { subskillName: view.subskillName } : {}),
    ...(keepPage && view.itemTitle !== undefined ? { itemTitle: view.itemTitle } : {}),
    ...(keepPage && view.activeArtifactId !== undefined ? { activeArtifactId: view.activeArtifactId } : {}),
    ...(keepPage && view.activeArtifactTitle !== undefined ? { activeArtifactTitle: view.activeArtifactTitle } : {}),
    ...(keepPage && view.activeArtifactKind !== undefined ? { activeArtifactKind: view.activeArtifactKind } : {}),
    ...(keepPage && view.activeArtifactRev !== undefined ? { activeArtifactRev: view.activeArtifactRev } : {}),
  };
}
