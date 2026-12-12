import { useEffect, useRef } from "react";
import type { ComponentProps, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { XIcon } from "../icons/glyphs";
import { cn } from "../lib/cn";
import { Card } from "./card";
import { IconButton } from "./icon-button";

export interface SuggestionOption {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly icon?: ReactNode;
}

export interface SuggestionListProps extends Omit<ComponentProps<"div">, "children" | "id"> {
  /** DOM id of the listbox element, paired with aria-controls on the editor. */
  id: string;
  /** Screen-reader name for the listbox. */
  label: string;
  /** Quiet group heading shown at the top of the floating menu. */
  heading: string;
  options: readonly SuggestionOption[];
  /** Currently highlighted option id (either option.id or suggestionOptionId(id, option.id)). */
  activeId?: string;
  emptyText?: string;
  onPick: (id: string) => void;
  onHover?: (index: number) => void;
  onClose?: () => void;
}

/** Deterministic DOM id for a SuggestionList option, matching aria-activedescendant. */
export function suggestionOptionId(listId: string, optionId: string): string {
  return `${listId}-${optionId}`;
}

/**
 * Floating `/` skills & commands or `@` entity suggestion menu. Preserves editor caret and selection on pointer
 * down, exposes standard `listbox` / `option` semantics, and scrolls the active item into view automatically.
 */
export function SuggestionList({
  id,
  label,
  heading,
  options,
  activeId,
  emptyText = "No matches",
  onPick,
  onHover,
  onClose,
  className,
  ...props
}: SuggestionListProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof activeRef.current?.scrollIntoView === "function") {
      activeRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [activeId]);

  return (
    <Card
      variant="floating"
      padding="sm"
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      className={className}
      {...props}
    >
      <div className="max-h-75 overflow-y-auto scrollbar-quiet">
        <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-1.5">
          <p className="text-caption text-ink-3">{heading}</p>
          {onClose ? (
            <IconButton
              label="Close menu"
              icon={<XIcon size={13} />}
              shape="square"
              size="xs"
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={onClose}
            />
          ) : null}
        </div>
        {options.length === 0 ? (
          <p className="px-2.5 py-2 text-caption text-ink-3">{emptyText}</p>
        ) : (
          <div role="listbox" id={id} aria-label={label} className="flex flex-col gap-0.5">
            {options.map((option, index) => {
              const optionDomId = suggestionOptionId(id, option.id);
              const active = activeId === option.id || activeId === optionDomId;
              return (
                <button
                  key={option.id}
                  ref={active ? activeRef : undefined}
                  id={optionDomId}
                  type="button"
                  role="option"
                  aria-selected={active}
                  tabIndex={-1}
                  onMouseEnter={() => {
                    onHover?.(index);
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    onPick(option.id);
                  }}
                  className={cn(
                    "flex min-h-9.5 w-full items-center gap-2.5 rounded-row px-2.5 py-1.5 text-start transition-[background-color] duration-hover ease-out select-none",
                    active ? "bg-sunken-active text-ink" : "text-ink hover-fine:bg-sunken",
                  )}
                >
                  {option.icon ? (
                    <IconScale size={17}>
                      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center text-ink-3">
                        {option.icon}
                      </span>
                    </IconScale>
                  ) : null}
                  <span className="max-w-3/5 shrink-0 truncate text-control">{option.label}</span>
                  {option.description ? <span className="min-w-0 flex-1 truncate text-label text-ink-3">{option.description}</span> : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
