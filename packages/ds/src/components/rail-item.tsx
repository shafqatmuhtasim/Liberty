import { IconScale } from "../icons/glyph";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Badge } from "./badge";
import type { BadgeTone } from "./badge";
import { SpaceOrb } from "./space-orb";
import type { SpaceOrbSpec } from "./space-orb";
import { Tooltip } from "./tooltip";
import type { TooltipSide } from "./tooltip";

export interface RailItemProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "aria-current" | "aria-pressed"> {
  /** The room or action. It is the accessible name and the tooltip. */
  label: string;
  /** A Phosphor icon in regular weight. Ignored when `children` is given. */
  icon?: ReactNode;
  /** The same icon in fill weight, shown while `current`. */
  activeIcon?: ReactNode;
  /** Custom inner glyph such as a JewelTile for a Space. */
  children?: ReactNode;
  /** This is the page you are on: crisp lifted white rounded-square with filled icon. aria-current="page". */
  current?: boolean;
  /** For a toggle (show or hide a panel) rather than a place. */
  pressed?: boolean;
  /** A space as its own orb instead of a glyph: a built-in space by name, or a hue in degrees. */
  orb?: SpaceOrbSpec;
  /** Kept for compatibility; only the active item carries a lifted white square on the collapsed rail. */
  tile?: boolean;
  /** A count in the corner. Pair it with `badgeLabel` so the count is spoken. */
  badge?: number;
  /** Tone for the corner count badge (danger for urgent inbox counts). */
  badgeTone?: BadgeTone;
  /** Spoken after the name, such as "3 unread". */
  badgeLabel?: string;
  /** Shown after the label in the tooltip, such as "Ctrl K". */
  shortcut?: string;
  tooltipSide?: TooltipSide;
  /** Show the label as a tooltip on hover and focus. */
  tooltip?: boolean;
  /** Render the child (a link) with the rail item's look. */
  asChild?: boolean;
}

/**
 * Collapsed 56px icon-rail target (36px button): bare 20px muted icon at rest that softens on hover,
 * and lifts into a single crisp white rounded-square (`bg-raised shadow-card`) ONLY when current or pressed.
 */
export function RailItem({
  label,
  icon,
  activeIcon,
  children,
  current,
  pressed,
  orb,
  badge,
  badgeTone = "ink",
  badgeLabel,
  shortcut,
  tooltipSide = "right",
  tooltip = true,
  asChild = false,
  type = "button",
  className,
  ...props
}: RailItemProps) {
  const Comp = asChild ? Slot.Root : "button";
  const name = badge && badgeLabel ? `${label}, ${badgeLabel}` : label;
  const active = current === true || pressed === true;
  const glyph = children ?? (active && activeIcon ? activeIcon : icon);
  const button = (
    <Comp
      {...(asChild ? {} : { type })}
      aria-label={name}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      className={cn(
        "group/rail relative grid size-9 shrink-0 place-items-center rounded-control",
        "max-sheet:size-auto max-sheet:h-11 max-sheet:min-w-0 max-sheet:flex-1",
        "transition-[background-color,color,box-shadow] duration-hover ease-out detent-small",
        active ? "bg-raised text-ink shadow-card" : "text-ink-3 hover-fine:bg-rail-hover hover-fine:text-ink",
        className,
      )}
      {...props}
    >
      {orb !== undefined ? <SpaceOrb space={orb} size="md" lit={active} /> : <IconScale size={20}>{glyph}</IconScale>}
      {badge ? <Badge count={badge} tone={badgeTone} surface="rail" className="absolute -end-0.5 -top-0.5" aria-hidden="true" /> : null}
    </Comp>
  );
  if (!tooltip) return button;
  return (
    <Tooltip label={label} side={tooltipSide} {...(shortcut ? { shortcut } : {})}>
      {button}
    </Tooltip>
  );
}
