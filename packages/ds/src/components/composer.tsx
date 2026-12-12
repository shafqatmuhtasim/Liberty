import { ArrowUpIcon, StopIcon } from "@phosphor-icons/react";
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
  /** Context that goes with the message, shown inside the typing card above the field: chips for attached context or files. */
  above?: ReactNode;
  /** Inline tinted tokens (such as active /skill or @mention chips) rendered inline before the text area. */
  tokens?: ReactNode;
  /** Quiet controls in the bottom bar, before trailing: +, /, @, model picker. */
  controls?: ReactNode;
  /** Optional trailing control in the bottom bar, such as a Plan mode toggle. */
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
 * Two-zone floating composer: a soft outer well holding an inner pure-white auto-growing multiline textarea
 * and a rounded-square send key, over a quiet footer bar for attachments, /, @, model selection and mode.
 * On desktop Enter sends and Shift+Enter adds a line; on touch screens Enter adds a line and the send key sends.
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
        "relative flex flex-col rounded-xl bg-sunken p-1 shadow-raised",
        "transition-[box-shadow] duration-hover ease-out",
        "has-[textarea:focus]:shadow-composer-focus data-[force=focus]:shadow-composer-focus data-[force=focus]:outline-none",
        className,
      )}
      {...props}
    >
      {menu ? <div className="absolute inset-x-0 bottom-full z-(--z-popover) mb-2">{menu}</div> : null}

      <div className="flex flex-col rounded-lg bg-raised px-3.5 py-2.5 shadow-hairline">
        {above}
        <div className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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
                "min-h-7 w-full min-w-30 flex-1 resize-none bg-transparent py-0.5 text-body-sm leading-snug text-ink caret-accent outline-none scrollbar-quiet",
                "placeholder:text-ink-3 focus-visible:outline-none disabled:opacity-50",
                "pointer-coarse:text-body-lg",
              )}
            />
          </div>
          {running && onStop ? (
            <button
              type="button"
              aria-label="Stop"
              onClick={onStop}
              className="grid size-8 shrink-0 place-items-center rounded-xs bg-ink text-ink-inverse detent"
            >
              <StopIcon size={14} weight="fill" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label={sendLabel}
              disabled={disabled || !canSend}
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-xs detent transition-[background-color,color,opacity] duration-hover ease-out",
                canSend && !disabled ? "material-charcoal veil" : "bg-sunken-active text-ink-3 opacity-60",
              )}
            >
              <ArrowUpIcon size={16} weight="bold" aria-hidden="true" className="relative" />
            </button>
          )}
        </div>
      </div>

      {controls || trailing ? (
        <div className="flex items-center justify-between gap-2 px-2 pt-1.5 pb-1">
          <div className="flex min-w-0 items-center gap-1">{controls}</div>
          {trailing ? <div className="flex shrink-0 items-center gap-1">{trailing}</div> : null}
        </div>
      ) : null}
    </form>
  );
}
