import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type MessageFrom = "liber" | "user";

export interface MessageProps extends Omit<ComponentProps<"div">, "children"> {
  /** liber: a pale bubble with the sharper corner at the start. user: a cobalt bubble with the sharper corner at the end. */
  from: MessageFrom;
  children: ReactNode;
  /** Quick replies under Liber's line: a row of ChipButtons. Ignored for the user's line. */
  replies?: ReactNode;
  /** Names the row of replies for screen readers. */
  repliesLabel?: string;
}

/**
 * One line of the conversation, in Inter, in a bubble. Liber's is a soft pale one; yours is cobalt
 * with white type. Both have 20px corners and a 6px one at the bottom, on the side the line
 * comes from. New lines arrive 6px below their place and fade in.
 */
export function Message({ from, children, replies, repliesLabel = "Quick replies", className, ...props }: MessageProps) {
  if (from === "user") {
    return (
      <div
        className={cn("arrive max-w-[82%] self-end rounded-xl rounded-ee-2xs bg-accent px-3.5 py-2.5 text-body text-ink-inverse", className)}
        {...props}
      >
        <p>{children}</p>
      </div>
    );
  }
  return (
    <div className={cn("arrive max-w-[94%] text-ink", className)} {...props}>
      <p className="rounded-xl rounded-es-2xs bg-sunken px-3.5 py-2.5 text-body">{children}</p>
      {replies ? (
        <div role="group" aria-label={repliesLabel} className="mt-2.5 flex flex-wrap gap-2">
          {replies}
        </div>
      ) : null}
    </div>
  );
}
