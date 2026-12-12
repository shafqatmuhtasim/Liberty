import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";
import { Badge } from "./badge";
import type { BadgeSurface, BadgeTone } from "./badge";

export type NavItemLayout = "row" | "pill" | "tab";

export interface NavItemProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "aria-current" | "aria-pressed"> {
  /** The place or action, as visible words. They are the accessible name: no separate label, so what you read is what is spoken. */
  label: string;
  /** An icon at 16px for a row or 20px for a tab, or a mesh tile. Omit for text-only rows (like Recent threads). */
  icon?: ReactNode;
  /** What to show instead of `icon` while `current`, if it differs. The active row changes ink and ground, not icon style, so most leave it out. */
  activeIcon?: ReactNode;
  /** This is the place you are in: soft selected chrome fill with full ink. aria-current="page". */
  current?: boolean;
  /** For a toggle (show or hide a panel) rather than a place: the same selected fill while it is on, aria-pressed. */
  pressed?: boolean;
  /** A place that waits outside the door while you are locked in: quieter ink. */
  held?: boolean;
  /** A count. Pair it with `badgeLabel` so it is spoken. */
  badge?: number;
  /** Tone for the count badge (danger for urgent inbox items, ink for neutral counts). */
  badgeTone?: BadgeTone;
  /** Spoken after the name, such as "3 need you". Hidden from sight. */
  badgeLabel?: string;
  /** What sits at the end of a row: a quiet word such as "Off", or a live count. */
  trailing?: ReactNode;
  /** row is a 30px sidebar line, left to right. pill is the same at content width with a 17px radius, for two side by side (Today and Inbox). tab is a phone bottom-bar place: icon over name. */
  layout?: NavItemLayout;
  /** The surface a row sits on: its badge is ringed in it. */
  surface?: BadgeSurface;
}

/**
 * One place in the navigation, as words. A row is 30px with a 6px corner, a 10px gap, an optional leading 16px icon or mesh tile,
 * a 14px Medium name and an optional trailing count or badge. The current one is a flat #ededed ground and full ink, with no
 * border or shadow. Text-only rows align flush with the column edge without an empty icon gap.
 */
export function NavItem({
  label,
  icon,
  activeIcon,
  current = false,
  pressed,
  held = false,
  badge,
  badgeTone = "ink",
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
        className={cn(
          "relative flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 text-micro detent-small",
          current ? "text-accent" : "text-ink-3",
          className,
        )}
        {...props}
      >
        {glyph ? (
          <IconScale size={20}>
            <span aria-hidden="true" className="grid">
              {glyph}
            </span>
          </IconScale>
        ) : null}
        <span>{label}</span>
        {spoken}
        {badge ? <Badge count={badge} tone={badgeTone} surface={surface ?? "canvas"} aria-hidden="true" className="absolute top-0.5 end-2" /> : null}
      </button>
    );
  }
  const raised = current || pressed === true;
  const look = raised
    ? "bg-sunken-active text-ink"
    : held
      ? "text-ink-3 hover-fine:bg-rail-hover"
      : "text-ink-2 hover-fine:bg-rail-hover hover-fine:text-ink";
  const pill = layout === "pill";
  return (
    <button
      type={type}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      className={cn(
        "flex h-7.5 items-center gap-2.5 text-start text-nav detent",
        pill ? "w-auto rounded-nav-pill ps-2.25 pe-3.25" : "w-full rounded-nav px-2.25",
        look,
        className,
      )}
      {...props}
    >
      {glyph ? (
        <IconScale size={16}>
          <span aria-hidden="true" className={cn("inline-grid shrink-0 place-items-center", raised ? "text-accent" : "text-ink-3")}>
            {glyph}
          </span>
        </IconScale>
      ) : null}
      <span className={cn("min-w-0 truncate", !pill && "flex-1")}>{label}</span>
      {spoken}
      {badge ? (
        <Badge count={badge} tone={badgeTone} surface={surface ?? "rail"} aria-hidden="true" {...(pill ? { shape: "square" as const, className: "-ms-px" } : {})} />
      ) : null}
      {trailing ? <span className="shrink-0 text-label text-ink-3 tabular-nums">{trailing}</span> : null}
    </button>
  );
}
