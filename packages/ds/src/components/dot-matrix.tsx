import { useEffect, useRef } from "react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { useReducedMotion } from "../lib/use-reduced-motion";

export interface DotMatrixProps extends Omit<ComponentProps<"div">, "children" | "role" | "aria-label"> {
  /** Names the display for screen readers, for example "Claude Code activity, last two minutes". */
  label: string;
  /**
   * One number per column, oldest first and newest last, each from 0 to `rows`: how much happened in that second.
   * Leave it out and the display shows a quiet demo of activity, for a specimen.
   */
  values?: readonly number[];
  /** Dots in a column. */
  rows?: number;
  /** The distance between the centres of two dots, in CSS pixels. */
  pitch?: number;
  /** The height of the display, in CSS pixels. */
  height?: number;
  /** Stops the demo. A display that is given `values` only ever shows them, and never moves by itself. */
  paused?: boolean;
}

const DEMO_STEP_MS = 600;

/** A small deterministic generator, so a specimen draws the same first picture every time. */
function makeDemo(): () => number {
  let seed = 11;
  let t = 0;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return () => {
    t += 1;
    const burst = Math.sin(t * 0.21) * 0.5 + 0.5;
    return burst * 0.7 + random() * 0.45;
  };
}

/**
 * A fine dot-matrix display of live activity, drawn on a canvas into a recessed well: lit dots are terracotta
 * (ember in Lockdown) and brighten toward the newest column, unlit dots are a quiet grey. It is the Claude Code
 * waiting-room's heartbeat. Shown without `values` it plays a gentle demo, one column every 600ms; that demo
 * stops under reduced motion, and while the tab is hidden, and shows a still picture instead.
 */
export function DotMatrix({ label, values, rows = 7, pitch = 4.4, height = 30, paused = false, className, ...props }: DotMatrixProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const columns = useRef<number[]>([]);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const demo = makeDemo();
    let cols = 0;
    let width = 0;
    let height = 0;
    // Colours are read once per size, not once per frame: reading a computed style mid-animation forces a style
    // recalculation of the page, and the dots only change colour when the room does.
    let lit = "";
    let unlit = "";

    const draw = () => {
      const rowGap = height / rows;
      ctx.clearRect(0, 0, width, height);
      const data = values ? values.slice(-cols) : columns.current;
      const offset = cols - data.length;
      for (let c = 0; c < cols; c++) {
        const level = c >= offset ? Math.round(Math.min(rows, Math.max(0, data[c - offset] ?? 0))) : 0;
        const age = c / cols;
        for (let r = 0; r < rows; r++) {
          const on = rows - r <= level;
          ctx.globalAlpha = on ? (age > 0.7 ? 1 : 0.5 + 0.5 * age) : 1;
          ctx.fillStyle = on ? lit : unlit;
          ctx.beginPath();
          ctx.arc(c * pitch + pitch / 2, r * rowGap + rowGap / 2, 1.25, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const size = (nextWidth: number, nextHeight: number) => {
      if (nextWidth === 0 || nextHeight === 0) return;
      const ratio = Math.max(2, window.devicePixelRatio || 1);
      if (nextWidth !== width || nextHeight !== height) {
        width = nextWidth;
        height = nextHeight;
        el.width = Math.round(width * ratio);
        el.height = Math.round(height * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      const styles = getComputedStyle(el);
      lit = styles.getPropertyValue("--color-matrix-on").trim();
      unlit = styles.getPropertyValue("--color-matrix-off").trim();
      cols = Math.floor(width / pitch);
      if (!values) {
        while (columns.current.length < cols) columns.current.unshift(Math.round(demo() * rows));
        columns.current = columns.current.slice(-cols);
      }
      draw();
    };

    size(el.clientWidth, el.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) size(Math.round(box.width), Math.round(box.height));
    });
    observer.observe(el);

    let timer = 0;
    if (!values && !paused && !reduced) {
      timer = window.setInterval(() => {
        if (document.hidden) return;
        columns.current.push(Math.max(1, Math.min(rows, Math.round(demo() * rows))));
        columns.current.shift();
        draw();
      }, DEMO_STEP_MS);
    }
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [values, rows, pitch, paused, reduced]);

  return (
    <div role="img" aria-label={label} className={cn("relative rounded-sm material-well px-2 py-1.75", className)} {...props}>
      <canvas ref={canvas} aria-hidden="true" style={{ height }} className="block w-full" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(180deg,var(--color-well-sheen),transparent_40%)]"
      />
    </div>
  );
}
