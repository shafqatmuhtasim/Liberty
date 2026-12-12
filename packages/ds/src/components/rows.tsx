import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { IconButton } from "./icon-button";
import { MoreIcon } from "../icons/glyphs";
import { Popover } from "./popover";

export interface RowsProps extends ComponentProps<"ul"> {
  /** Names the list for screen readers, for example "Priorities". */
  label: string;
}

/**
 * A plain list: rows on the page with a hairline between them, no box, no card. Use it for tasks, results and anything
 * that is a line among lines; a Card is for one real object. The first row has its hairline too, under the list's heading.
 */
export function Rows({ label, className, ...props }: RowsProps) {
  return <ul aria-label={label} className={cn("flex min-w-0 flex-col", className)} {...props} />;
}

export interface RowProps extends Omit<ComponentProps<"li">, "title" | "onClick"> {
  /** What sits before the title: a Check, a tile, a dot. */
  leading?: ReactNode;
  /** The words of the row. It takes the room there is and truncates. */
  title: ReactNode;
  /** Quiet words at the end, such as a space and a date. Tabular figures. */
  meta?: ReactNode;
  /**
   * Secondary actions (pin, snooze, archive) as icon buttons. Invisible at rest, they fade in on hover and when focus
   * is inside the row. On a touch screen they fold into one "more" button that opens the same actions in a popover.
   */
  actions?: ReactNode;
  /** Names the "more" button on touch, for example "More for Fix the PDF export bug". Defaults to "More actions". */
  actionsLabel?: string;
  /** Makes the title a button that does this. */
  onPress?: () => void;
  /** Mutes the row, for something done. */
  dimmed?: boolean;
}

/**
 * One 44px line of a Rows list: leading, title, meta, and actions that only show when you reach for them. Only an
 * opacity changes, in 120ms. The row has no surface; the hairline above it is its only structure.
 */
export function Row({ leading, title, meta, actions, actionsLabel = "More actions", onPress, dimmed = false, className, ...props }: RowProps) {
  const [menu, setMenu] = useState(false);
  return (
    <li
      className={cn(
        "group/row relative flex min-h-11 min-w-0 items-center gap-3 text-body-sm shadow-rule",
        dimmed ? "text-ink-3" : "text-ink",
        className,
      )}
      {...props}
    >
      {leading}
      {onPress ? (
        <button type="button" onClick={onPress} className="min-w-0 flex-1 truncate rounded-2xs py-2.5 text-start detent-card">
          {title}
        </button>
      ) : (
        <span className="min-w-0 flex-1 truncate py-2.5">{title}</span>
      )}
      {meta ? <span className="flex shrink-0 items-center gap-3.5 text-label text-ink-3 tabular-nums">{meta}</span> : null}
      {actions ? (
        <>
          <span
            data-row-actions=""
            className={cn(
              "flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-press ease-out pointer-coarse:hidden",
              "group-hover/row:opacity-100 group-focus-within/row:opacity-100",
            )}
          >
            {actions}
          </span>
          <span className="hidden shrink-0 pointer-coarse:block">
            <Popover
              label={actionsLabel}
              size="sm"
              align="end"
              open={menu}
              onOpenChange={setMenu}
              trigger={<IconButton label={actionsLabel} icon={<MoreIcon />} shape="square" />}
            >
              <div
                className="flex flex-wrap items-center gap-0.5"
                onClick={() => {
                  setMenu(false);
                }}
              >
                {actions}
              </div>
            </Popover>
          </span>
        </>
      ) : null}
    </li>
  );
}
