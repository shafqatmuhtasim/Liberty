import { IconContext } from "@phosphor-icons/react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ComponentProps, KeyboardEvent, ReactNode } from "react";
import { cn } from "../lib/cn";

export type TabsVariant = "underline" | "pill";

export interface TabItem {
  /** Stable id: the value the strip reports and the key of its panel. */
  id: string;
  /** The visible name of the tab. It is also its accessible name. */
  label: string;
  /** A Phosphor icon in regular weight, sized by the strip. */
  icon?: ReactNode;
  /** A quiet tabular count after the name, such as the open tasks behind it. Zero is shown; leave it out to hide it. */
  count?: number;
  /** A terracotta point after the name: something in this tab wants you, or is not saved yet. */
  dot?: boolean;
  /** What the point means, spoken in place of it. "Needs you" unless you say otherwise. */
  dotLabel?: string;
}

export interface TabsProps extends Omit<ComponentProps<"div">, "children" | "onChange" | "aria-label" | "id"> {
  /** Names the tab list for screen readers, for example "Space sections". */
  label: string;
  items: readonly TabItem[];
  /** The id of the open tab. */
  value: string;
  onValueChange: (id: string) => void;
  /** Sits at the end of the strip, outside the scrolling tabs: an add-tab button or a view switch. */
  trailing?: ReactNode;
  /** underline: a workbench strip on a hairline floor, with an ink bar that slides to the open tab. pill: quiet pills, the open one raised. */
  variant?: TabsVariant;
  /** Draw the underline strip's own hairline floor. Turn it off where the bar it sits in already has one edge to edge. */
  rule?: boolean;
  /** Pair the strip with its panels: each tab becomes `<id>-tab-<item>` and controls `<id>-panel-<item>`, which a TabPanel with the same id renders. */
  id?: string;
}

interface Bar {
  readonly x: number;
  readonly w: number;
}

const tabId = (base: string, item: string) => `${base}-tab-${item}`;
const panelId = (base: string, item: string) => `${base}-panel-${item}`;

/** Which ends of a sideways strip have more waiting past them, for scroll-fade-x. */
function overflowOf(strip: HTMLElement): string | undefined {
  const start = strip.scrollLeft > 1;
  const end = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
  if (start && end) return "start end";
  if (start) return "start";
  if (end) return "end";
  return undefined;
}

/**
 * A workbench's row of tabs. The underline strip sits on a hairline floor and an ink bar slides under the open tab:
 * a 1px bar translated to the tab's start and scaled to its width, so only transforms move and choosing again
 * mid-slide retargets from where it is. It appears in place on first paint and never sweeps in from the edge. The
 * pill strip is quieter: the open tab is a raised pill with a hairline. Many tabs scroll sideways with no scrollbar,
 * the edges fading only where more is waiting, and the open tab is always scrolled into view. Arrow keys, Home and
 * End move focus and the choice with it, as in a radio group; only the open tab is in the tab order.
 */
export function Tabs({ label, items, value, onValueChange, trailing, variant = "underline", rule = true, id, className, ...props }: TabsProps) {
  const strip = useRef<HTMLDivElement>(null);
  const tabs = useRef(new Map<string, HTMLButtonElement>());
  const [bar, setBar] = useState<Bar | null>(null);
  const [placed, setPlaced] = useState(false);
  const [overflow, setOverflow] = useState<string | undefined>(undefined);
  const underline = variant === "underline";
  // The set of tabs, as one value: a new array with the same tabs is not a change.
  const ids = items.map((item) => item.id).join("\n");

  const measure = useCallback(() => {
    const list = strip.current;
    if (!list) return;
    setOverflow(overflowOf(list));
    const tab = tabs.current.get(value);
    if (!tab) {
      setBar(null);
      return;
    }
    // The bar runs under the tab's words, not its padding.
    const style = getComputedStyle(tab);
    const x = tab.offsetLeft + Number.parseFloat(style.paddingLeft);
    const w = tab.offsetWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    setBar((last) => (last && last.x === x && last.w === w ? last : { x, w }));
  }, [value]);

  // Place the bar under the open tab whenever the choice or the set of tabs changes.
  useLayoutEffect(() => {
    measure();
  }, [measure, ids]);

  // Keep the open tab in view inside the strip, without scrolling the page, only when the choice changes: a
  // re-render never pulls back a strip you have scrolled by hand.
  useLayoutEffect(() => {
    const list = strip.current;
    const tab = tabs.current.get(value);
    if (!list || !tab) return;
    const start = tab.offsetLeft;
    const end = start + tab.offsetWidth;
    if (start < list.scrollLeft) list.scrollLeft = Math.max(0, start - 24);
    else if (end > list.scrollLeft + list.clientWidth) list.scrollLeft = end - list.clientWidth + 24;
  }, [value]);

  // The first placement is a jump; every one after it slides.
  useLayoutEffect(() => {
    if (bar === null || placed) return;
    const frame = requestAnimationFrame(() => {
      setPlaced(true);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [bar, placed]);

  // Labels settle when the face loads and widths change with the window: measure again whenever the strip resizes.
  useLayoutEffect(() => {
    const list = strip.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    for (const tab of tabs.current.values()) observer.observe(tab);
    return () => {
      observer.disconnect();
    };
  }, [measure, ids]);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = items.findIndex((item) => item.id === value);
    const last = items.length - 1;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === (rtl ? "ArrowLeft" : "ArrowRight")
            ? index >= last
              ? 0
              : index + 1
            : event.key === (rtl ? "ArrowRight" : "ArrowLeft")
              ? index <= 0
                ? last
                : index - 1
              : -1;
    const target = items[next];
    if (next < 0 || !target) return;
    event.preventDefault();
    onValueChange(target.id);
    tabs.current.get(target.id)?.focus();
  };

  const geometry = bar ? ({ "--tab-x": `${String(bar.x)}px`, "--tab-w": String(bar.w) } as CSSProperties) : undefined;

  return (
    <div className={cn("flex min-w-0 items-center gap-3", underline ? "h-11" : "h-9", underline && rule && "shadow-rule-bottom", className)} {...props}>
      <div
        ref={strip}
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
        data-overflow={overflow}
        onKeyDown={move}
        onScroll={(event) => {
          setOverflow(overflowOf(event.currentTarget));
        }}
        style={geometry}
        className={cn("relative flex h-full min-w-0 flex-1 scroll-fade-x", underline ? "items-stretch gap-1" : "items-center gap-0.5")}
      >
        <IconContext.Provider value={{ size: underline ? 16 : 15, weight: "regular" }}>
          {items.map((item) => {
            const open = item.id === value;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  if (node) tabs.current.set(item.id, node);
                  else tabs.current.delete(item.id);
                }}
                type="button"
                role="tab"
                aria-selected={open}
                tabIndex={open ? 0 : -1}
                data-state={open ? "active" : "inactive"}
                {...(id ? { id: tabId(id, item.id), "aria-controls": panelId(id, item.id) } : {})}
                onClick={() => {
                  if (!open) onValueChange(item.id);
                }}
                className={cn(
                  "group/tab relative inline-flex shrink-0 items-center gap-2 font-medium whitespace-nowrap focus-visible:-outline-offset-2",
                  underline
                    ? "h-full rounded-xs px-2.5 text-body-sm text-ink-3 transition-[color] duration-hover ease-out hover-fine:text-ink data-[state=active]:text-ink"
                    : "h-7.5 rounded-full px-3 text-label text-ink-2 detent hover-fine:bg-wash hover-fine:text-ink data-[state=active]:bg-raised data-[state=active]:text-ink data-[state=active]:shadow-raised data-[state=active]:hover-fine:bg-raised",
                )}
              >
                {item.icon ? (
                  <span aria-hidden="true" className="inline-grid text-ink-3 transition-[color] duration-hover ease-out group-hover/tab:text-ink-2 group-data-[state=active]/tab:text-ink">
                    {item.icon}
                  </span>
                ) : null}
                <span>{item.label}</span>
                {item.count === undefined ? null : (
                  <span
                    className={cn(
                      "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.25 text-micro font-medium tabular-nums",
                      "transition-[color,background-color] duration-hover ease-out",
                      "bg-wash text-ink-3 group-data-[state=active]/tab:bg-wash-2 group-data-[state=active]/tab:text-ink-2",
                    )}
                  >
                    {item.count}
                  </span>
                )}
                {item.dot ? (
                  <span role="img" aria-label={item.dotLabel ?? "Needs you"} className="size-1.5 shrink-0 rounded-full bg-attention" />
                ) : null}
              </button>
            );
          })}
        </IconContext.Provider>
        {underline && bar ? (
          <span
            aria-hidden="true"
            data-placed={placed ? "" : undefined}
            className={cn(
              "pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-ink",
              "translate-x-[var(--tab-x)] scale-x-[var(--tab-w)]",
              "motion-safe:data-placed:transition-[translate,scale] motion-safe:data-placed:duration-thumb motion-safe:data-placed:ease-detent",
            )}
          />
        ) : null}
      </div>
      {trailing ? <div className="flex shrink-0 items-center gap-1.5">{trailing}</div> : null}
    </div>
  );
}

export interface TabPanelProps extends Omit<ComponentProps<"div">, "id" | "role"> {
  /** The same id given to the Tabs this panel belongs to. */
  tabs: string;
  /** The tab this panel shows. */
  value: string;
}

/** The region a tab opens, labelled by its tab and reachable with Tab, so a panel with nothing to focus is still read. */
export function TabPanel({ tabs, value, className, ...props }: TabPanelProps) {
  return (
    <div
      role="tabpanel"
      id={panelId(tabs, value)}
      aria-labelledby={tabId(tabs, value)}
      tabIndex={0}
      className={cn("min-w-0 focus-visible:outline-offset-4", className)}
      {...props}
    />
  );
}
