import { CheckIcon } from "@phosphor-icons/react";
import { ResetIcon } from "../icons/glyphs";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button } from "./button";

export type ReceiptState = "done" | "undone";
export type ReceiptTone = "positive" | "muted";

export interface ReceiptLineProps {
  state?: ReceiptState;
  children: ReactNode;
  undoneText?: string;
  onAction?: (() => void) | undefined;
  actionLabel?: string | undefined;
  icon?: ReactNode;
  tone?: ReceiptTone | undefined;
}

/** The inside of a receipt: a tick, one line of words and the way back. ProposalCard shows the same line once it has been answered. */
export function ReceiptLine({ state = "done", children, undoneText = "Undone", onAction, actionLabel, icon, tone }: ReceiptLineProps) {
  const undone = state === "undone";
  const colour = tone ?? (undone ? "muted" : "positive");
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid size-4.5 shrink-0 place-items-center rounded-full",
          colour === "positive" ? "material-ok text-white" : "text-ink-3",
        )}
      >
        {icon ?? (undone ? <ResetIcon size={15} /> : <CheckIcon size={11} weight="bold" />)}
      </span>
      <span key={state} className="min-w-0 flex-1 text-swap">
        {undone ? undoneText : children}
      </span>
      {onAction ? (
        <Button variant="ghost" size="xs" onClick={onAction}>
          {actionLabel ?? (undone ? "Redo" : "Undo")}
        </Button>
      ) : null}
    </>
  );
}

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
  /** positive is the emerald tick; muted is the quiet ink. Default follows the state. */
  tone?: ReceiptTone;
}

/**
 * A line that says what Liber just did, with the way back: a quiet row on the rail tone with a hairline. Done
 * it reads in ink with an emerald tick; undone it goes quiet with a counter-clockwise arrow and offers Redo,
 * and the words swap through a short blur. The action is a 28px ghost pill in a row with 4px of padding.
 */
export function Receipt({ state = "done", children, undoneText, onAction, actionLabel, icon, tone, className, ...props }: ReceiptProps) {
  return (
    <div
      data-state={state}
      className={cn(
        "arrive flex max-w-full items-center gap-2.5 rounded-xs bg-rail py-1 ps-2.5 pe-1 text-label text-ink-2 shadow-hairline",
        "data-[state=undone]:text-ink-3",
        className,
      )}
      {...props}
    >
      <ReceiptLine state={state} onAction={onAction} actionLabel={actionLabel} icon={icon} tone={tone} {...(undoneText === undefined ? {} : { undoneText })}>
        {children}
      </ReceiptLine>
    </div>
  );
}
