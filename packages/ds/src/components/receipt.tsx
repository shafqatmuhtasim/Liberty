import { ArrowCounterClockwiseIcon, CheckIcon } from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button } from "./button";

export type ReceiptState = "done" | "undone";
export type ReceiptTone = "positive" | "muted";

export interface ReceiptProps extends Omit<ComponentProps<"div">, "children"> {
  /** done: it happened. undone: it was taken back, and the line says so. */
  state?: ReceiptState;
  /** What happened, such as "Cut today to two small things". */
  children: ReactNode;
  /** What the line says once undone. */
  undoneText?: string;
  /** Pressed to take it back, or when undone to do it again. Without it the line has no action. */
  onAction?: () => void;
  /** The action's words. Default Undo while done and Redo once undone. */
  actionLabel?: string;
  /** Replaces the check, for a receipt of something other than a success, such as a dismissal. */
  icon?: ReactNode;
  /** positive is cobalt; muted is the quiet ink. Default follows the state. */
  tone?: ReceiptTone;
}

/**
 * A line that says what Liber just did, with the way back. Done it reads in ink with a
 * cobalt check; undone it goes quiet with a counter-clockwise arrow and offers Redo. The action is a
 * 28px ghost pill in a 36px pill with 4px of padding, so the ends are concentric.
 */
export function Receipt({ state = "done", children, undoneText = "Undone", onAction, actionLabel, icon, tone, className, ...props }: ReceiptProps) {
  const undone = state === "undone";
  const colour = tone ?? (undone ? "muted" : "positive");
  const mark = icon ?? (undone ? <ArrowCounterClockwiseIcon size={15} /> : <CheckIcon size={15} weight="bold" />);
  return (
    <div
      data-state={state}
      className={cn(
        "arrive inline-flex max-w-full items-center gap-2.25 self-start rounded-full bg-raised py-1 ps-3.5 pe-1 text-label shadow-raised",
        "data-[state=undone]:text-ink-3",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className={cn("inline-grid shrink-0 place-items-center", colour === "positive" ? "text-positive" : "text-ink-3")}>
        {mark}
      </span>
      <span className="min-w-0">{undone ? undoneText : children}</span>
      {onAction ? (
        <Button variant="ghost" size="xs" onClick={onAction}>
          {actionLabel ?? (undone ? "Redo" : "Undo")}
        </Button>
      ) : null}
    </div>
  );
}
