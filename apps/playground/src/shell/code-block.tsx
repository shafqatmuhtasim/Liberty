import { IconButton, cn } from "@liberty/ds";
import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { CODE_CLASS, tokenize } from "./highlight";

const CONFIRM_MS = 1800;

/**
 * The icon that says "copy" becomes the icon that says "copied" in place: the old one shrinks to
 * a quarter and fades out of focus while the new one grows in. Same ease, no bounce.
 */
function SwapIcon({ copied }: { copied: boolean }) {
  const base = "col-start-1 row-start-1 transition-[scale,opacity,filter] duration-copy ease-out";
  const hidden = "scale-25 opacity-0 blur-tick";
  return (
    <span className="grid place-items-center">
      <CopyIcon aria-hidden="true" className={cn(base, copied && hidden)} />
      <CheckIcon aria-hidden="true" className={cn(base, !copied && hidden)} />
    </span>
  );
}

/** The copy button for a block of text, with a confirmation announced to screen readers. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, CONFIRM_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);
  return (
    <>
      <IconButton
        label={label}
        icon={<SwapIcon copied={copied} />}
        onClick={() => {
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
          });
        }}
      />
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
}

/** Highlighted code with a copy button. Long lines scroll inside the block, never the page. */
export function CodeBlock({ code }: { code: string }) {
  const source = code.trim();
  return (
    <div className="relative bg-surface">
      <pre
        tabIndex={0}
        className="overflow-x-auto px-5 py-4 pe-16 font-mono text-code text-ink-2 -outline-offset-2"
      >
        <code>
          {tokenize(source).map((token, index) => (
            // The source never changes under a block, so position is a stable key.
            <span key={index} className={CODE_CLASS[token.kind]}>
              {token.text}
            </span>
          ))}
        </code>
      </pre>
      <div className="absolute end-2.5 top-2.5">
        <CopyButton text={source} label="Copy code" />
      </div>
    </div>
  );
}
