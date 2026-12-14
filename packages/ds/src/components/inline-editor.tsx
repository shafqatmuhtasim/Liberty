import { createPortal } from "react-dom";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { ClipboardEvent, ComponentProps, CompositionEvent, FormEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { cn } from "../lib/cn";

export type InlineSegment<T = unknown> =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "token"; readonly key: string; readonly token: T };

export interface EditorSelection {
  readonly start: number;
  readonly end: number;
}

export interface InlineEditorHandle<T = unknown> {
  focus: () => void;
  getSelection: () => EditorSelection;
  setSelection: (selection: EditorSelection) => void;
  replace: (range: EditorSelection, segments: readonly InlineSegment<T>[]) => void;
  insert: (segments: readonly InlineSegment<T>[]) => void;
  clear: () => void;
}

export interface InlineEditorProps<T = unknown>
  extends Omit<ComponentProps<"div">, "children" | "onChange" | "onSubmit" | "aria-label" | "contentEditable" | "ref" | "onKeyDown"> {
  /** Names the text field for screen readers. */
  label: string;
  placeholder?: string;
  segments: readonly InlineSegment<T>[];
  onSegmentsChange: (segments: readonly InlineSegment<T>[], selection: EditorSelection) => void;
  onSelectionChange?: (selection: EditorSelection) => void;
  onSubmit?: () => void;
  renderToken: (token: T, key: string) => ReactNode;
  disabled?: boolean;
  controlsId?: string;
  activeDescendant?: string;
  editorRef?: Ref<InlineEditorHandle<T>>;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Called when the clipboard contains pasted files or screenshots. */
  onPasteFiles?: (files: readonly File[]) => void;
}

interface PortalHost<T> {
  readonly key: string;
  readonly token: T;
  readonly host: HTMLSpanElement;
}

interface DomPoint {
  readonly node: Node;
  readonly offset: number;
}

const TOKEN_ATTR = "data-token-key";
const SENTINEL_ATTR = "data-editor-br";

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function cleanText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
}

/** Merges adjacent text runs, strips empty runs, and normalizes line breaks. */
export function normalizeSegments<T>(segments: readonly InlineSegment<T>[]): InlineSegment<T>[] {
  const out: InlineSegment<T>[] = [];
  for (const segment of segments) {
    if (segment.type === "token") {
      out.push(segment);
      continue;
    }
    const text = cleanText(segment.text);
    if (!text) continue;
    const prev = out.at(-1);
    if (prev && prev.type === "text") {
      out[out.length - 1] = { type: "text", text: prev.text + text };
    } else {
      out.push({ type: "text", text });
    }
  }
  return out;
}

/** Total length in editor coordinates (UTF-16 units for text, 1 unit per token). */
export function segmentsLength<T>(segments: readonly InlineSegment<T>[]): number {
  let total = 0;
  for (const segment of segments) {
    total += segment.type === "text" ? segment.text.length : 1;
  }
  return total;
}

/** Clamps and orders a selection range inside `[0, maxLength]`. */
export function clampSelection(selection: EditorSelection, maxLength: number): EditorSelection {
  const clamp = (value: number) => Math.max(0, Math.min(maxLength, Math.trunc(value)));
  const a = clamp(selection.start);
  const b = clamp(selection.end);
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/** Extracts the segments overlapping `[from, to]` in editor coordinates. */
export function sliceSegments<T>(segments: readonly InlineSegment<T>[], from: number, to: number): InlineSegment<T>[] {
  if (from >= to) return [];
  const out: InlineSegment<T>[] = [];
  let cursor = 0;
  for (const segment of segments) {
    const len = segment.type === "text" ? segment.text.length : 1;
    const segStart = cursor;
    const segEnd = cursor + len;
    cursor = segEnd;
    if (segEnd <= from || segStart >= to) continue;
    if (segment.type === "token") {
      out.push(segment);
    } else {
      const part = segment.text.slice(Math.max(0, from - segStart), Math.min(len, to - segStart));
      if (part) out.push({ type: "text", text: part });
    }
  }
  return out;
}

/** Replaces `[range.start, range.end]` with `replacement` and places the caret right after it. */
export function replaceSegments<T>(
  segments: readonly InlineSegment<T>[],
  range: EditorSelection,
  replacement: readonly InlineSegment<T>[],
): { readonly segments: InlineSegment<T>[]; readonly selection: EditorSelection } {
  const total = segmentsLength(segments);
  const ordered = clampSelection(range, total);
  const inserted = normalizeSegments(replacement);
  const next = normalizeSegments([
    ...sliceSegments(segments, 0, ordered.start),
    ...inserted,
    ...sliceSegments(segments, ordered.end, total),
  ]);
  const caret = ordered.start + segmentsLength(inserted);
  return { segments: next, selection: { start: caret, end: caret } };
}

/** True when there are no tokens and no text characters (including whitespace). */
export function isSegmentsEmpty<T>(segments: readonly InlineSegment<T>[]): boolean {
  return segmentsLength(segments) === 0;
}

/** True when at least one token or non-whitespace character is present. */
export function hasSubmittableSegments<T>(segments: readonly InlineSegment<T>[]): boolean {
  return segments.some((segment) => segment.type === "token" || segment.text.trim().length > 0);
}

/** Serializes segments into plain text, optionally rendering tokens with a formatter. */
export function segmentsToPlainText<T>(segments: readonly InlineSegment<T>[], formatToken?: (token: T) => string): string {
  return segments.map((segment) => (segment.type === "text" ? segment.text : (formatToken ? formatToken(segment.token) : ""))).join("");
}

/** Returns the token ending at `offset`, if a token immediately precedes the caret. */
export function tokenBeforeOffset<T>(segments: readonly InlineSegment<T>[], offset: number): Extract<InlineSegment<T>, { type: "token" }> | null {
  let cursor = 0;
  for (const segment of segments) {
    const len = segment.type === "text" ? segment.text.length : 1;
    if (cursor + len === offset) return segment.type === "token" ? segment : null;
    cursor += len;
  }
  return null;
}

/** Returns the token starting at `offset`, if a token immediately follows the caret. */
export function tokenAtOffset<T>(segments: readonly InlineSegment<T>[], offset: number): Extract<InlineSegment<T>, { type: "token" }> | null {
  let cursor = 0;
  for (const segment of segments) {
    const len = segment.type === "text" ? segment.text.length : 1;
    if (cursor === offset) return segment.type === "token" ? segment : null;
    cursor += len;
  }
  return null;
}

function rangeTouchesToken<T>(segments: readonly InlineSegment<T>[], selection: EditorSelection): boolean {
  const ordered = clampSelection(selection, segmentsLength(segments));
  return sliceSegments(segments, ordered.start, ordered.end).some((segment) => segment.type === "token");
}

function segmentsEqual<T>(a: readonly InlineSegment<T>[], b: readonly InlineSegment<T>[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right || left.type !== right.type) return false;
    if (left.type === "text" && right.type === "text" && left.text !== right.text) return false;
    if (left.type === "token" && right.type === "token" && (left.key !== right.key || left.token !== right.token)) return false;
  }
  return true;
}

/**
 * A `<br>` that is not a typed new line: the sentinel drawn after one, or the placeholder the browser parks at the end
 * of the box or of a line to hold it open. Typed new lines reach the box as text, and a last `<br>` never draws one.
 */
function isLayoutBreak(el: Element): boolean {
  if (el.tagName !== "BR") return false;
  if (el.hasAttribute(SENTINEL_ATTR)) return true;
  let next = el.nextSibling;
  while (next && next.nodeType === 3 && !next.textContent) next = next.nextSibling;
  return !next;
}

/**
 * Takes out the hosts of deleted tokens. An empty one reads as nothing, so the words around it can already match the
 * new segments, yet it would still count as a character under the caret. Removing only the host leaves the caret be.
 */
export function removeStaleHosts(node: Node, keys: ReadonlyMap<string, unknown>): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== 1) continue;
    const key = (child as Element).getAttribute(TOKEN_ATTR);
    if (key === null) removeStaleHosts(child, keys);
    else if (!keys.has(key)) node.removeChild(child);
  }
}

function appendDomNodeSegments<T>(node: Node, lookup: ReadonlyMap<string, T>, out: InlineSegment<T>[]): void {
  if (node.nodeType === 3) {
    const text = cleanText(node.textContent ?? "");
    if (text) out.push({ type: "text", text });
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  if (isLayoutBreak(el)) return;
  const key = el.getAttribute(TOKEN_ATTR);
  if (key !== null) {
    const token = lookup.get(key);
    if (token !== undefined) out.push({ type: "token", key, token });
    return;
  }
  if (el.tagName === "BR") {
    out.push({ type: "text", text: "\n" });
    return;
  }
  const block = el.tagName === "DIV" || el.tagName === "P";
  if (block && el.previousSibling !== null && el.previousSibling.nodeName !== "BR") {
    out.push({ type: "text", text: "\n" });
  }
  const children = Array.from(el.childNodes);
  if (block && children.length === 1 && children[0]?.nodeName === "BR") return;
  for (const child of children) appendDomNodeSegments(child, lookup, out);
}

export function readDomSegments<T>(root: HTMLElement, lookup: ReadonlyMap<string, T>): InlineSegment<T>[] {
  const out: InlineSegment<T>[] = [];
  for (const child of Array.from(root.childNodes)) {
    appendDomNodeSegments(child, lookup, out);
  }
  return normalizeSegments(out);
}

function nodeEditorLength(node: Node): number {
  if (node.nodeType === 3) return (node.textContent ?? "").length;
  if (node.nodeType !== 1) return 0;
  const el = node as Element;
  if (isLayoutBreak(el)) return 0;
  if (el.hasAttribute(TOKEN_ATTR) || el.tagName === "BR") return 1;
  let total = 0;
  for (const child of Array.from(el.childNodes)) total += nodeEditorLength(child);
  return total;
}

export function domPointToEditorOffset(root: HTMLElement, targetNode: Node, targetOffset: number): number | null {
  if (!root.contains(targetNode) && root !== targetNode) return null;
  let offset = 0;
  const walk = (node: Node): boolean => {
    if (node === targetNode) {
      if (node.nodeType === 3) {
        offset += Math.min(targetOffset, (node.textContent ?? "").length);
        return true;
      }
      if (node.nodeType === 1 && (node as Element).hasAttribute(TOKEN_ATTR)) {
        if (targetOffset > 0) offset += 1;
        return true;
      }
      const children = Array.from(node.childNodes);
      for (let i = 0; i < Math.min(targetOffset, children.length); i += 1) {
        const child = children[i];
        if (child) offset += nodeEditorLength(child);
      }
      return true;
    }
    if (node.nodeType === 3) {
      offset += (node.textContent ?? "").length;
      return false;
    }
    if (node.nodeType !== 1) return false;
    const el = node as Element;
    if (isLayoutBreak(el)) return false;
    if (el.hasAttribute(TOKEN_ATTR)) {
      if (el.contains(targetNode)) return true;
      offset += 1;
      return false;
    }
    if (el.tagName === "BR") {
      offset += 1;
      return false;
    }
    for (const child of Array.from(el.childNodes)) {
      if (walk(child)) return true;
    }
    return false;
  };
  walk(root);
  return offset;
}

function readDomSelection(root: HTMLElement, fallbackLength: number): EditorSelection | null {
  const sel = typeof window !== "undefined" ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return null;
  const anchor = domPointToEditorOffset(root, sel.anchorNode as Node, sel.anchorOffset);
  const focus = domPointToEditorOffset(root, sel.focusNode as Node, sel.focusOffset);
  if (anchor === null || focus === null) return null;
  return clampSelection({ start: anchor, end: focus }, fallbackLength);
}

export function editorOffsetToDomPoint(root: HTMLElement, targetOffset: number): DomPoint {
  const children = Array.from(root.childNodes);
  let cursor = 0;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child) continue;
    if (child.nodeType === 3) {
      const len = (child.textContent ?? "").length;
      if (targetOffset <= cursor + len) return { node: child, offset: Math.max(0, targetOffset - cursor) };
      cursor += len;
      continue;
    }
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (isLayoutBreak(el)) {
      if (targetOffset <= cursor) return { node: root, offset: i };
      continue;
    }
    if (el.hasAttribute(TOKEN_ATTR) || el.tagName === "BR") {
      if (targetOffset <= cursor) return { node: root, offset: i };
      cursor += 1;
      if (targetOffset === cursor) {
        const next = children[i + 1];
        if (next && next.nodeType === 3) return { node: next, offset: 0 };
        return { node: root, offset: i + 1 };
      }
    }
  }
  const last = children.at(-1);
  if (last && last.nodeType === 1 && isLayoutBreak(last as Element)) {
    return { node: root, offset: Math.max(0, children.length - 1) };
  }
  return { node: root, offset: children.length };
}

function applyDomSelection(root: HTMLElement, selection: EditorSelection): void {
  const sel = typeof window !== "undefined" ? window.getSelection() : null;
  if (!sel) return;
  const start = editorOffsetToDomPoint(root, selection.start);
  const end = editorOffsetToDomPoint(root, selection.end);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

function buildTokenLookup<T>(segments: readonly InlineSegment<T>[]): Map<string, T> {
  const lookup = new Map<string, T>();
  for (const segment of segments) {
    if (segment.type === "token") lookup.set(segment.key, segment.token);
  }
  return lookup;
}

function portalHostsEqual<T>(a: readonly PortalHost<T>[], b: readonly PortalHost<T>[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right || left.key !== right.key || left.token !== right.token || left.host !== right.host) return false;
  }
  return true;
}

function createTokenHost(key: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.setAttribute(TOKEN_ATTR, key);
  span.className = "mx-px inline-flex align-bottom select-none";
  return span;
}

function reconcileEditorDom<T>(
  root: HTMLElement,
  segments: readonly InlineSegment<T>[],
  cache: Map<string, HTMLSpanElement>,
): PortalHost<T>[] {
  const nextNodes: Node[] = [];
  const nextPortals: PortalHost<T>[] = [];
  const activeKeys = new Set<string>();
  for (const segment of segments) {
    if (segment.type === "text") {
      nextNodes.push(document.createTextNode(segment.text));
      continue;
    }
    activeKeys.add(segment.key);
    const host = cache.get(segment.key) ?? createTokenHost(segment.key);
    cache.set(segment.key, host);
    nextNodes.push(host);
    nextPortals.push({ key: segment.key, token: segment.token, host });
  }
  const tail = segments.at(-1);
  if (tail && tail.type === "text" && tail.text.endsWith("\n")) {
    const br = document.createElement("br");
    br.setAttribute(SENTINEL_ATTR, "true");
    nextNodes.push(br);
  }
  for (const key of Array.from(cache.keys())) {
    if (!activeKeys.has(key)) cache.delete(key);
  }
  root.replaceChildren(...nextNodes);
  return nextPortals;
}

function collectPortals<T>(
  segments: readonly InlineSegment<T>[],
  cache: ReadonlyMap<string, HTMLSpanElement>,
): PortalHost<T>[] {
  const portals: PortalHost<T>[] = [];
  for (const segment of segments) {
    if (segment.type !== "token") continue;
    const host = cache.get(segment.key);
    if (host) portals.push({ key: segment.key, token: segment.token, host });
  }
  return portals;
}

export function clipboardFiles(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const plain = data.getData("text/plain")?.trim() ?? "";
  const hasOsFiles = Array.from(data.types ?? []).includes("Files");
  if (plain !== "" && !hasOsFiles) return [];
  const list = data.files && data.files.length > 0 ? Array.from(data.files) : [];
  if (list.length > 0) return list;
  const fromItems: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (f) fromItems.push(f);
  }
  return fromItems;
}

/**
 * Rich `contenteditable` inline-token editor supporting non-editable token spans (`contentEditable={false}`),
 * bidirectional UTF-16 + token selection mapping, atomic Backspace/Delete over tokens, plain-text-only paste,
 * IME composition safety, and desktop/coarse-pointer Enter behavior.
 */
export function InlineEditor<T = unknown>({
  label,
  placeholder,
  segments,
  onSegmentsChange,
  onSelectionChange,
  onSubmit,
  renderToken,
  disabled = false,
  controlsId,
  activeDescendant,
  editorRef,
  onKeyDown,
  onPasteFiles,
  onFocus,
  onBlur,
  className,
  ...props
}: InlineEditorProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostCacheRef = useRef(new Map<string, HTMLSpanElement>());
  const segmentsRef = useRef(segments);
  const composingRef = useRef(false);
  const pendingSelectionRef = useRef<EditorSelection | null>(null);
  const lastSelectionRef = useRef<EditorSelection>({ start: 0, end: 0 });
  const [portals, setPortals] = useState<readonly PortalHost<T>[]>([]);

  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const currentSelection = useCallback((): EditorSelection => {
    const root = rootRef.current;
    const total = segmentsLength(segmentsRef.current);
    if (root && typeof document !== "undefined" && document.activeElement === root) {
      const read = readDomSelection(root, total);
      if (read) {
        lastSelectionRef.current = read;
        return read;
      }
    }
    return clampSelection(lastSelectionRef.current, total);
  }, []);

  const applyReplacement = useCallback(
    (range: EditorSelection, replacement: readonly InlineSegment<T>[]) => {
      const result = replaceSegments(segmentsRef.current, range, replacement);
      pendingSelectionRef.current = result.selection;
      lastSelectionRef.current = result.selection;
      onSegmentsChange(result.segments, result.selection);
    },
    [onSegmentsChange],
  );

  useImperativeHandle(
    editorRef,
    () => ({
      focus: () => {
        const root = rootRef.current;
        if (!root || disabled) return;
        root.focus();
        const total = segmentsLength(segmentsRef.current);
        const sel = clampSelection(pendingSelectionRef.current ?? lastSelectionRef.current, total);
        applyDomSelection(root, sel);
        pendingSelectionRef.current = null;
      },
      getSelection: currentSelection,
      setSelection: (selection: EditorSelection) => {
        const clamped = clampSelection(selection, segmentsLength(segmentsRef.current));
        lastSelectionRef.current = clamped;
        pendingSelectionRef.current = clamped;
        const root = rootRef.current;
        if (root && typeof document !== "undefined" && document.activeElement === root) {
          applyDomSelection(root, clamped);
          pendingSelectionRef.current = null;
        }
        onSelectionChange?.(clamped);
      },
      replace: applyReplacement,
      insert: (inserted: readonly InlineSegment<T>[]) => {
        applyReplacement(currentSelection(), inserted);
      },
      clear: () => {
        const zero: EditorSelection = { start: 0, end: 0 };
        pendingSelectionRef.current = zero;
        lastSelectionRef.current = zero;
        onSegmentsChange([], zero);
      },
    }),
    [applyReplacement, currentSelection, disabled, onSegmentsChange, onSelectionChange],
  );

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || composingRef.current) return;
    const lookup = buildTokenLookup(segments);
    removeStaleHosts(root, lookup);
    const existing = readDomSegments(root, lookup);
    let nextPortals: PortalHost<T>[];
    if (segmentsEqual(existing, segments)) {
      nextPortals = collectPortals(segments, hostCacheRef.current);
    } else {
      nextPortals = reconcileEditorDom(root, segments, hostCacheRef.current);
    }
    setPortals((prev) => (portalHostsEqual(prev, nextPortals) ? prev : nextPortals));
    const pending = pendingSelectionRef.current;
    if (pending && typeof document !== "undefined" && document.activeElement === root) {
      applyDomSelection(root, clampSelection(pending, segmentsLength(segments)));
      pendingSelectionRef.current = null;
    }
  }, [segments]);

  const emitSelection = useCallback(() => {
    const root = rootRef.current;
    if (!root || composingRef.current || typeof document === "undefined" || document.activeElement !== root) return;
    const next = readDomSelection(root, segmentsLength(segmentsRef.current));
    if (!next) return;
    const prev = lastSelectionRef.current;
    if (prev.start === next.start && prev.end === next.end) return;
    lastSelectionRef.current = next;
    onSelectionChange?.(next);
  }, [onSelectionChange]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onDocSelectionChange = () => {
      emitSelection();
    };
    document.addEventListener("selectionchange", onDocSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", onDocSelectionChange);
    };
  }, [emitSelection]);

  const syncFromDom = () => {
    const root = rootRef.current;
    if (!root || composingRef.current) return;
    const next = readDomSegments(root, buildTokenLookup(segmentsRef.current));
    const total = segmentsLength(next);
    const sel = readDomSelection(root, total) ?? { start: total, end: total };
    lastSelectionRef.current = sel;
    pendingSelectionRef.current = null;
    onSegmentsChange(next, sel);
  };

  const handleBeforeInput = (event: FormEvent<HTMLDivElement>) => {
    if (composingRef.current || disabled) return;
    const input = event.nativeEvent as InputEvent;
    const type = input.inputType;
    const sel = currentSelection();
    if (type === "insertLineBreak" || type === "insertParagraph") {
      event.preventDefault();
      applyReplacement(sel, [{ type: "text", text: "\n" }]);
      return;
    }
    const touches = sel.start !== sel.end && rangeTouchesToken(segmentsRef.current, sel);
    const back = (type === "deleteContentBackward" || type === "deleteWordBackward") && sel.start === sel.end && tokenBeforeOffset(segmentsRef.current, sel.start);
    const fwd = (type === "deleteContentForward" || type === "deleteWordForward") && sel.start === sel.end && tokenAtOffset(segmentsRef.current, sel.start);
    if (touches) {
      event.preventDefault();
      applyReplacement(sel, []);
    } else if (back) {
      event.preventDefault();
      applyReplacement({ start: sel.start - 1, end: sel.start }, []);
    } else if (fwd) {
      event.preventDefault();
      applyReplacement({ start: sel.start, end: sel.start + 1 }, []);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const sel = currentSelection();
    if (event.key === "Backspace" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (sel.start !== sel.end && rangeTouchesToken(segmentsRef.current, sel)) {
        event.preventDefault();
        applyReplacement(sel, []);
      } else if (sel.start === sel.end && tokenBeforeOffset(segmentsRef.current, sel.start)) {
        event.preventDefault();
        applyReplacement({ start: sel.start - 1, end: sel.start }, []);
      }
      return;
    }
    if (event.key === "Delete" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (sel.start !== sel.end && rangeTouchesToken(segmentsRef.current, sel)) {
        event.preventDefault();
        applyReplacement(sel, []);
      } else if (sel.start === sel.end && tokenAtOffset(segmentsRef.current, sel.start)) {
        event.preventDefault();
        applyReplacement({ start: sel.start, end: sel.start + 1 }, []);
      }
      return;
    }
    if (event.key === "Enter") {
      if (!event.shiftKey && !event.altKey && !isCoarsePointer()) {
        event.preventDefault();
        onSubmit?.();
      } else {
        event.preventDefault();
        applyReplacement(sel, [{ type: "text", text: "\n" }]);
      }
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const pasted = clipboardFiles(event.clipboardData);
    if (pasted.length > 0 && onPasteFiles) {
      event.preventDefault();
      if (!disabled && !composingRef.current) onPasteFiles(pasted);
      return;
    }
    event.preventDefault();
    if (disabled || composingRef.current) return;
    const plain = cleanText(event.clipboardData?.getData("text/plain") ?? "");
    if (!plain) return;
    applyReplacement(currentSelection(), [{ type: "text", text: plain }]);
  };

  const handleCompositionEnd = (_event: CompositionEvent<HTMLDivElement>) => {
    composingRef.current = false;
    syncFromDom();
  };

  const empty = isSegmentsEmpty(segments);

  return (
    <>
      <div
        ref={rootRef}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-placeholder={placeholder}
        aria-disabled={disabled || undefined}
        aria-controls={controlsId}
        aria-activedescendant={activeDescendant}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-empty={empty ? "true" : undefined}
        data-placeholder={placeholder}
        onBeforeInput={handleBeforeInput}
        onInput={syncFromDom}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={handleCompositionEnd}
        onKeyUp={emitSelection}
        onMouseUp={emitSelection}
        onFocus={(event) => {
          onFocus?.(event);
          const root = rootRef.current;
          const pending = pendingSelectionRef.current;
          if (root && pending) {
            applyDomSelection(root, clampSelection(pending, segmentsLength(segmentsRef.current)));
            pendingSelectionRef.current = null;
          }
          emitSelection();
        }}
        onBlur={(event) => {
          onBlur?.(event);
        }}
        className={cn(
          "min-h-6 max-h-45 w-full min-w-0 overflow-y-auto bg-transparent pe-2 text-body whitespace-pre-wrap break-words text-ink caret-accent outline-none scrollbar-quiet editor-placeholder",
          "focus-visible:outline-none aria-disabled:opacity-50 pointer-coarse:text-body-lg",
          className,
        )}
        {...props}
      />
      {portals.map(({ key, token, host }) => createPortal(renderToken(token, key), host, key))}
    </>
  );
}
