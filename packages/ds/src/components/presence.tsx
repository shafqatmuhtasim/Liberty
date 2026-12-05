import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { Mark } from "./mark";

export type PresenceState = "idle" | "thinking" | "listening" | "done";
export type PresenceSize = "sm" | "md" | "lg" | "xl";

/** Sizes are tokens: 24, 30, 44 and 72px. */
const SIZE: Readonly<Record<PresenceSize, string>> = {
  sm: "size-(--size-avatar-sm)",
  md: "size-(--size-avatar-md)",
  lg: "size-(--size-avatar-lg)",
  xl: "size-(--size-avatar-xl)",
};

export interface PresenceProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-hidden" | "aria-label"> {
  /**
   * idle: at rest. thinking: the mark breathes. listening: the whole avatar takes a slow breath.
   * done: one cobalt ring that fades out.
   */
  state?: PresenceState;
  size?: PresenceSize;
}

/**
 * Liber's avatar: the cobalt Liber mark on a white circle with a soft shadow, and what Liber is
 * doing. Thinking is never a spinner: the mark swells a little and dims, then comes back. With
 * reduced motion the mark holds still and the avatar wears a pale halo instead. It is decoration:
 * say the state in text beside it.
 */
export function Presence({ state = "idle", size = "md", className, ...props }: PresenceProps) {
  return (
    <span
      data-state={state}
      aria-hidden="true"
      className={cn(
        "group/presence relative inline-grid shrink-0 place-items-center rounded-full bg-raised text-accent shadow-avatar",
        "transition-[scale] duration-swell ease-out",
        "data-[state=thinking]:scale-(--presence-scale) data-[state=listening]:animate-breathe",
        "motion-reduce:data-[state=thinking]:shadow-halo",
        SIZE[size],
        className,
      )}
      {...props}
    >
      <span className="block w-(--size-avatar-mark) group-data-[state=thinking]/presence:animate-think">
        <Mark brand="liber" />
      </span>
      <span
        className={cn(
          "pointer-events-none absolute -inset-0.5 rounded-full opacity-0 ring-2 ring-positive",
          "group-data-[state=done]/presence:animate-pulse-ring motion-reduce:group-data-[state=done]/presence:opacity-100",
        )}
      />
    </span>
  );
}
