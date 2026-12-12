import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { IconScale } from "../icons/glyph";
import { ArrowLeftIcon, ExpandIcon, XIcon } from "../icons/glyphs";
import { cn } from "../lib/cn";
import { IconButton } from "./icon-button";

export interface WorkspaceTab {
  readonly key: string;
  readonly title: string;
  readonly icon?: ReactNode;
}

export interface WorkspaceTabsProps extends Omit<ComponentProps<"div">, "children" | "onSelect"> {
  /** Open tabs shown in order. */
  tabs: readonly WorkspaceTab[];
  activeKey: string;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onExpand?: () => void;
  onCloseAll: () => void;
  /** Shown on narrow/phone split views to return to the conversation. */
  onBack?: () => void;
  backLabel?: string;
  /** Accessible name for the tablist. Defaults to "Workspace tabs". */
  label?: string;
}

function overflowOf(strip: HTMLElement): string | undefined {
  const start = strip.scrollLeft > 1;
  const end = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
  if (start && end) return "start end";
  if (start) return "start";
  if (end) return "end";
  return undefined;
}

function nextTabIndex(key: string, current: number, count: number, rtl: boolean): number {
  const last = count - 1;
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (key === (rtl ? "ArrowLeft" : "ArrowRight")) return current >= last ? 0 : current + 1;
  if (key === (rtl ? "ArrowRight" : "ArrowLeft")) return current <= 0 ? last : current - 1;
  return -1;
}

/**
 * Accessible Split View workspace tab strip with roving tabIndex, Left/Right/Home/End/Delete keyboard navigation,
 * sibling tab & close buttons (never nested interactive buttons), edge scroll fades, expand, close-all, and back button.
 */
export function WorkspaceTabs({
  tabs,
  activeKey,
  onSelect,
  onClose,
  onExpand,
  onCloseAll,
  onBack,
  backLabel = "Back",
  label = "Workspace tabs",
  className,
  ...props
}: WorkspaceTabsProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());
  const [overflow, setOverflow] = useState<string | undefined>(undefined);
  const keysSignature = tabs.map((t) => t.key).join("\n");

  const measure = useCallback(() => {
    if (stripRef.current) setOverflow(overflowOf(stripRef.current));
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [measure, keysSignature, activeKey]);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const activeButton = buttonRefs.current.get(activeKey);
    if (!strip || !activeButton) return;
    if (typeof activeButton.scrollIntoView === "function") {
      activeButton.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    setOverflow(overflowOf(strip));
  }, [activeKey]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (tabs.length === 0) return;
    const focused = tabs.findIndex((t) => buttonRefs.current.get(t.key) === document.activeElement);
    const current = focused >= 0 ? focused : Math.max(0, tabs.findIndex((t) => t.key === activeKey));
    if (event.key === "Delete") {
      const target = tabs[current];
      if (target) {
        event.preventDefault();
        onClose(target.key);
      }
      return;
    }
    const rtl = typeof getComputedStyle === "function" && getComputedStyle(event.currentTarget).direction === "rtl";
    const next = nextTabIndex(event.key, current, tabs.length, rtl);
    const target = tabs[next];
    if (next < 0 || !target) return;
    event.preventDefault();
    onSelect(target.key);
    buttonRefs.current.get(target.key)?.focus();
  };

  return (
    <div className={cn("flex h-13 min-w-0 items-center gap-2 border-b border-line px-3", className)} {...props}>
      {onBack ? <IconButton label={backLabel} icon={<ArrowLeftIcon />} shape="square" size="sm" onClick={onBack} /> : null}
      <div
        ref={stripRef}
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
        data-overflow={overflow}
        onKeyDown={handleKeyDown}
        onScroll={(event) => {
          setOverflow(overflowOf(event.currentTarget));
        }}
        className="flex min-w-0 flex-1 items-center gap-1 scroll-fade-x py-1"
      >
        <IconScale size={16}>
          {tabs.map((tab) => {
            const active = tab.key === activeKey;
            return (
              <div
                key={tab.key}
                data-state={active ? "active" : "inactive"}
                className={cn(
                  "flex h-8 max-w-50 min-w-0 shrink-0 items-center rounded-nav transition-[background-color,color] duration-hover ease-out",
                  active ? "bg-sunken-active text-ink" : "text-ink-2 hover-fine:bg-rail-hover hover-fine:text-ink",
                )}
              >
                <button
                  ref={(node) => {
                    if (node) buttonRefs.current.set(tab.key, node);
                    else buttonRefs.current.delete(tab.key);
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => {
                    onSelect(tab.key);
                  }}
                  className={cn(
                    "flex h-full min-w-0 flex-1 items-center gap-2 rounded-nav ps-2.5 text-start text-control focus-visible:-outline-offset-2",
                    active ? "pe-1" : "pe-2.5",
                  )}
                >
                  {tab.icon ? (
                    <span aria-hidden="true" className={cn("inline-flex shrink-0", active ? "text-ink" : "text-ink-3")}>
                      {tab.icon}
                    </span>
                  ) : null}
                  <span className="min-w-0 truncate">{tab.title}</span>
                </button>
                {active ? (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={() => {
                      onClose(tab.key);
                    }}
                    className="relative me-1 grid size-5 shrink-0 place-items-center rounded-2xs text-ink-3 detent-small hover-fine:bg-wash hover-fine:text-ink focus-visible:-outline-offset-1 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']"
                  >
                    <XIcon size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </IconScale>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {onExpand ? <IconButton label="Open as a page" icon={<ExpandIcon />} shape="square" size="sm" onClick={onExpand} /> : null}
        <IconButton label="Close panel" icon={<XIcon />} shape="square" size="sm" onClick={onCloseAll} />
      </div>
    </div>
  );
}
