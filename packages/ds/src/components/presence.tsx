import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { Mark } from "./mark";

export type PresenceState = "idle" | "thinking" | "listening" | "watching" | "done";
export type PresenceSize = "xs" | "sm" | "md" | "lg" | "xl";

/** Sizes are tokens: 20 (in a sidebar row), 24, 32, 44 and 72px. */
const SIZE: Readonly<Record<PresenceSize, string>> = {
  xs: "size-(--size-avatar-xs)",
  sm: "size-(--size-avatar-sm)",
  md: "size-(--size-avatar-md)",
  lg: "size-(--size-avatar-lg)",
  xl: "size-(--size-avatar-xl)",
};

export interface PresenceProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-hidden" | "aria-label"> {
  /**
   * idle: at rest. watching: Liber is looking at the page with you, the petals turn once in forty seconds.
   * thinking: the three petals bloom in turn while the mark turns gently. listening: the whole avatar takes a slow breath.
   * done: one emerald ring that fades out.
   */
  state?: PresenceState;
  size?: PresenceSize;
}

/**
 * Liber's avatar: the three-petal B1 bloom on a quiet squircle tile, and what Liber is doing. It is ambient,
 * never a spinner: the petals bloom one after another, or turn about the middle. Everything is a scale,
 * a rotate or an opacity, so none of it touches layout.
 * With reduced motion the bloom holds still and a pale halo says "thinking". It is decoration: say the state in
 * text beside it.
 */
export function Presence({ state = "idle", size = "md", className, ...props }: PresenceProps) {
  return (
    <span
      data-state={state}
      aria-hidden="true"
      className={cn(
        "group/presence relative inline-grid shrink-0 place-items-center rounded-(--radius-avatar) material-tile",
        "transition-[scale] duration-swell ease-out",
        "data-[state=thinking]:scale-(--presence-scale) data-[state=listening]:animate-breathe",
        SIZE[size],
        className,
      )}
      {...props}
    >
      <span className="block w-(--size-avatar-mark) text-ink">
        <span
          className={cn(
            "block",
            "group-data-[state=thinking]/presence:animate-orbit-think",
            "group-data-[state=listening]/presence:animate-orbit",
            "group-data-[state=watching]/presence:animate-watch",
          )}
        >
          {state === "thinking" ? <Mark brand="liber" motion="bloom" /> : <Mark brand="liber" />}
        </span>
      </span>
      <span
        className={cn(
          "pointer-events-none absolute -inset-0.5 rounded-[inherit] opacity-0 ring-2",
          "group-data-[state=done]/presence:animate-pulse-ring group-data-[state=done]/presence:ring-positive motion-reduce:group-data-[state=done]/presence:opacity-100",
          "ring-accent-soft motion-reduce:group-data-[state=thinking]/presence:opacity-100",
        )}
      />
    </span>
  );
}
