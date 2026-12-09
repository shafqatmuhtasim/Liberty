import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Badge } from "./badge";
import type { BadgeSurface } from "./badge";

export type NavItemLayout = "row" | "tab";

export interface NavItemProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "aria-current" | "aria-pressed"> {
  /** The place or action, as visible words. They are the accessible name: no separate label, so what you read is what is spoken. */
  label: string;
  /** A Phosphor icon at 17px for a row or 22px for a tab, or a SpaceOrb. */
  icon?: ReactNode;
  /** The same icon in fill weight, shown while `current`. */
  activeIcon?: ReactNode;
  /** This is the place you are in: a raised row with a hairline, ink in full. aria-current="page". */
  current?: boolean;
  /** For a toggle (show or hide a panel) rather than a place: the same raised row while it is on, aria-pressed. */
  pressed?: boolean;
  /** A place that waits outside the door while you are locked in: quieter ink. */
  held?: boolean;
  /** A count. Pair it with `badgeLabel` so it is spoken. */
  badge?: number;
  /** Spoken after the name, such as "3 need you". Hidden from sight. */
  badgeLabel?: string;
  /** What sits at the end of a row: a quiet word such as "Off", or a lamp. */
  trailing?: ReactNode;
  /** row is a sidebar line, 34px, left to right. tab is a bottom-bar place: its icon over its name. */
  layout?: NavItemLayout;
  /** The surface a row sits on, so its badge is ringed in it. */
  surface?: BadgeSurface;
}

/**
 * One place in the navigation, as words. A row is 34px with an icon (or a space's orb), a name and, at the end, a
 * count or a quiet state. The place you are in is a raised row with a hairline, not a colour. A tab is the same
 * place in the phone's bottom bar: the icon over its name, with the count on the corner. Both press with the
 * detent and answer hover with a wash, on a fine pointer only.
 */
export function NavItem({
  label,
  icon,
  activeIcon,
  current = false,
  pressed,
  held = false,
  badge,
  badgeLabel,
  trailing,
  layout = "row",
  surface,
  type = "button",
  className,
  ...props
}: NavItemProps) {
  const glyph = current && activeIcon ? activeIcon : icon;
  const spoken = badge ? <span className="sr-only">, {badgeLabel ?? String(badge)}</span> : null;
  if (layout === "tab") {
    return (
      <button
        type={type}
        aria-current={current ? "page" : undefined}
        className={cn("relative flex min-h-11 min-w-15 flex-col items-center gap-0.75 text-micro font-medium detent-small", current ? "text-ink" : "text-ink-3", className)}
        {...props}
      >
        <span aria-hidden="true" className="grid">
          {glyph}
        </span>
        <span>{label}</span>
        {spoken}
        {badge ? <Badge count={badge} surface={surface ?? "canvas"} aria-hidden="true" className="absolute -top-1 end-2.5" /> : null}
      </button>
    );
  }
  const raised = current || pressed === true;
  return (
    <button
      type={type}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      className={cn(
        "flex h-8.5 w-full items-center gap-2.5 rounded-xs px-2.5 text-start text-body-sm detent-card",
        "transition-[background-color,color] duration-hover ease-out",
        raised ? "bg-raised font-medium text-ink shadow-raised" : held ? "text-ink-3 hover-fine:bg-rail-hover" : "text-ink-2 hover-fine:bg-rail-hover hover-fine:text-ink",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className={cn("inline-grid w-4.5 shrink-0 place-items-center", raised ? "text-ink" : "text-ink-3")}>
        {glyph}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {spoken}
      {badge ? <Badge count={badge} surface={surface ?? "rail"} aria-hidden="true" /> : null}
      {trailing ? <span className="shrink-0 text-caption text-ink-3 tabular-nums">{trailing}</span> : null}
    </button>
  );
}
