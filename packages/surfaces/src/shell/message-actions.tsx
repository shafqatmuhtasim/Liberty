import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { displayChatText } from "@liberty/domain";
import type { LedgerMessage } from "@liberty/domain";
import { CheckIcon, CopyIcon, IconButton, RefreshIcon, TrashIcon, cn, toast } from "@liberty/ds";
import { useEffect, useState } from "react";

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

/** Extracts clean readable prose from a ledger message, resolving any inline mention placeholders. */
export function readableMessageText(message: LedgerMessage): string {
  const chunks: string[] = [];
  let current = "";

  for (const part of message.parts) {
    if (part.part === "text") {
      current += displayChatText(part.text, part.inline);
      continue;
    }
    if (current.trim()) chunks.push(current.trim());
    current = "";
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.join("\n\n");
}

function CopyAction({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1600);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  const handleCopy = () => {
    const clipboard = globalThis.navigator?.clipboard;
    if (!clipboard) {
      toast("Copy failed. Select it and copy by hand.");
      return;
    }
    void clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
      })
      .catch(() => {
        toast("Copy failed. Select it and copy by hand.");
      });
  };

  return (
    <IconButton
      label={copied ? "Copied" : "Copy"}
      icon={copied ? <CheckIcon /> : <CopyIcon />}
      size="xs"
      shape="square"
      onClick={handleCopy}
    />
  );
}

export interface MessageActionsProps {
  readonly message: LedgerMessage;
  readonly from: "user" | "liber";
  readonly durable: boolean;
  readonly onTryAgain?: (() => void) | undefined;
}

/** Quiet per-message actions: Copy, optional Try again, and Forget. */
export function MessageActions({ message, from, durable, onTryAgain }: MessageActionsProps) {
  const store = useOptionalLiberty();
  if (!durable) return null;

  const canForget = store !== null && typeof store.forget === "function";
  const forget = () => {
    if (!store) return;
    void store
      .forget({ kind: "ledger", id: message.id })
      .then((report) => {
        const n = report.needsReview.length;
        toast(n > 0 ? `Forgotten. ${String(n)} ${n === 1 ? "item" : "items"} marked for review.` : "Forgotten.");
      })
      .catch(() => {
        toast("Couldn’t reach the server. Try again.");
      });
  };

  if (from === "user") {
    if (!canForget) return null;
    return (
      <div className="-mt-3 -mb-6 flex h-6 items-center justify-end opacity-0 transition-opacity duration-hover ease-out group-hover/line:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
        <IconButton label="Forget this message" icon={<TrashIcon />} size="xs" shape="square" onClick={forget} />
      </div>
    );
  }

  const readable = readableMessageText(message);
  if (!readable && !onTryAgain && !canForget) return null;

  return (
    <div className="-ms-1.5 flex items-center gap-0.5">
      {readable ? <CopyAction text={readable} /> : null}
      {onTryAgain ? <IconButton label="Try again" icon={<RefreshIcon />} size="xs" shape="square" onClick={onTryAgain} /> : null}
      {canForget ? (
        <span
          className={cn(
            "inline-flex opacity-0 transition-opacity duration-hover ease-out",
            "group-hover/line:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <IconButton label="Forget this message" icon={<TrashIcon />} size="xs" shape="square" onClick={forget} />
        </span>
      ) : null}
    </div>
  );
}
