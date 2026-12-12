import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type MessageFrom = "liber" | "user";

export interface MessageProps extends Omit<ComponentProps<"div">, "children"> {
  /** liber: plain 15px prose directly on the canvas with no bubble or stamped avatar. user: soft borderless filled bubble. */
  from: MessageFrom;
  children: ReactNode;
  /** A line under Liber's words that points back at what it is talking about, such as a chip that links to a Mirror Card. Ignored for the user's line. */
  cite?: ReactNode;
  /** Quick replies under Liber's line: a row of ChipButtons. Ignored for the user's line. */
  replies?: ReactNode;
  /** Names the row of replies for screen readers. */
  repliesLabel?: string;
}

/**
 * One line of the conversation, in Inter. Liber speaks plainly, in the open, with no bubble or repeated mark so long
 * answers read like a clean document. You speak in a soft borderless filled well at the end edge (max 80% width).
 */
export function Message({ from, children, cite, replies, repliesLabel = "Quick replies", className, ...props }: MessageProps) {
  if (from === "user") {
    return (
      <div
        className={cn("arrive max-w-[80%] self-end rounded-2xl bg-sunken px-4 py-2.5 text-body-sm text-ink", className)}
        {...props}
      >
        <div className="whitespace-pre-wrap">{children}</div>
      </div>
    );
  }
  return (
    <div className={cn("arrive max-w-[96%] text-ink", className)} {...props}>
      <div className="text-body leading-relaxed">{children}</div>
      {cite ? <div className="mt-2.5">{cite}</div> : null}
      {replies ? (
        <div role="group" aria-label={repliesLabel} className="mt-3 flex flex-wrap gap-1.5">
          {replies}
        </div>
      ) : null}
    </div>
  );
}
