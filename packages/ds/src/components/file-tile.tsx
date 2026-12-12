import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { cn } from "../lib/cn";

export type FileTileTone = "blue" | "emerald" | "violet" | "neutral";

export interface FileTileProps extends Omit<ComponentProps<"button">, "children" | "onClick" | "type"> {
  title: string;
  kindLabel: string;
  kindTone?: FileTileTone;
  icon: ReactNode;
  previewHeading?: string;
  previewLines?: readonly string[];
  previewGrid?: readonly (readonly string[])[];
  onOpen: () => void;
  unavailable?: boolean;
}

const KIND_TONE: Readonly<Record<FileTileTone, string>> = {
  blue: "bg-file-doc text-white",
  emerald: "bg-file-sheet text-white",
  violet: "bg-file-violet text-white",
  neutral: "bg-ink-2 text-ink-inverse",
};

/**
 * Deliverable card with a recessed miniature page/grid preview well above a hairline divider and a footer
 * pairing the deliverable title with its colored micro type icon and metadata.
 */
export function FileTile({
  title,
  kindLabel,
  kindTone = "blue",
  icon,
  previewHeading,
  previewLines,
  previewGrid,
  onOpen,
  unavailable = false,
  className,
  ...props
}: FileTileProps) {
  return (
    <button
      type="button"
      disabled={unavailable}
      onClick={onOpen}
      className={cn(
        "relative isolate block w-full min-w-0 overflow-hidden rounded-card bg-raised text-start shadow-card detent-card",
        !unavailable && "veil",
        "disabled:opacity-60",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="block h-31.5 overflow-hidden border-b border-line bg-sunken px-[18%] pt-4.5">
        <span className="block h-full overflow-hidden rounded-t-row bg-raised px-3.5 py-3 text-preview-body text-ink-2 shadow-hairline">
          {previewHeading ? <span className="mb-1 block truncate text-preview-heading text-ink">{previewHeading}</span> : null}
          {previewLines
            ? previewLines.map((line, index) => (
                <span key={index} className="block">
                  {line}
                </span>
              ))
            : null}
          {previewGrid ? (
            <span className="grid gap-y-1">
              {previewGrid.map((row, rowIndex) => (
                <span key={rowIndex} className="grid grid-cols-[2fr_1fr_1fr] gap-x-2">
                  {row.map((cell, cellIndex) => (
                    <span key={cellIndex} className="truncate">
                      {cell}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          ) : null}
        </span>
      </span>

      <span className="block px-4 pt-3 pb-3.25">
        <span className="block truncate text-body text-ink">{title}</span>
        <span className="mt-0.75 flex items-center gap-2 text-body-sm text-ink-3">
          <span aria-hidden="true" className={cn("grid h-4.5 w-4 shrink-0 place-items-center rounded-micro", KIND_TONE[kindTone])}>
            <IconScale size={11}>{icon}</IconScale>
          </span>
          <span className="min-w-0 truncate">{kindLabel}</span>
        </span>
      </span>
    </button>
  );
}
