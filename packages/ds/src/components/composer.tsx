import { ArrowUpIcon, StopIcon } from "../icons/glyphs";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, ReactNode, Ref } from "react";
import { cn } from "../lib/cn";

export interface ComposerProps extends Omit<ComponentProps<"form">, "onSubmit" | "children" | "aria-label" | "onKeyDown"> {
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
  /** Floating menu (such as / skills or @ mentions) anchored directly above the composer. */
  menu?: ReactNode;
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
}

const MAX_HEIGHT_PX = 192;

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

/**
 * One white box: a hairline, one soft lift, an auto-growing multiline field on top and, under it, a quiet row of controls
 * (the + menu, the model, mode chips) with the send key at the end. Tokens and context chips sit above the field inside
 * the box. On desktop Enter sends and Shift+Enter adds a line; on touch screens Enter adds a line and the send key sends.
 * Text stays at 16px on coarse pointers so iOS Safari never auto-zooms on focus.
 */
export function Composer({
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
  above,
  tokens,
  controls,
  trailing,
  onTextareaKeyDown,
  activeDescendant,
  textareaRef,
  className,
  ...props
}: ComposerProps) {
  const [inner, setInner] = useState(defaultValue);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const draft = value ?? inner;
  const canSend = draft.trim().length > 0;

  const changeText = (next: string) => {
    setInner(next);
    onValueChange?.(next);
  };

  const fit = useCallback(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = "auto";
    const viewportCap = typeof window !== "undefined" ? Math.round((window.visualViewport?.height ?? window.innerHeight) * 0.4) : MAX_HEIGHT_PX;
    const cap = Math.max(88, Math.min(MAX_HEIGHT_PX, viewportCap));
    const next = Math.min(cap, node.scrollHeight);
    node.style.height = `${String(next)}px`;
    node.style.overflowY = node.scrollHeight > cap ? "auto" : "hidden";
  }, []);

  useLayoutEffect(fit, [fit, draft]);

  const submitDraft = () => {
    if (disabled || running) return;
    const sent = draft.trim();
    if (!sent) return;
    onSend(sent);
    changeText("");
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitDraft();
      }}
      className={cn(
        "relative flex flex-col rounded-composer bg-raised pt-3.5 pe-2.5 pb-2 ps-4 shadow-composer",
        "transition-[box-shadow] duration-hover ease-out",
        "has-[textarea:focus]:shadow-composer-focus data-[force=focus]:shadow-composer-focus data-[force=focus]:outline-none",
        className,
      )}
      {...props}
    >
      {menu ? <div className="absolute inset-x-0 bottom-full z-(--z-popover) mb-2">{menu}</div> : null}

      {above}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-3">
        {tokens}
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
            "min-h-6 w-full min-w-30 flex-1 resize-none bg-transparent py-px text-body text-ink caret-accent outline-none scrollbar-quiet",
            "placeholder:text-ink-3 focus-visible:outline-none disabled:opacity-50",
            "pointer-coarse:text-body-lg",
          )}
        />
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
