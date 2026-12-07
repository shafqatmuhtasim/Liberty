import { Tooltip as RadixTooltip } from "radix-ui";
import type { ComponentProps, ReactElement } from "react";
import { cn } from "../lib/cn";
import { TOOLTIP_DELAY, TOOLTIP_SKIP_WINDOW } from "../lib/timing";
import { Kbd } from "./kbd";

export type TooltipSide = "top" | "right" | "bottom" | "left";

/**
 * Wrap the app once. The first tooltip waits 260ms; while one was open a moment ago, its
 * neighbours open at once and without an animation, so sweeping along a rail feels like one continuous label.
 */
export function TooltipProvider({ children }: Pick<ComponentProps<typeof RadixTooltip.Provider>, "children">) {
  return (
    <RadixTooltip.Provider delayDuration={TOOLTIP_DELAY} skipDelayDuration={TOOLTIP_SKIP_WINDOW}>
      {children}
    </RadixTooltip.Provider>
  );
}

export interface TooltipProps {
  /** The text. Keep it a name or a short verb phrase. */
  label: string;
  /** A shortcut shown after the label, such as "Ctrl K". */
  shortcut?: string;
  side?: TooltipSide;
  /** The element the tooltip describes. It must take a ref and spread props: any button or link does. */
  children: ReactElement;
  /** Controlled open state, for showing the tooltip in a specimen. */
  open?: boolean;
}

export function Tooltip({ label, shortcut, side = "top", open, children }: TooltipProps) {
  return (
    <RadixTooltip.Root {...(open === undefined ? {} : { open })}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={8}
          collisionPadding={8}
          className={cn(
            "z-(--z-tooltip) flex items-center gap-2 rounded-xs bg-toast px-2.25 py-1.25 text-caption font-medium text-toast-ink shadow-tooltip select-none tooltip-motion",
          )}
        >
          {label}
          {shortcut ? <Kbd variant="inverse">{shortcut}</Kbd> : null}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
