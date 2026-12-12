import { SendIcon } from "../icons/glyphs";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export interface ComposerProps extends Omit<ComponentProps<"form">, "onSubmit" | "children" | "aria-label"> {
  /** Names the text field for screen readers, for example "Message Liber". */
  label: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Called with the text when Enter or the send button is pressed. The field clears after it. */
  onSend: (text: string) => void;
  disabled?: boolean;
  sendLabel?: string;
  /** Context that goes with the message, shown inside the card above the field: chips for what is attached. Leave it out and the card is just the field and its bar. */
  above?: ReactNode;
  /** Quiet controls in the bottom bar, before send: an attach key, a model picker, say. */
  controls?: ReactNode;
}

/**
 * A text field over a quiet toolbar, in one floating white card. Anything in `above` sits at the top of the card; the
 * field gets the next row with nothing crowding it; the bottom bar holds any `controls` on the start side and a round
 * charcoal send key on the end. Enter sends and clears. The card is the one thing with a large, very soft ambient
 * shadow after its hairline ring; while its field has focus the ring firms up and the shadow deepens a little.
 */
export function Composer({
  label,
  placeholder = "Message Liber",
  value,
  defaultValue = "",
  onValueChange,
  onSend,
  disabled = false,
  sendLabel = "Send",
  above,
  controls,
  className,
  ...props
}: ComposerProps) {
  const [text, setText] = useState(defaultValue);
  const draft = value ?? text;
  const canSend = draft.trim().length > 0;

  const changeText = (next: string) => {
    setText(next);
    onValueChange?.(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        const sent = draft.trim();
        if (!sent) return;
        onSend(sent);
        changeText("");
      }}
      className={cn(
        "flex flex-col rounded-xl bg-raised shadow-floating",
        "transition-[box-shadow] duration-hover ease-out",
        "has-[input:focus]:shadow-composer-focus data-[force=focus]:shadow-composer-focus data-[force=focus]:outline-none",
        className,
      )}
      {...props}
    >
      {above}
      <div className="px-4 pt-3.5 pb-2">
        <input
          type="text"
          aria-label={label}
          autoComplete="off"
          placeholder={placeholder}
          value={draft}
          disabled={disabled}
          onChange={(event) => {
            changeText(event.target.value);
          }}
          className="h-7 w-full min-w-0 bg-transparent text-body text-ink caret-accent outline-none focus-visible:outline-none disabled:opacity-50"
        />
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-2.5">
        <div className="flex min-w-0 items-center gap-1.5">{controls}</div>
        <button
          type="submit"
          aria-label={sendLabel}
          disabled={disabled || !canSend}
          className="grid size-8.5 shrink-0 place-items-center rounded-full material-charcoal veil detent disabled:opacity-40"
        >
          <SendIcon size={17} className="relative" />
        </button>
      </div>
    </form>
  );
}
