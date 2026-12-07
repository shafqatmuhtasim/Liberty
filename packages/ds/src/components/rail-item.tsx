import { IconContext } from "@phosphor-icons/react";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Badge } from "./badge";
import { Monogram } from "./monogram";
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
  /** The glyph of the tile in place of an icon, such as the letter of a space. */
  children?: ReactNode;
  /** This is the page you are on: a charcoal tile (a lit orb for a space), aria-current="page". */
  current?: boolean;
  /** For a toggle (show or hide a panel) rather than a place. */
  pressed?: boolean;
  /** A space as its own luminous orb instead of a lettered tile: a built-in space by name, or a hue in degrees. */
  orb?: SpaceOrbSpec;
  /** A tile is for a place. A tool, such as search, is a bare icon on a round wash. */
  tile?: boolean;
  /** A count in the corner. Pair it with `badgeLabel` so the count is spoken. */
  badge?: number;
  /** Spoken after the name, such as "3 unread". */
  badgeLabel?: string;
  /** Shown after the label in the tooltip, such as "Ctrl K". */
  shortcut?: string;
  tooltipSide?: TooltipSide;
  /** Show the label as a tooltip on hover and focus. Turn it off where the tile already says what it is, such as a grid of choices inside a popover, so Escape closes the popover at once. */
  tooltip?: boolean;
  /** Render the child (a link) with the rail item's look. */
  asChild?: boolean;
}

/**
 * 44px rail button holding a 38px tile: a quiet tile with an ink glyph, charcoal for the room you
 * are in or a tile that is pressed, or a space's own orb. A tool takes no tile, only a round wash on hover. At 640px and below the rail is a bottom bar:
 * each item keeps its 44px height and shares the width.
 */
export function RailItem({
  label,
  icon,
  activeIcon,
  children,
  current,
  pressed,
  orb,
  tile = true,
  badge,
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
  const glyph = children ?? (current && activeIcon ? activeIcon : icon);
  const button = (
    <Comp
      {...(asChild ? {} : { type })}
      aria-label={name}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      className={cn(
        "group/rail relative grid size-11 shrink-0 place-items-center rounded-full",
        "max-sheet:size-auto max-sheet:h-11 max-sheet:min-w-0 max-sheet:flex-1",
        "detent",
        tile ? "" : "text-ink-3 hover-fine:bg-wash hover-fine:text-ink aria-pressed:bg-wash-2 aria-pressed:text-ink",
        className,
      )}
      {...props}
    >
      {tile ? (
        <Monogram size="md" current={current === true || pressed === true} className="max-sheet:size-(--size-monogram-bar)" {...(orb === undefined ? {} : { orb })}>
          {glyph}
        </Monogram>
      ) : (
        <IconContext.Provider value={{ size: 20, weight: "regular" }}>{glyph}</IconContext.Provider>
      )}
      {badge ? <Badge count={badge} className="absolute end-0.5 top-0.75" aria-hidden="true" /> : null}
    </Comp>
  );
  if (!tooltip) return button;
  return (
    <Tooltip label={label} side={tooltipSide} {...(shortcut ? { shortcut } : {})}>
      {button}
    </Tooltip>
  );
}
