import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type TileVariant = "card" | "row" | "starter";

export interface TileProps extends ComponentProps<"button"> {
  /**
   * card is a white surface with a hairline and a contact drop, for a thing you can pick up. row is flat on its
   * ground, a line in a hairline-divided list that fades a sunken fill in under the pointer: a Space in the
   * directory, a result. starter is a crisp New Chat starter card with subtle hover fill and detent. Default card.
   */
  variant?: TileVariant;
  /**
   * The one picked from its set: a crisp graphite rim on the card's own edge (a pale rim after dark). It fades in
   * and out. Say the state to a screen reader as well, with aria-pressed, aria-checked or aria-current. Leave it
   * out for a card that is never picked.
   */
  selected?: boolean;
}

const VARIANT: Readonly<Record<TileVariant, string>> = {
  card: "cursor-grab rounded-card bg-raised p-3.5 shadow-card hover-fine:shadow-lifted",
  row: "px-4 py-3 hover-fine:bg-sunken",
  starter: "rounded-card bg-raised px-4 pt-3.5 pb-3.75 shadow-control hover-fine:bg-rail",
};

/**
 * Something you press, or pick up, that fills its column and reads from the start edge. A card lifts on hover (its
 * hairline firms up), eases down a touch on press and, while data-dragging is set, floats above its neighbours with
 * the grabbing cursor and no transition, so it follows the pointer exactly. A row is the same press without the
 * surface.
 */
export function Tile({ variant = "card", type = "button", selected, className, children, ...props }: TileProps) {
  return (
    <button
      type={type}
      data-selected={selected ? "" : undefined}
      className={cn(
        "relative block w-full touch-manipulation text-start text-ink detent-card",
        VARIANT[variant],
        "data-dragging:z-20 data-dragging:cursor-grabbing data-dragging:shadow-floating data-dragging:transition-none",
        className,
      )}
      {...props}
    >
      {children}
      {selected === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 rounded-[inherit] shadow-selected transition-opacity duration-hover ease-out",
            selected ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </button>
  );
}
