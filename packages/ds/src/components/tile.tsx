import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export interface TileProps extends ComponentProps<"button"> {
  /**
   * The one picked from its set: a crisp graphite rim on the card's own edge with a soft halo and a little lift
   * (a pale ring after dark). It fades in and out. Say the state to a screen reader as well, with aria-pressed,
   * aria-checked or aria-current. Leave it out for a card that is never picked.
   */
  selected?: boolean;
}

/**
 * A card you press, or pick up: a raised surface that fills its column and reads from the start
 * edge. It lifts on hover (its hairline firms up), eases down a touch on press and, while data-dragging is set,
 * floats above its neighbours with the grabbing cursor and no transition, so it follows the pointer exactly.
 */
export function Tile({ type = "button", selected, className, children, ...props }: TileProps) {
  return (
    <button
      type={type}
      data-selected={selected ? "" : undefined}
      className={cn(
        "relative block w-full cursor-grab touch-manipulation rounded-lg bg-raised p-3.5 text-start text-ink shadow-raised detent-card",
        "hover-fine:shadow-lifted",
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
