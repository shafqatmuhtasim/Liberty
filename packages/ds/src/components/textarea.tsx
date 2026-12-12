import { useCallback, useId, useLayoutEffect, useRef } from "react";
import type { ChangeEvent, ComponentProps, ReactNode, Ref } from "react";
import { cn } from "../lib/cn";

export type TextareaVariant = "default" | "lock";

const VARIANT: Readonly<Record<TextareaVariant, string>> = {
  default:
    "bg-sunken text-ink shadow-field placeholder:text-ink-3 hover-fine:shadow-field-hover focus:bg-raised focus:shadow-field-focus data-[force=hover]:shadow-field-hover data-[force=focus]:bg-raised data-[force=focus]:shadow-field-focus",
  lock: "bg-lock-night text-lock-ink shadow-lock-field placeholder:text-lock-ink-3 focus:shadow-lock-field-focus data-[force=focus]:shadow-lock-field-focus",
};

const LABEL_INK: Readonly<Record<TextareaVariant, { readonly name: string; readonly note: string }>> = {
  default: { name: "text-ink", note: "text-ink-3" },
  lock: { name: "text-lock-ink", note: "text-lock-ink-3" },
};

export interface TextareaProps extends Omit<ComponentProps<"textarea">, "aria-label"> {
  /** What the words are for. Shown above the area and spoken as its name; with `hideLabel` it is only spoken. */
  label: string;
  /** Keep the label for screen readers only, where the area already sits under a heading that says what it is. */
  hideLabel?: boolean;
  /** A quiet line under the area: what to write, or how Liber uses it. Spoken after the name. */
  hint?: ReactNode;
  /** default: a white recess with a 3:1 outline. lock: the dark well on Lockdown's ground. */
  variant?: TextareaVariant;
  /** Grow with the words from `rows` up to a 26rem cap, then scroll. No drag handle. */
  autoGrow?: boolean;
  /** Fill the height of its column instead of sizing by `rows`, down to a 16rem floor: a document editor. Put it in a flex column. */
  fill?: boolean;
  /** Lays out the whole block: label, area and hint. */
  className?: string;
}

function mergeRefs<T>(...refs: readonly (Ref<T> | undefined)[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    }
  };
}

/**
 * Several lines of words: the multi-line sibling of a field, in the same recessed hairline that firms up on hover
 * and takes the soft halo on focus, never a chunky outline. A label sits above it in Inter at 500 and a hint below,
 * where a `maxLength` also shows how much is left in tabular figures. Grown with its words, it never jumps: the new
 * height lands in the same frame as the new line, and past the cap it scrolls with a quiet bar.
 */
export function Textarea({
  label,
  hideLabel = false,
  hint,
  variant = "default",
  autoGrow = false,
  fill = false,
  rows = 4,
  id,
  className,
  value,
  defaultValue,
  maxLength,
  onChange,
  ref,
  ...props
}: TextareaProps) {
  const own = useId();
  const fieldId = id ?? `${own}-text`;
  const hintId = `${own}-hint`;
  const area = useRef<HTMLTextAreaElement>(null);
  const ink = LABEL_INK[variant];

  const fit = useCallback(() => {
    const node = area.current;
    if (!node || !autoGrow) return;
    node.style.height = "auto";
    node.style.height = `${String(node.scrollHeight + node.offsetHeight - node.clientHeight)}px`;
  }, [autoGrow]);

  useLayoutEffect(fit, [fit, value]);

  const length = typeof value === "string" ? value.length : null;
  const showCount = maxLength !== undefined && length !== null;
  const describedBy = hint || showCount ? hintId : undefined;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.75", fill && "min-h-0 flex-1", className)}>
      <label htmlFor={fieldId} className={cn("text-label", ink.name, hideLabel && "sr-only")}>
        {label}
      </label>
      <textarea
        ref={mergeRefs(area, ref)}
        id={fieldId}
        rows={rows}
        {...(value === undefined ? {} : { value })}
        {...(defaultValue === undefined ? {} : { defaultValue })}
        {...(maxLength === undefined ? {} : { maxLength })}
        {...(describedBy ? { "aria-describedby": describedBy } : {})}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
          onChange?.(event);
          if (value === undefined) fit();
        }}
        className={cn(
          "block w-full min-w-0 rounded-control px-3.5 py-2.5 text-body-sm pointer-coarse:text-body-lg caret-accent outline-none scrollbar-quiet",
          "transition-[box-shadow,background-color] duration-hover ease-out focus-visible:outline-none data-[force=focus]:outline-none disabled:opacity-50",
          fill ? "min-h-64 flex-1 resize-none overflow-y-auto" : autoGrow ? "max-h-(--size-textarea-max) resize-none overflow-y-auto" : "resize-y",
          VARIANT[variant],
        )}
        {...props}
      />
      {describedBy ? (
        <div id={hintId} className={cn("flex items-start justify-between gap-3 text-caption", ink.note)}>
          {hint ? <p className="min-w-0 text-pretty">{hint}</p> : <span />}
          {showCount ? (
            <span className="shrink-0 tabular-nums">
              {length}
              <span aria-hidden="true"> / </span>
              <span className="sr-only"> of </span>
              {maxLength}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
