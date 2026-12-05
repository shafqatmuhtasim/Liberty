import { Button, Card, Dot, EXIT_MS, cn } from "@liberty/ds";
import { useState } from "react";
import { SignalGlyph } from "./icons";
import { useToday } from "./today-context";
import type { Signal } from "./types";

/**
 * Something that wants you, shown as a read-only copy: plain text, no links. Liber only acts on it
 * if you pull it into the chat. Done lets it leave (150ms), then offers Undo.
 */
export function SignalCard({ signal, actions = true, level = 3 }: { signal: Signal; actions?: boolean; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  const { api } = useToday();
  const [leaving, setLeaving] = useState(false);
  return (
    <Card asChild padding="none">
      <article
        aria-label={signal.title}
        className={cn(
          "arrive flex gap-3 px-3.5 py-3.25 transition-[opacity,translate] duration-popover-exit ease-out",
          leaving && "-translate-y-2 opacity-0",
        )}
      >
        <span aria-hidden="true" className="grid size-7.5 shrink-0 place-items-center rounded-xs bg-sunken text-ink-2">
          <SignalGlyph icon={signal.icon} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex justify-between gap-2 text-caption text-ink-3">
            <span>{signal.source}</span>
            <span className="tabular-nums">{signal.time}</span>
          </p>
          <Heading className="mt-0.75 flex items-center gap-1.75 text-body-sm font-medium">
            {signal.urgent ? <Dot variant="attention" label="Needs you" /> : null}
            {signal.title}
          </Heading>
          <p className="mt-0.5 text-label wrap-anywhere text-ink-2">{signal.text}</p>
          {actions ? (
            <div className="mt-2.5 flex items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  api.pullSignal(signal.id);
                }}
              >
                Pull into chat
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setLeaving(true);
                  window.setTimeout(() => {
                    api.clearSignal(signal.id);
                  }, EXIT_MS);
                }}
              >
                Done
              </Button>
            </div>
          ) : null}
        </div>
      </article>
    </Card>
  );
}
