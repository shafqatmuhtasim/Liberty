import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button } from "./button";
import { ReceiptLine } from "./receipt";

export type ProposalState = "open" | "added" | "dismissed";

export interface ProposalCardProps
  extends Omit<ComponentProps<"div">, "title" | "children" | "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"> {
  /** Where it came from, such as "From a Discord message, so I'm asking first". The card is the boundary between outside content and Liber's own. */
  source: string;
  /** A Phosphor icon for the source, 14px. */
  sourceIcon: ReactNode;
  /** What is proposed, such as "Add 'Fix the vanishing shop signs' to Minecraft". */
  title: ReactNode;
  /** One line of what would change, shown in a small inset row, such as "New VaultShop 2.4 task". */
  detail?: ReactNode;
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

/** Concentric with the card's content; a number because layout animation corrects a corner only when it is set in style. Mirrors --radius-md. */
const RADIUS = 14;

/**
 * Something Liber found that you may want, with a primary and a ghost answer. Answer it and the card does not
 * swap for another: the same surface folds down into the one-line receipt with Undo, by a layout (FLIP)
 * transition, a spring with no bounce, while the words cross-fade. Pressing Undo unfolds it again from where it
 * is, so answering twice in a row never jumps. The motion runs on transform and opacity only, and under
 * reduced motion the card changes at once and only the words fade.
 */
export function ProposalCard({
  source,
  sourceIcon,
  title,
  detail,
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
  const open = state === "open";
  const added = state === "added";
  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", duration: 0.3, bounce: 0 }}>
      <motion.div
        layout
        data-state={state}
        style={{ borderRadius: RADIUS }}
        className={cn(
          "arrive relative min-w-0 transition-[background-color] duration-receipt ease-out",
          open ? "bg-raised shadow-floating" : "bg-rail text-label text-ink-2 shadow-hairline",
          className,
        )}
        {...props}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {open ? (
            <motion.div key="open" className="p-3.5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
              <p className="flex items-center gap-1.75 text-caption text-ink-3">
                <span aria-hidden="true" className="inline-grid shrink-0 place-items-center">
                  {sourceIcon}
                </span>
                {source}
              </p>
              <p className="mt-2 mb-2.5 text-body font-medium text-ink">{title}</p>
              {detail ? (
                <p className="mb-3 flex items-center gap-2 rounded-sm bg-rail px-2.5 py-2 text-label text-ink-2 shadow-hairline">
                  <span aria-hidden="true" className="inline-grid size-4 shrink-0 place-items-center rounded-2xs bg-accent-soft text-accent-text">
                    <PlusIcon size={10} weight="bold" />
                  </span>
                  <span className="min-w-0">{detail}</span>
                </p>
              ) : null}
              <div className="flex items-center gap-2">
                <Button variant="primary" size="sm" onClick={onAccept}>
                  {acceptLabel}
                </Button>
                <Button variant="ghost" size="sm" onClick={onDismiss}>
                  {dismissLabel}
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="answered"
              className="flex items-center gap-2.5 py-1 ps-2.5 pe-1"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.16 } }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
            >
              <ReceiptLine
                onAction={onUndo}
                actionLabel="Undo"
                tone={added ? "positive" : "muted"}
                {...(added ? {} : { icon: <XIcon size={14} weight="bold" /> })}
              >
                {added ? addedText : dismissedText}
              </ReceiptLine>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </MotionConfig>
  );
}
