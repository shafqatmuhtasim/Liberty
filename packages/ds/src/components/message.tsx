import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Mark } from "./mark";

export type MessageFrom = "liber" | "user";

export interface MessageProps extends Omit<ComponentProps<"div">, "children"> {
  /** liber: plain text under its own small bloom. user: a pale bubble with the sharper corner at the end. */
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
 * One line of the conversation, in Inter. Liber speaks plainly, in the open, under its own small bloom: no bubble to
 * sit inside, so a long answer reads like a page. You speak in a pale bubble with a hairline and a sharper 6px corner
 * at the end. New lines arrive 6px below their place and fade in.
 */
export function Message({ from, children, cite, replies, repliesLabel = "Quick replies", className, ...props }: MessageProps) {
  if (from === "user") {
    return (
      <div
        className={cn("arrive max-w-[88%] self-end rounded-xl rounded-ee-2xs bg-sunken px-3.5 py-2.25 text-body-sm text-ink shadow-hairline", className)}
        {...props}
      >
        <div className="whitespace-pre-wrap">{children}</div>
      </div>
    );
  }
  return (
    <div className={cn("arrive max-w-[94%] text-ink", className)} {...props}>
      <span role="img" aria-label="Liber" className="mb-1.5 block size-3 text-ink-2">
        <Mark brand="liber" />
      </span>
      <div className="text-body-sm leading-normal">{children}</div>
      {cite ? <div className="mt-2">{cite}</div> : null}
      {replies ? (
        <div role="group" aria-label={repliesLabel} className="mt-2.5 flex flex-wrap gap-1.5">
          {replies}
        </div>
      ) : null}
    </div>
  );
}
