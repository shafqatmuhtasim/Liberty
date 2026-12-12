import { Button, CheckIcon } from "@liberty/ds";
import { useState } from "react";
import { useOptionalShell } from "../context";
import type { BlockOf } from "./hydration";
import { plural } from "./hydration";
import { WidgetCard } from "./widget-grid";

/** Structured comparison card letting the owner pick an option directly into conversation. */
export function ComparisonTableWidget({ block }: { readonly block: BlockOf<"comparison"> }) {
  const shell = useOptionalShell();
  const [picked, setPicked] = useState<string | null>(null);

  return (
    <WidgetCard title={block.params.title} meta={plural(block.params.options.length, "option")}>
      <ul aria-label="Options" className="grid grid-cols-2 gap-x-5 @max-popover-md:grid-cols-1">
        {block.params.options.map((option) => (
          <li key={option.name} className="flex min-w-0 flex-col gap-2 border-t border-line pt-3 pb-1">
            <p className="flex items-center gap-1.5 text-label text-pretty text-ink">
              {option.name}
              {picked === option.name ? <CheckIcon size={13} label="Picked" /> : null}
            </p>
            {option.points.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {option.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-label text-pretty text-ink-2">
                    <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-ink-4" />
                    <span className="min-w-0">{point}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-auto">
              <Button
                variant="ghost"
                size="xs"
                disabled={picked !== null}
                onClick={() => {
                  setPicked(option.name);
                  shell?.ask(`Let's go with ${option.name}.`);
                }}
                className="-ms-2"
              >
                {picked === option.name ? "Picked" : `Pick ${option.name}`}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </WidgetCard>
  );
}
