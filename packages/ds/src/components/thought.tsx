import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export interface ThoughtProps extends Omit<ComponentProps<"div">, "children"> {
  /** How long Liber thought, in whole seconds. */
  seconds: number;
  /** Liber's avatar on the left: a Presence in the sm size fits. */
  avatar: ReactNode;
}

/** A quiet pill under a reply: "Thought for 4s", with Liber's avatar. The avatar sits in 3px so the pill's ends are concentric. */
export function Thought({ seconds, avatar, className, ...props }: ThoughtProps) {
  return (
    <div
      className={cn("arrive inline-flex items-center gap-2.25 self-start rounded-full bg-sunken py-0.75 ps-0.75 pe-3.25 text-label text-ink-3", className)}
      {...props}
    >
      {avatar}
      <span>Thought for {seconds}s</span>
    </div>
  );
}
