import { ArrowUpIcon, StopIcon } from "../icons/glyphs";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, DragEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { cn } from "../lib/cn";
import { clipboardFiles, hasSubmittableSegments, InlineEditor, segmentsToPlainText } from "./inline-editor";
import type { EditorSelection, InlineEditorHandle, InlineSegment } from "./inline-editor";

export type ComposerMenuPlacement = "top" | "bottom";

export interface ComposerProps<T = unknown>
  extends Omit<ComponentProps<"form">, "onSubmit" | "children" | "aria-label" | "onKeyDown"> {
  /** Names the text field for screen readers, for example "Message Liber". */
  label: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Called with the trimmed text when submitted. The field clears after it. */
  onSend: (text: string) => void;
  /** Optional stop handler when Liber is actively streaming a reply. */
  running?: boolean;
  onStop?: () => void;
  disabled?: boolean;
  sendLabel?: string;
  /** Floating menu (such as / skills or @ mentions) anchored directly to the composer. */
  menu?: ReactNode;
  /** Anchor floating menu above (docked chat) or below (centered New Chat). */
  menuPlacement?: ComposerMenuPlacement;
  /** Taller 52px minimum height for the centered New Chat composer. */
  tall?: boolean;
  /** Context that goes with the message, shown inside the box above the field: chips for attached context or files. */
  above?: ReactNode;
  /** Inline tinted tokens (such as active /skill or @mention chips) rendered inline before the text area. */
  tokens?: ReactNode;
  /** Quiet controls at the start of the bottom row: the + menu and the model name. */
  controls?: ReactNode;
  /** Mode chips after the controls in the bottom row, such as a removable Plan chip. */
  trailing?: ReactNode;
  /** Key handler fired before Composer's own Enter/Shift+Enter send handling; call preventDefault() to intercept (e.g. menu nav). */
  onTextareaKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Active menu option id for accessible combobox/menu navigation. */
  activeDescendant?: string;
  /** Ref forwarded to the underlying textarea for focus/cursor control. */
  textareaRef?: Ref<HTMLTextAreaElement>;
  /** Enable rich inline-token contenteditable mode via InlineEditor. */
  rich?: boolean;
  segments?: readonly InlineSegment<T>[];
  onSegmentsChange?: (segments: readonly InlineSegment<T>[], selection: EditorSelection) => void;
  onSelectionChange?: (selection: EditorSelection) => void;
  renderToken?: (token: T, key: string) => ReactNode;
  editorRef?: Ref<InlineEditorHandle<T>>;
  onEditorKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** ID of the popup SuggestionList listbox paired with aria-controls in rich mode. */
  controlsId?: string;
  /** Called when clipboard contains pasted images or files. */
  onPasteFiles?: (files: readonly File[]) => void;
  /** Called when files are dropped onto the composer. */
  onDropFiles?: (files: readonly File[]) => void;
  /** True when attached files/images are ready to send even if the text box is empty. */
  hasAttachments?: boolean;
}

const MAX_HEIGHT_PX = 192;

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function assignRef<R>(ref: Ref<R> | undefined, node: R | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) (ref as { current: R | null }).current = node;
}

function defaultRenderToken<T>(token: T): ReactNode {
  return String(token);
}

const noopSegmentsChange = () => undefined;

/**
 * One white box: a hairline, one soft lift, an auto-growing multiline field (or rich InlineEditor) on top and,
 * under it, a quiet row of controls (the + menu, the model, mode chips) with the send key at the end.
 */
export function Composer<T = unknown>({
  label,
  placeholder = "Message Liber",
  value,
  defaultValue = "",
  onValueChange,
  onSend,
  running = false,
  onStop,
  disabled = false,
  sendLabel = "Send",
  menu,
  menuPlacement = "top",
  tall = false,
  above,
  tokens,
  controls,
  trailing,
  onTextareaKeyDown,
  activeDescendant,
  textareaRef,
  rich = false,
  segments,
  onSegmentsChange,
  onSelectionChange,
  renderToken,
  editorRef,
  onEditorKeyDown,
  controlsId,
  onPasteFiles,
  onDropFiles,
  hasAttachments = false,
  className,
  ...props
}: ComposerProps<T>) {
  const [inner, setInner] = useState(defaultValue);
  const [dropping, setDropping] = useState(false);
  const dragDepthRef = useRef(0);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const innerEditor = useRef<InlineEditorHandle<T> | null>(null);
  const draft = value ?? inner;
  const activeSegments = segments ?? [];
  const canSend = (rich ? hasSubmittableSegments(activeSegments) : draft.trim().length > 0) || hasAttachments;

  const hasDraggedFiles = (event: DragEvent<HTMLFormElement>): boolean =>
    Boolean(onDropFiles && Array.from(event.dataTransfer?.types ?? []).includes("Files"));

  const handleDragEnter = (event: DragEvent<HTMLFormElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDropping(true);
  };

  const handleDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!dropping) setDropping(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (!onDropFiles) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropping(false);
    void event;
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!onDropFiles) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    dragDepthRef.current = 0;
    setDropping(false);
    if (files.length === 0) return;
    event.preventDefault();
    if (!disabled && !running) onDropFiles(files);
  };

  const changeText = (next: string) => {
    setInner(next);
    onValueChange?.(next);
  };

  const fit = useCallback(() => {
    const node = area.current;
    if (!node || rich) return;
    node.style.height = "auto";
    const viewportCap = typeof window !== "undefined" ? Math.round((window.visualViewport?.height ?? window.innerHeight) * 0.4) : MAX_HEIGHT_PX;
    const cap = Math.max(88, Math.min(MAX_HEIGHT_PX, viewportCap));
    const next = Math.min(cap, node.scrollHeight);
    node.style.height = `${String(next)}px`;
    node.style.overflowY = node.scrollHeight > cap ? "auto" : "hidden";
  }, [rich]);

  useLayoutEffect(fit, [fit, draft]);

  const submitDraft = () => {
    if (disabled || running || !canSend) return;
    if (rich) {
      const text = segmentsToPlainText(activeSegments).trim();
      if (!text && !hasAttachments) return;
      onSend(text);
      if (innerEditor.current) innerEditor.current.clear();
      else onSegmentsChange?.([], { start: 0, end: 0 });
      return;
    }
    const sent = draft.trim();
    if (!sent && !hasAttachments) return;
    onSend(sent);
    changeText("");
  };

  const menuAnchorClass =
    menuPlacement === "bottom"
      ? "absolute inset-x-0 top-full z-(--z-popover) mt-2"
      : "absolute inset-x-0 bottom-full z-(--z-popover) mb-2";

  return (
    <form
      data-dropping={dropping ? "true" : undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onSubmit={(event) => {
        event.preventDefault();
        submitDraft();
      }}
      className={cn(
        "relative flex flex-col rounded-composer bg-raised pt-3.5 pe-2.5 pb-2 ps-4 shadow-composer",
        "transition-[box-shadow] duration-hover ease-out",
        "has-[textarea:focus]:shadow-composer-focus has-[[contenteditable=true]:focus]:shadow-composer-focus data-[force=focus]:shadow-composer-focus data-[dropping=true]:shadow-composer-focus data-[force=focus]:outline-none",
        className,
      )}
      {...props}
    >
      {menu ? <div className={menuAnchorClass}>{menu}</div> : null}

      {above}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-3">
        {tokens}
        {rich ? (
          <InlineEditor<T>
            label={label}
            placeholder={placeholder}
            segments={activeSegments}
            onSegmentsChange={onSegmentsChange ?? noopSegmentsChange}
            {...(onSelectionChange ? { onSelectionChange } : {})}
            onSubmit={submitDraft}
            renderToken={renderToken ?? defaultRenderToken}
            disabled={disabled}
            {...(controlsId ? { controlsId } : {})}
            {...(activeDescendant ? { activeDescendant } : {})}
            {...(onEditorKeyDown ? { onKeyDown: onEditorKeyDown } : {})}
            {...(onPasteFiles ? { onPasteFiles } : {})}
            editorRef={(handle) => {
              innerEditor.current = handle;
              assignRef(editorRef, handle);
            }}
            className={tall ? "min-h-13 flex-1" : "flex-1"}
          />
        ) : (
          <textarea
            ref={(node) => {
              area.current = node;
              assignRef(textareaRef, node);
            }}
            rows={1}
            aria-label={label}
            aria-activedescendant={activeDescendant}
            autoComplete="off"
            placeholder={placeholder}
            value={draft}
            disabled={disabled}
            onChange={(event) => {
              changeText(event.target.value);
            }}
            onPaste={(event) => {
              if (!onPasteFiles) return;
              const pasted = clipboardFiles(event.clipboardData);
              if (pasted.length === 0) return;
              event.preventDefault();
              if (!disabled && !running) onPasteFiles(pasted);
            }}
            onKeyDown={(event) => {
              onTextareaKeyDown?.(event);
              if (event.defaultPrevented) return;
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" && !event.shiftKey && !event.altKey && !isCoarsePointer()) {
                event.preventDefault();
                submitDraft();
              }
            }}
            className={cn(
              "w-full min-w-30 flex-1 resize-none bg-transparent py-px text-body text-ink caret-accent outline-none scrollbar-quiet",
              tall ? "min-h-13" : "min-h-6",
              "placeholder:text-ink-3 focus-visible:outline-none disabled:opacity-50",
              "pointer-coarse:text-body-lg",
            )}
          />
        )}
      </div>

      <div className="-ms-2 flex items-center gap-0.5">
        <div className="flex min-w-0 items-center gap-0.5">{controls}</div>
        {trailing}
        {running && onStop ? (
          <button
            type="button"
            aria-label="Stop"
            onClick={onStop}
            className="relative ms-auto grid size-8 shrink-0 place-items-center rounded-control bg-primary-mid text-primary-fg detent after:absolute after:-inset-1 after:content-['']"
          >
            <StopIcon size={14} filled aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label={sendLabel}
            disabled={disabled || !canSend}
            className={cn(
              "relative ms-auto grid size-8 shrink-0 place-items-center rounded-control detent transition-[background-color,color] duration-hover ease-out after:absolute after:-inset-1 after:content-['']",
              canSend && !disabled ? "bg-primary-mid text-primary-fg" : "bg-sunken-active text-ink-3",
            )}
          >
            <ArrowUpIcon size={16} bold aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
}
