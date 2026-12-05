import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type TileProps = ComponentProps<"button">;

/**
 * A card you press, or pick up: a raised surface that fills its column and reads from the start
 * edge. It lifts on hover, shrinks on press and, while data-dragging is set, floats above its
 * neighbours with the grabbing cursor and no transition, so it follows the pointer exactly.
 */
export function Tile({ type = "button", className, ...props }: TileProps) {
  return (
    <button
      type={type}
      className={cn(
        "relative block w-full cursor-grab touch-manipulation rounded-xl bg-raised p-3.5 text-start text-ink shadow-raised",
        "transition-[scale,box-shadow] duration-press ease-out",
        "hover-fine:shadow-lifted press:scale-96",
        "data-dragging:z-20 data-dragging:cursor-grabbing data-dragging:shadow-floating data-dragging:transition-none",
        className,
      )}
      {...props}
    />
  );
}
