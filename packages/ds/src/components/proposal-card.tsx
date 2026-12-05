import { XIcon } from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button } from "./button";
import { Receipt } from "./receipt";

export type ProposalState = "open" | "added" | "dismissed";

export interface ProposalCardProps extends Omit<ComponentProps<"div">, "title" | "children"> {
  /** Where it came from, such as "Discord, #plugins". */
  source: string;
  /** A Phosphor icon for the source, 14px. */
  sourceIcon: ReactNode;
  /** What is proposed, such as "Add 'Fix the vanishing shop signs' to Minecraft". */
  title: ReactNode;
  /** open: waiting for an answer. added and dismissed: answered, shown as one line with Undo. */
  state?: ProposalState;
  acceptLabel?: string;
  dismissLabel?: string;
  /** The line once accepted, such as "Added to Minecraft". */
  addedText?: string;
  dismissedText?: string;
  onAccept: () => void;
  onDismiss: () => void;
  /** Pressed on the answered line: the proposal opens again. */
  onUndo: () => void;
}

/**
 * Something Liber found that you may want, with a primary and a ghost answer. Once answered the
 * card collapses to a Receipt-like line that says what happened and offers Undo.
 */
export function ProposalCard({
  source,
  sourceIcon,
  title,
  state = "open",
  acceptLabel = "Add task",
  dismissLabel = "Dismiss",
  addedText = "Added",
  dismissedText = "Dismissed",
  onAccept,
  onDismiss,
  onUndo,
  className,
  ...props
}: ProposalCardProps) {
  if (state !== "open") {
    const added = state === "added";
    return (
      <Receipt
        onAction={onUndo}
        actionLabel="Undo"
        tone={added ? "positive" : "muted"}
        {...(added ? {} : { icon: <XIcon size={15} weight="bold" /> })}
        className={className}
        {...props}
      >
        {added ? addedText : dismissedText}
      </Receipt>
    );
  }
  return (
    <div className={cn("arrive rounded-xl bg-raised p-3.5 shadow-raised", className)} {...props}>
      <p className="flex items-center gap-1.75 text-caption text-ink-3">
        <span aria-hidden="true" className="inline-grid shrink-0 place-items-center">
          {sourceIcon}
        </span>
        {source}
      </p>
      <p className="mt-1.75 mb-3 text-body font-medium text-ink">{title}</p>
      <div className="flex items-center gap-2">
        <Button variant="primary" size="sm" onClick={onAccept}>
          {acceptLabel}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {dismissLabel}
        </Button>
      </div>
    </div>
  );
}
