import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { EXIT_MS, TOAST_DURATION } from "../lib/timing";
import { useLayers } from "../lib/use-layers";

export interface ToastAction {
  label: string;
  /** Runs when the action is pressed. The toast closes straight after. */
  onAction: () => void;
}

export interface ToastOptions {
  /** A short action beside the message, such as Undo. */
  action?: ToastAction;
  /** How long it stays when nothing holds it, in milliseconds. Default 4200. */
  duration?: number;
}

interface ToastItem {
  id: number;
  message: string;
  action: ToastAction | undefined;
  duration: number;
}

let current: ToastItem | null = null;
let counter = 0;
const listeners = new Set<() => void>();

function publish(next: ToastItem | null) {
  current = next;
  for (const listener of listeners) listener();
}

/** Shows a toast. A toast that is already showing is replaced. Returns its id. */
export function toast(message: string, options: ToastOptions = {}): number {
  counter += 1;
  publish({ id: counter, message, action: options.action, duration: options.duration ?? TOAST_DURATION });
  return counter;
}

/** Closes the toast with this id, or whichever is showing when no id is given. */
export function dismissToast(id?: number): void {
  if (current && (id === undefined || id === current.id)) publish(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getCurrent(): ToastItem | null {
  return current;
}

function getNone(): null {
  return null;
}

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  return () => {
    document.removeEventListener("visibilitychange", onChange);
  };
}

function getHidden(): boolean {
  return document.hidden;
}

function getVisible(): boolean {
  return false;
}

export interface ToastProps extends Omit<ComponentProps<"div">, "children"> {
  children: string;
  /** A short action beside the message, such as Undo. */
  action?: ToastAction;
}

/**
 * The toast itself: a deep cobalt pill with a message and, if there is one, an action. Show one with
 * `toast()` and mount a Toaster once; use this component alone only to display it in a specimen.
 */
export function Toast({ children, action, className, ...props }: ToastProps) {
  return (
    <div
      className={cn(
        "flex min-h-10 max-w-(--container-toast) items-center gap-3.5 rounded-full bg-toast py-1.5 ps-5 pe-2 text-label text-ink-inverse shadow-floating",
        className,
      )}
      {...props}
    >
      <span className="min-w-0 py-1 pe-1 text-pretty">{children}</span>
      {action ? (
        <button
          type="button"
          onClick={action.onAction}
          className={cn(
            "h-7 shrink-0 rounded-full bg-toast-wash px-3 text-label font-medium text-ink-inverse",
            "transition-[scale,background-color] duration-press ease-out press:scale-96",
            "hover-fine:bg-toast-wash-hover",
          )}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

/** The action of a toast, closing the toast once it has run. */
function closing(item: ToastItem): ToastAction | undefined {
  const { action } = item;
  if (!action) return undefined;
  return {
    label: action.label,
    onAction: () => {
      action.onAction();
      dismissToast(item.id);
    },
  };
}

/**
 * Mount one Toaster for the app. It shows the toast from `toast()` at the top centre, in a live
 * region so it is read out. It closes after 4.2 seconds, unless the pointer or focus is on it
 * or the tab is hidden: the clock stops then and carries on with what was left. A new toast
 * takes the place of the one showing; the old one leaves while the new one arrives, and either
 * can be interrupted by the next.
 */
export function Toaster() {
  const item = useSyncExternalStore(subscribe, getCurrent, getNone);
  const hidden = useSyncExternalStore(subscribeVisibility, getHidden, getVisible);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { layers, release } = useLayers(item, (each) => String(each.id));
  const paused = hovered || focused || hidden;

  const id = item?.id ?? 0;
  const duration = item?.duration ?? 0;
  // A toast that is gone takes its pointer and focus with it without saying so: start clean.
  const [seen, setSeen] = useState(id);
  if (seen !== id) {
    setSeen(id);
    setHovered(false);
    setFocused(false);
  }

  const left = useRef(0);
  const lastId = useRef(0);
  useEffect(() => {
    if (id === 0) return;
    if (lastId.current !== id) {
      lastId.current = id;
      left.current = duration;
    }
    if (paused) return;
    const started = performance.now();
    const timer = window.setTimeout(() => {
      dismissToast(id);
    }, left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (performance.now() - started));
    };
  }, [id, duration, paused]);

  // Normally a leaving toast is removed when its fade ends; this is for when that never reports.
  const leaving = layers.some((layer) => !layer.open);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => {
      release(() => false);
    }, EXIT_MS * 2);
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving, release]);

  return (
    <div
      role="status"
      aria-atomic="false"
      data-toaster=""
      onPointerEnter={() => {
        setHovered(true);
      }}
      onPointerLeave={() => {
        setHovered(false);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
      }}
      className="pointer-events-none fixed inset-x-0 top-(--toast-top) z-(--z-toast) grid justify-items-center px-4"
    >
      {layers.map(({ item: layer, open }) => {
        const action = closing(layer);
        return (
          <div
            key={layer.id}
            data-state={open ? "open" : "closed"}
            aria-hidden={open ? undefined : true}
            inert={!open}
            onTransitionEnd={(event) => {
              if (!open && event.propertyName === "opacity") release((other) => other.id !== layer.id);
            }}
            className="toast-motion col-start-1 row-start-1 data-[state=open]:pointer-events-auto"
          >
            <Toast {...(action ? { action } : {})}>{layer.message}</Toast>
          </div>
        );
      })}
    </div>
  );
}
