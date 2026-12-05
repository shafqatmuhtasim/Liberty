import { cn, project, rubberband, spring, toast, trackPointer } from "@liberty/ds";
import type { SpringHandle } from "@liberty/ds";
import { LockSimpleIcon, LockSimpleOpenIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useRef } from "react";
import type { PointerEvent } from "react";

/** How far past either end the knob stretches, as a share of what you pulled. It resists. */
const STRETCH = 60;
const STRETCH_LOCKED = 46;

/** The knob's current offset, in pixels: where a new grab continues from, even while a spring is still moving it. */
function offsetOf(knob: HTMLElement): number {
  const value = getComputedStyle(knob).translate;
  return value === "none" ? 0 : Number.parseFloat(value.split(" ")[1] ?? "0");
}

/**
 * A breaker: a knob you pull down to lock in. Let go past halfway, counting where your release
 * would carry it, and it drops and engages; otherwise it springs back. Once locked it will not lift:
 * pull it and it snaps back. Enter or Space engages (or opens the control room if already locked).
 */
export function Breaker({ locked, onEngage, onShow }: { locked: boolean; onEngage: () => void; onShow: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const flight = useRef<SpringHandle | null>(null);

  // The knob rests where the class puts it: once the room says locked, hand the position back.
  useLayoutEffect(() => {
    if (knob.current) knob.current.style.translate = "";
  }, [locked]);

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    const body = track.current;
    const grip = knob.current;
    if (event.button !== 0 || !body || !grip) return;
    event.preventDefault();
    flight.current?.stop();
    const travel = body.clientHeight - grip.offsetHeight - 2 * grip.offsetTop;
    const from = offsetOf(grip);
    let y = from;
    const place = (value: number) => {
      y = value;
      grip.style.translate = `0 ${value}px`;
    };
    trackPointer(event, {
      threshold: 4,
      onMove: (_dx, dy) => {
        if (locked) place(travel + rubberband(dy, STRETCH_LOCKED));
        else {
          const value = from + dy;
          place(value < 0 ? rubberband(value, STRETCH) : value > travel ? travel + rubberband(value - travel, STRETCH) : value);
        }
      },
      onEnd: ({ moved, dy, vy }) => {
        if (locked) {
          if (!moved) {
            onShow();
            return;
          }
          toast("It doesn’t lift. That’s the point.");
          flight.current = spring({ from: y, to: travel, response: 0.3, damping: 0.8, onUpdate: place, onDone: () => {
              grip.style.translate = "";
            },
          });
          return;
        }
        const engage = !moved || from + dy + project(vy) > travel / 2;
        flight.current = spring({
          from: y,
          to: engage ? travel : 0,
          velocity: moved ? vy : 0,
          response: 0.32,
          damping: moved ? 0.8 : 1,
          onUpdate: place,
          onDone: () => {
            if (engage) onEngage();
            else grip.style.translate = "";
          },
        });
      },
    });
  };

  return (
    <div
      ref={track}
      role="switch"
      tabIndex={0}
      aria-checked={locked}
      aria-label="Lockdown breaker. Drag down or press to lock."
      onPointerDown={begin}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (locked) onShow();
        else onEngage();
      }}
      className="relative h-(--size-breaker-height) w-(--size-breaker-width) shrink-0 cursor-grab touch-none rounded-2xl bg-linear-to-b from-breaker-from to-breaker-to shadow-breaker select-none"
    >
      <span className="absolute inset-x-0 top-13 text-center text-micro font-bold text-ink-2">Open</span>
      <span className="absolute inset-x-0 bottom-13 text-center text-micro font-bold text-ink-2">Locked</span>
      <div
        ref={knob}
        className={cn(
          "absolute start-2 top-2 flex h-(--size-knob-height) w-(--size-knob-width) flex-col items-center justify-center gap-1.25 rounded-xl bg-linear-to-b from-knob-from to-knob-to text-ink-inverse shadow-knob",
          locked && "translate-y-(--size-knob-travel)",
        )}
      >
        <span aria-hidden="true" className="mb-2 grid">
          {locked ? <LockSimpleIcon size={28} weight="fill" /> : <LockSimpleOpenIcon size={28} />}
        </span>
        {[0, 1, 2].map((k) => (
          <i key={k} aria-hidden="true" className="h-0.75 w-11 rounded-full bg-grip shadow-grip" />
        ))}
      </div>
    </div>
  );
}
