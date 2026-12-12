import { useEffect, useRef } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { cn } from "../lib/cn";
import { project, rubberband, spring } from "../lib/motion";
import type { SpringHandle } from "../lib/motion";
import { SHEET_DISMISS_SHARE, SHEET_QUERY, SHEET_STRETCH } from "../lib/timing";
import { trackPointer } from "../lib/track-pointer";

export interface DrawerProps extends Omit<ComponentProps<"aside">, "children" | "aria-label"> {
  /** Names the panel for screen readers, for example "Liber". */
  label: string;
  open: boolean;
  /** Asked to close when Escape is pressed in the panel, or a sheet is pulled down and let go. */
  onOpenChange: (open: boolean) => void;
  /** The top row: a name and a close button. On a phone it is also a place to grab the sheet. */
  header?: ReactNode;
  /** The row at the bottom, such as a Composer. */
  footer?: ReactNode;
  /** The scrolling body. It fades under the header and the footer. */
  children: ReactNode;
  /** A panel that sits flush in a frame: square corners and a hairline on its start edge, not a raised card. A sheet on a phone is the same. */
  flush?: boolean;
  /** A translucent panel that lets the scene behind it through, for Lockdown. */
  glass?: boolean;
}

const INTERACTIVE = "button, a, input, textarea, select, [role='button']";

interface Flight {
  handle: SpringHandle;
  to: number;
  close: boolean;
}

/** How far a sheet is from its resting place, in pixels: what a gesture continues from, even mid-transition. */
function offsetOf(sheet: HTMLElement): number {
  return sheet.getBoundingClientRect().top - (document.documentElement.clientHeight - sheet.offsetHeight);
}

/**
 * The Liber panel. On a wide window it is a card in the layout that slides 24px in from the side
 * while it fades, in 280ms, and goes quicker; closed it is `inert`, so nothing in it can be
 * reached. At 640px and below it becomes a bottom sheet with a grab handle,
 * and the page behind it dims under a scrim that fades with it and closes it on a tap. The sheet follows
 * the pointer 1:1, lets go of what the release velocity carries it to, and either springs
 * back or off the bottom. Pulled upward it resists. Grab it again while it is still moving
 * and it carries on from where it is, not from where it was headed.
 */
export function Drawer({ label, open, onOpenChange, header, footer, children, flush = false, glass = false, className, onKeyDown, ...props }: DrawerProps) {
  const sheet = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const flight = useRef<Flight | null>(null);

  // Once the sheet is closed in state, hand it back to the stylesheet: it is already where closed puts it.
  useEffect(() => {
    const element = sheet.current;
    if (!element || open) return;
    element.style.translate = "";
    element.style.transition = "";
    if (scrim.current) {
      scrim.current.style.opacity = "";
      scrim.current.style.transition = "";
    }
  }, [open]);
  useEffect(
    () => () => {
      flight.current?.handle.stop();
    },
    [],
  );

  const begin = (event: ReactPointerEvent<HTMLElement>) => {
    const element = sheet.current;
    if (!element || !open || !matchMedia(SHEET_QUERY).matches) return;
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;

    // Catch it where it is: a spring in flight stops, a transition is frozen on its first move.
    const caught = flight.current;
    caught?.handle.stop();
    flight.current = null;
    const height = element.offsetHeight;
    const start = caught ? caught.handle.value : offsetOf(element);
    let y = start;
    const place = (value: number) => {
      y = value;
      element.style.translate = `0 ${value}px`;
      // The scrim lets go of the page as the sheet leaves it.
      if (scrim.current) scrim.current.style.opacity = String(1 - Math.min(1, Math.max(0, value / height)));
    };
    const settle = () => {
      element.style.translate = "";
      element.style.transition = "";
      if (scrim.current) {
        scrim.current.style.opacity = "";
        scrim.current.style.transition = "";
      }
    };
    const fly = (to: number, velocity: number, close: boolean) => {
      let finished = false;
      const handle = spring({
        from: y,
        to,
        velocity,
        response: 0.3,
        damping: close ? 1 : 0.8,
        onUpdate: place,
        onDone: () => {
          finished = true;
          flight.current = null;
          if (close) {
            onOpenChange(false);
          } else {
            settle();
          }
        },
      });
      if (!finished) flight.current = { handle, to, close };
    };

    trackPointer(event, {
      onStart: () => {
        element.style.transition = "none";
        if (scrim.current) scrim.current.style.transition = "none";
        place(start);
      },
      onMove: (_dx, dy) => {
        const next = start + dy;
        place(next < 0 ? rubberband(next, SHEET_STRETCH) : next);
      },
      onEnd: ({ moved, vy }) => {
        if (!moved) {
          // A tap on a sheet that was in flight lets it carry on to where it was going.
          if (caught) fly(caught.to, 0, caught.close);
          return;
        }
        const close = y + project(vy) > height * SHEET_DISMISS_SHARE;
        fly(close ? height : 0, vy, close);
      },
    });
  };

  return (
    <>
      <div
        ref={scrim}
        aria-hidden="true"
        data-state={open ? "open" : "closed"}
        onClick={() => {
          onOpenChange(false);
        }}
        className="scrim-motion fixed inset-0 z-(--z-drawer) hidden max-sheet:block"
      />
      <aside
        ref={sheet}
        aria-label={label}
        data-state={open ? "open" : "closed"}
        inert={!open}
        onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
          onKeyDown?.(event);
          if (event.key === "Escape" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) onOpenChange(false);
        }}
        className={cn(
          "flex min-h-0 min-w-0 flex-col overflow-hidden drawer-motion",
          flush ? "rounded-none shadow-flush" : "rounded-xs shadow-raised",
          glass ? "bg-glass-strong backdrop-blur-glass" : "bg-drawer",
          "max-sheet:fixed max-sheet:inset-x-0 max-sheet:bottom-[max(0px,calc(100dvh-var(--app-top,0px)-var(--app-height,100dvh)))] max-sheet:z-(--z-drawer) max-sheet:h-[min(var(--size-sheet),calc(var(--app-height,100dvh)-0.75rem))] max-sheet:rounded-t-2xl max-sheet:rounded-b-none max-sheet:shadow-floating",
          className,
        )}
        {...props}
      >
        <div
          aria-hidden="true"
          onPointerDown={begin}
          className="hidden h-5 shrink-0 cursor-grab touch-none place-items-center max-sheet:grid"
        >
          <i className="h-1 w-9.5 rounded-full bg-ink-4" />
        </div>
        {header ? (
          <div onPointerDown={begin} className="shrink-0 max-sheet:touch-none">
            {header}
          </div>
        ) : null}
        <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain fade-edges focus-visible:-outline-offset-2">
          {children}
        </div>
        {footer ? <div className="shrink-0">{footer}</div> : null}
      </aside>
    </>
  );
}
