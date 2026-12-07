import { cn } from "@liberty/ds";
import type { ExternalText } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";

export interface InertTextProps {
  readonly text: ExternalText;
  /** Who wrote it, such as "From an inbox card". */
  readonly source?: string;
  readonly className?: string;
}

/**
 * Words someone outside wrote, shown and never obeyed: plain text in a quiet inset, with no links, no markup and
 * nothing that can run. The surfaces open sealed text here and only here, and only to put it on screen.
 */
export function InertText({ text, source = "Quoted from outside", className }: InertTextProps) {
  return (
    <figure className={cn("rounded-sm bg-sunken px-3 py-2.5 shadow-hairline", className)}>
      <figcaption className="mb-1 text-caption text-ink-3">{source}</figcaption>
      <blockquote translate="no" className="text-body-sm wrap-break-word whitespace-pre-line text-ink-2">
        {unsealExternalText(text)}
      </blockquote>
    </figure>
  );
}
