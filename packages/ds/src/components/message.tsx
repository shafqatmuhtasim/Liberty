import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export type MessageFrom = "liber" | "user";

export interface MessageProps extends Omit<ComponentProps<"div">, "children"> {
  /** liber: plain 15px prose directly on the page with no bubble or avatar. user: a soft borderless bubble at the end edge. */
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
 * answers read like a clean document. You speak in a soft borderless bubble (18px corners, a hair darker than the well)
 * at the end edge, at most 78% of the column wide.
 */
export function Message({ from, children, cite, replies, repliesLabel = "Quick replies", className, ...props }: MessageProps) {
  if (from === "user") {
    return (
      <div className={cn("arrive max-w-[78%] self-end rounded-xl bg-bubble px-4 py-2.5 text-body text-ink", className)} {...props}>
        <div className="whitespace-pre-wrap">{children}</div>
      </div>
    );
  }
  return (
    <div className={cn("arrive max-w-full text-ink", className)} {...props}>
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
