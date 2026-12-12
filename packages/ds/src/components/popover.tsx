import { Popover as RadixPopover } from "radix-ui";
import { useState } from "react";
import type { ComponentProps, MouseEvent, ReactElement, ReactNode } from "react";
import { cn } from "../lib/cn";
import { EXIT_MS } from "../lib/timing";
import { usePresence } from "../lib/use-presence";

export type PopoverSide = "top" | "right" | "bottom" | "left";
export type PopoverAlign = "start" | "center" | "end";
export type PopoverSize = "sm" | "md";

/** How it was opened. A key shows it at once; a pointer gets the scale from the trigger. */
export type PopoverOrigin = "keyboard" | "pointer";

/** Concentric: a crisp 12px panel round 6px of padding round 6px rows. Its ring is its edge; one short drop floats it. */
const PANEL = "rounded-menu bg-raised p-1.5 text-ink shadow-floating";

const SIZE: Readonly<Record<PopoverSize, string>> = {
  sm: "w-(--container-popover-sm)",
  md: "w-(--container-popover-md)",
};

export interface PopoverPanelProps extends ComponentProps<"div"> {
  size?: PopoverSize;
}

/** The surface of a popover on its own, for showing one in a specimen without a trigger. */
export function PopoverPanel({ size = "md", className, ...props }: PopoverPanelProps) {
  return <div className={cn("max-w-full", PANEL, SIZE[size], className)} {...props} />;
}

export interface PopoverHeaderProps extends Omit<ComponentProps<"div">, "title"> {
  title: ReactNode;
  /** Quiet text at the end of the row, such as "1 of 2 done". */
  meta?: ReactNode;
}

/** The head row of a popover: a title and, at the end, a quiet note. */
function PopoverHeader({ title, meta, className, ...props }: PopoverHeaderProps) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 px-2.5 pt-2 pb-2.5 text-label", className)} {...props}>
      <span className="text-section">{title}</span>
      {meta ? <span className="text-ink-3">{meta}</span> : null}
    </div>
  );
}

export interface PopoverProps {
  /** Names the popover for screen readers, for example "Coding agents". */
  label: string;
  /** The element that opens it. It must take a ref and spread props: any button does. */
  trigger: ReactElement;
  /** The content. Start with a Popover.Header. */
  children: ReactNode;
  side?: PopoverSide;
  align?: PopoverAlign;
  /** The width: 340px for sm, 372px for md. It never wider than the room there is. */
  size?: PopoverSize;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Controls how a popover opened from outside appears. A click on the trigger or a key sets it by itself. */
  origin?: PopoverOrigin;
  /** Called as it closes, before focus goes back to the trigger. Call preventDefault() to send focus somewhere else, such as a field the choice was for. */
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * A popover that grows out of its trigger: it scales from 0.97 about the point Radix works out,
 * in 160ms, and leaves in 110ms. Every state change is a transition, so closing it while it is
 * still opening reverses it from where it got to. Opened by keyboard it appears at once. Escape
 * closes it and focus goes back to the trigger.
 */
function PopoverRoot({
  label,
  trigger,
  children,
  side = "bottom",
  align = "end",
  size = "md",
  open,
  defaultOpen = false,
  onOpenChange,
  origin: forcedOrigin,
  onCloseAutoFocus,
}: PopoverProps) {
  const [inner, setInner] = useState(defaultOpen);
  const [opened, setOpened] = useState<PopoverOrigin>("pointer");
  const isOpen = open ?? inner;
  const origin = forcedOrigin ?? opened;
  // Opened by keyboard it is not animated, so it need not stay for an exit either.
  const mounted = usePresence(isOpen, origin === "keyboard" ? 0 : EXIT_MS);

  const change = (next: boolean) => {
    setInner(next);
    onOpenChange?.(next);
  };

  return (
    <RadixPopover.Root open={isOpen} onOpenChange={change}>
      <RadixPopover.Trigger
        asChild
        onClick={(event: MouseEvent) => {
          // A click with no pointer behind it (Enter or Space on the trigger) counts as a key.
          setOpened(event.detail === 0 ? "keyboard" : "pointer");
        }}
      >
        {trigger}
      </RadixPopover.Trigger>
      {mounted ? (
        <RadixPopover.Portal forceMount>
          <RadixPopover.Content
            forceMount
            aria-label={label}
            data-origin={origin}
            {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
            inert={!isOpen}
            side={side}
            align={align}
            sideOffset={8}
            collisionPadding={8}
            className={cn(
              "z-(--z-popover) max-w-(--radix-popover-content-available-width) max-h-(--radix-popover-content-available-height) overflow-y-auto overscroll-contain popover-motion",
              PANEL,
              SIZE[size],
            )}
          >
            {children}
          </RadixPopover.Content>
        </RadixPopover.Portal>
      ) : null}
    </RadixPopover.Root>
  );
}

/** `Popover` is the popover; `Popover.Header` is its head row. */
export const Popover = Object.assign(PopoverRoot, { Header: PopoverHeader });
