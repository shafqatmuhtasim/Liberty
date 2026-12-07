import { useEffect, useEffectEvent, useState } from "react";
import type { ComponentProps, CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { cn } from "../lib/cn";
import { HOLD_MS } from "../lib/timing";

export interface HoldButtonProps
  extends Omit<ComponentProps<"button">, "onClick" | "onPointerDown" | "onKeyDown" | "onKeyUp" | "onBlur" | "type" | "children"> {
  /** What the button says. It is also what a screen reader hears. */
  children: string;
  /** Called once the button has been held for the whole time. */
  onConfirm: () => void;
  /** How long to hold, in milliseconds. Default ten seconds. */
  holdMs?: number;
  /** md is 46px and wide. sm is 36px, for beside a line of words. */
  size?: HoldButtonSize;
}

export type HoldButtonSize = "md" | "sm";

const SIZE: Readonly<Record<HoldButtonSize, string>> = {
  md: "h-11.5 min-w-65 text-body",
  sm: "h-9 min-w-47.5 text-label",
};

/**
 * A button you must hold for ten seconds, for something you should not do by accident (leaving Lockdown early).
 * While it is held a fill sweeps across at a steady pace, like a clock, and the whole button sits a touch lower;
 * let go early (or look away, or move on) and the fill snaps back in 160ms and nothing happens. Pointer, Enter
 * and Space all work, so it can be held without a mouse. It reads on Lockdown's dark ground or on daylight.
 * The fill is the motion itself, so it keeps running under reduced motion.
 */
export function HoldButton({ children, onConfirm, holdMs = HOLD_MS, size = "md", className, style, disabled, ...props }: HoldButtonProps) {
  const [holding, setHolding] = useState(false);
  const confirm = useEffectEvent(onConfirm);

  // While held: a clock for the hold, and a release anywhere (the pointer may have left
  // the button) that stops it. Leaving the effect, for any reason, clears both.
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => {
      setHolding(false);
      confirm();
    }, holdMs);
    const release = () => {
      setHolding(false);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [holding, holdMs]);

  const isKey = (event: KeyboardEvent) => event.key === "Enter" || event.key === " ";
  return (
    <button
      type="button"
      disabled={disabled}
      data-holding={holding ? "" : undefined}
      style={{ "--hold-ms": `${holdMs}ms`, ...style } as CSSProperties}
      onPointerDown={(event: PointerEvent) => {
        if (event.button === 0) setHolding(true);
      }}
      onKeyDown={(event) => {
        if (!isKey(event)) return;
        event.preventDefault();
        if (!event.repeat) setHolding(true);
      }}
      onKeyUp={(event) => {
        if (isKey(event)) setHolding(false);
      }}
      onBlur={() => {
        setHolding(false);
      }}
      className={cn(
        "relative grid touch-none place-items-center overflow-hidden rounded-full bg-sunken font-medium text-ink-2 shadow-hairline select-none",
        SIZE[size],
        "transition-[scale] duration-press ease-detent data-holding:scale-(--hold-press-scale)",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span>{children}</span>
      <span
        aria-hidden="true"
        data-motion="essential"
        className="hold-fill absolute inset-0 grid place-items-center bg-danger text-white"
      >
        {children}
      </span>
    </button>
  );
}
