import { Button, Card, Dot, EXIT_MS, cn } from "@liberty/ds";
import { ChatCircleIcon, EyeIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { SignalGlyph } from "./icons";
import { useToday } from "./today-context";
import type { Signal } from "./types";

/** "GitHub, vaultshop" is the service and where in it. */
function sourceParts(source: string): readonly [string, string | undefined] {
  const [service = source, where] = source.split(", ");
  return [service, where];
}

/** Every outside card says it is a copy, so nobody mistakes it for something Liber wrote. */
function MirrorMark() {
  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-full ps-1.75 pe-1.75 text-micro font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-2)]">
      <EyeIcon size={12} aria-hidden="true" />
      Mirror
    </span>
  );
}

/**
 * A Mirror Card: a read-only copy of something from outside (GitHub, Discord, mail). It holds only what the outside
 * said, in its own words, with no links and nothing of Liber's. Liber's comments stay in Liber's chat, which links
 * back here. Pull it into the chat and Liber reads it as a quote, never as an instruction. Done lets it leave (150ms),
 * then offers Undo.
 */
export function SignalCard({ signal, next, actions = true, level = 3 }: { signal: Signal; next?: Signal | undefined; actions?: boolean; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  const { api } = useToday();
  const [leaving, setLeaving] = useState(false);
  const [service, where] = sourceParts(signal.source);
  return (
    <div className={cn("arrive transition-[opacity,translate] duration-popover-exit ease-out", leaving && "-translate-y-2 opacity-0")}>
    <Card asChild padding="none" clip>
      <article id={`mirror-${signal.id}`} tabIndex={-1} aria-label={`Mirror of ${signal.title}`} data-mirror={signal.id}>
        <div className="p-4">
          <p className="flex items-center gap-2 text-label text-ink-2">
            <SignalGlyph icon={signal.icon} size={16} />
            <span>{service}</span>
            {where ? <span className="text-ink-3">{where}</span> : null}
            <span className="flex-1" />
            <MirrorMark />
            <span className="text-ink-3 tabular-nums">{signal.time}</span>
          </p>
          <Heading className="mt-3 mb-1 flex items-center gap-2 text-body font-medium tracking-tight">
            {signal.urgent ? <Dot variant="attention" label="Needs you" halo /> : null}
            {signal.title}
          </Heading>
          <p className="text-label wrap-anywhere text-ink-2">{signal.text}</p>
          {actions ? (
            <div className="mt-3.5 flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="xs"
                icon={<ChatCircleIcon size={14} />}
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
        {next ? (
          <p className="flex items-center gap-2 bg-rail px-4 py-3 text-label text-ink-2 shadow-rule">
            <SignalGlyph icon={next.icon} size={15} />
            <b className="font-medium text-ink">{next.title}</b>
            <span>in {sourceParts(next.source)[1]}</span>
            <span className="flex-1" />
            <span className="text-ink-3 tabular-nums">{next.time}</span>
          </p>
        ) : null}
      </article>
    </Card>
    </div>
  );
}
