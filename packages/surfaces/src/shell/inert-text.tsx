import { cn } from "@liberty/ds";
import type { ExternalText } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";

export interface InertTextProps {
  readonly text: ExternalText;
  /** Who wrote it, such as "From an inbox card". */
  readonly source?: string;
  readonly className?: string;
  /**
   * block: a quoted inset with its source above. plain: the same words with no inset, for a container that already
   * seals them. line: one truncated line with no chrome, for a row in a list.
   */
  readonly variant?: "block" | "plain" | "line";
}

/**
 * Words someone outside wrote, shown and never obeyed: plain text in a quiet inset, with no links, no markup and
 * nothing that can run. The surfaces open sealed text here and only here, and only to put it on screen.
 */
export function InertText({ text, source = "External content", className, variant = "block" }: InertTextProps) {
  if (variant === "line") {
    return (
      <span translate="no" title={source} className={cn("block min-w-0 truncate", className)}>
        {unsealExternalText(text).replace(/\s+/g, " ").trim()}
      </span>
    );
  }
  return (
    <figure className={cn(variant === "block" && "rounded-xs bg-sunken px-3 py-2.5 border border-line", className)}>
      <figcaption className="mb-1 text-caption text-ink-3">{source}</figcaption>
      <blockquote translate="no" className="text-body-sm wrap-break-word whitespace-pre-line text-ink-2">
        {unsealExternalText(text)}
      </blockquote>
    </figure>
  );
}
