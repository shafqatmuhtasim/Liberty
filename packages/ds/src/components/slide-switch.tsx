import { useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { cn } from "../lib/cn";
import { project, rubberband } from "../lib/motion";
import { trackPointer } from "../lib/track-pointer";

export interface SlideSwitchProps
  extends Omit<ComponentProps<"button">, "role" | "onClick" | "aria-checked" | "aria-label" | "children" | "onChange" | "defaultChecked" | "onKeyDown" | "type"> {
  /** What the switch does, for example "Lockdown". Spoken with its state by screen readers. */
  label: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** The words mounted beside the slot on the plate, such as a bold "Locked in" over a quiet line. */
  children?: ReactNode;
}

/** How far past either end a drag can pull before it stops resisting: a share of the travel. */
const STRETCH = 0.5;

/**
 * Lockdown's breaker: a knurled metal knob in a black slot, mounted on a machined plate, with a lamp that glows
 * ember when it is thrown. It is a real switch (role="switch", Space, Enter and the arrow keys all work) and it
 * has weight: drag the knob and it follows your hand one to one, resisting past either end, and on release it
 * goes where your speed carries it, to whichever end is nearer. A click throws it; the knob travels on a
 * 260ms ease-out `translate` transition, so throwing it back mid-way retargets from where it is. Only the
 * knob's translate and the lamp's opacity move. Under reduced motion it changes at once.
 */
export function SlideSwitch({ label, checked, defaultChecked = false, onCheckedChange, children, className, disabled, ...props }: SlideSwitchProps) {
  const [inner, setInner] = useState(defaultChecked);
  const on = checked ?? inner;
  const slot = useRef<HTMLSpanElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const dragged = useRef(false);

  const set = (next: boolean) => {
    if (next === on) return;
    setInner(next);
    onCheckedChange?.(next);
  };

  const begin = (event: PointerEvent<HTMLSpanElement>) => {
    const track = slot.current;
    const handle = knob.current;
    if (disabled || event.button !== 0 || !track || !handle) return;
    const rtl = getComputedStyle(track).direction === "rtl" ? -1 : 1;
    const inset = Number.parseFloat(getComputedStyle(handle).insetInlineStart) || 0;
    const travel = track.clientWidth - handle.offsetWidth - inset * 2;
    const start = on ? travel : 0;
    let place = start;
    trackPointer(event, {
      threshold: 4,
      onStart: () => {
        handle.style.transition = "none";
      },
      onMove: (dx) => {
        const raw = start + rtl * dx;
        const over = raw < 0 ? raw : raw > travel ? raw - travel : 0;
        place = raw - over + rubberband(over, travel, STRETCH);
        handle.style.translate = `${rtl * place}px`;
      },
      onEnd: ({ moved, vx }) => {
        handle.style.transition = "";
        if (!moved) return;
        // Released: let the CSS take it from where the hand left it, to the end the speed carries it to.
        const rest = place + project(rtl * vx);
        handle.style.translate = "";
        dragged.current = true;
        window.setTimeout(() => {
          dragged.current = false;
        }, 0);
        set(rest > travel / 2);
      },
    });
  };

  const key = (event: KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    if (event.key === "ArrowRight") set(!rtl);
    else if (event.key === "ArrowLeft") set(rtl);
    else if (event.key === "Home") set(false);
    else if (event.key === "End") set(true);
    else return;
    event.preventDefault();
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-state={on ? "checked" : "unchecked"}
      disabled={disabled}
      onKeyDown={key}
      onClick={() => {
        if (dragged.current) return;
        set(!on);
      }}
      className={cn("group/switch inline-flex items-center gap-3.5 rounded-lg p-1.5 pe-4 text-start material-plate select-none disabled:opacity-50", className)}
      {...props}
    >
      <span
        ref={slot}
        onPointerDown={begin}
        className="relative h-(--size-slot-height) w-(--size-slot-width) shrink-0 touch-none rounded-sm material-slot"
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute start-(--switch-led-inset) top-1/2 size-(--switch-led-size) -translate-y-1/2 rounded-full bg-led-off shadow-led-off",
            "transition-[translate] duration-switch ease-detent",
            "translate-x-(--switch-led-travel) rtl:-translate-x-(--switch-led-travel)",
            "group-data-[state=checked]/switch:translate-x-0 rtl:group-data-[state=checked]/switch:translate-x-0",
          )}
        >
          <span
            className={cn(
              "absolute inset-0 rounded-full opacity-0 shadow-led-on transition-opacity duration-hover ease-out",
              "bg-[radial-gradient(circle_at_40%_35%,var(--color-led-core)_0_18%,var(--color-led-on)_55%,var(--color-led-shade))]",
              "group-data-[state=checked]/switch:opacity-100",
            )}
          />
        </span>
        <span
          ref={knob}
          aria-hidden="true"
          className={cn(
            "absolute inset-y-(--switch-inset) start-(--switch-inset) w-(--size-knob-width) rounded-xs knurl",
            "transition-[translate] duration-switch ease-detent",
            "group-data-[state=checked]/switch:translate-x-(--switch-travel) rtl:group-data-[state=checked]/switch:-translate-x-(--switch-travel)",
          )}
        />
      </span>
      {children ? <span className="flex min-w-0 flex-col">{children}</span> : null}
    </button>
  );
}
