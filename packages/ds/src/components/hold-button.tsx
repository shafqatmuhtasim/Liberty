import { useEffect, useEffectEvent, useState } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent } from "react";
import { cn } from "../lib/cn";
import { HOLD_MS } from "../lib/timing";

export interface HoldButtonProps
  extends Omit<ComponentProps<"button">, "onClick" | "onPointerDown" | "onKeyDown" | "onKeyUp" | "onBlur" | "type" | "children"> {
  /** What the button says. It is also what a screen reader hears. */
  children: string;
  /** Called once the button has been held for five seconds. */
  onConfirm: () => void;
}

/**
 * A button you must hold for five seconds, for something you should not do by accident. While it
 * is held a danger fill sweeps across at a steady pace, like a clock; let go (or look away, or
 * move on) and it drains back and nothing happens. Pointer, Enter and Space all work, so it can
 * be held without a mouse. It is made for Lockdown's dark ground. The fill is the motion itself,
 * so it keeps running under reduced motion.
 */
export function HoldButton({ children, onConfirm, className, disabled, ...props }: HoldButtonProps) {
  const [holding, setHolding] = useState(false);
  const confirm = useEffectEvent(onConfirm);

  // While held: a clock for the five seconds, and a release anywhere (the pointer may have left
  // the button) that stops it. Leaving the effect, for any reason, clears both.
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => {
      setHolding(false);
      confirm();
    }, HOLD_MS);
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
  }, [holding]);

  const isKey = (event: KeyboardEvent) => event.key === "Enter" || event.key === " ";
  return (
    <button
      type="button"
      disabled={disabled}
      data-holding={holding ? "" : undefined}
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
        "relative grid h-11.5 min-w-65 touch-none place-items-center overflow-hidden rounded-full bg-lock-wash text-body font-medium text-lock-ink-3 select-none",
        "transition-[scale] duration-press ease-out data-holding:scale-(--hold-press-scale)",
        "disabled:opacity-42",
        className,
      )}
      {...props}
    >
      <span>{children}</span>
      <span
        aria-hidden="true"
        data-motion="essential"
        className="hold-fill absolute inset-0 grid place-items-center bg-danger text-ink-inverse"
      >
        {children}
      </span>
    </button>
  );
}
