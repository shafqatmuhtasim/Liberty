import { Counter, Pill } from "@liberty/ds";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { sceneryById } from "../scenery/images";
import { clock, useNow } from "./clock";
import { LockStageView } from "./lock-stages";
import { useToday } from "./today-context";

/** Lockdown's takeover: a dark curtain drawn down over the app. It is a state, not a theme. */
export function LockTakeover() {
  const { state, dispatch } = useToday();
  const lock = state.lock;
  const root = useRef<HTMLDivElement>(null);
  const stage = lock?.stage;

  // Each step puts you at its first thing to do: the field, or the way to stay.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("input, button:not(:disabled)")?.focus({ preventScroll: true });
  }, [stage]);

  if (!lock?.show) return null;
  const image = sceneryById(state.scenes.lockdown ?? "");
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Lockdown"
      data-mode="lockdown"
      onKeyDown={(event) => {
        if (event.key === "Escape" && lock.stage !== "locked") dispatch({ type: "lock-stage", stage: "locked" });
      }}
      className="curtain fixed inset-0 z-(--z-takeover) grid place-items-center overflow-auto bg-lock-floor"
    >
      <img src={image.src} alt="" className="absolute inset-0 size-full object-cover" />
      <div aria-hidden="true" className="absolute inset-0 bg-linear-to-b from-lock-veil-from to-lock-veil-to" />
      <div key={lock.stage} className="arrive relative flex w-full max-w-lock flex-col items-center gap-4.5 px-6 pt-21 pb-8 text-center">
        <LockStageView lock={lock} />
      </div>
    </div>
  );
}

/** While you are on Back to work, a dark chip keeps the lock in sight and brings the takeover back. */
export function LockChip() {
  const { state, dispatch } = useToday();
  const now = useNow();
  if (!state.lock || state.lock.show) return null;
  return (
    <div className="arrive fixed start-21 bottom-4.5 z-(--z-popover) max-sheet:start-3 max-sheet:bottom-20">
      <Pill
        as="button"
        variant="lock"
        leading={<LockSimpleIcon size={15} weight="fill" />}
        onClick={() => {
          dispatch({ type: "lock-show", show: true });
        }}
      >
        Locked in
        <Counter label="Time left locked in" value={clock((state.lock.until - now) / 1000)} />
      </Pill>
    </div>
  );
}
