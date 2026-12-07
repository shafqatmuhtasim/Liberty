import { Button, Counter, Field, HoldButton, cn, toast } from "@liberty/ds";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { clock, useNow } from "./clock";
import { SENTENCE } from "./data";
import { holdMs } from "./hold";
import { useToday } from "./today-context";
import type { Lock, LockStage } from "./types";

const STATIONS: readonly { stage: LockStage; label: ReactNode }[] = [
  { stage: "cooldown", label: "Cool down" },
  { stage: "confess", label: "Confess" },
  { stage: "roast", label: "Liber’s turn" },
  { stage: "hold", label: <>Hold for <span className="tabular-nums">10</span> seconds</> },
];

const ORDER: readonly LockStage[] = ["cooldown", "confess", "roast", "hold"];

/** How much of the sentence you have typed correctly so far, from the start. */
function matched(typed: string): number {
  let n = 0;
  while (n < typed.length && typed[n] === SENTENCE[n]) n++;
  return n / SENTENCE.length;
}

/** The four stations: the ones behind you are grey, the one you are at is lit as far as you have got. */
function Stations({ lock, progress }: { lock: Lock; progress: number }) {
  const at = ORDER.indexOf(lock.stage);
  return (
    <ol aria-label="Steps" className="mt-3 grid grid-cols-4 gap-1.5 max-sheet:grid-cols-2 max-sheet:gap-y-3">
      {STATIONS.map((station, index) => {
        const done = index < at;
        const now = index === at;
        return (
          <li
            key={station.stage}
            aria-current={now ? "step" : undefined}
            className={cn("flex flex-col gap-1.5 text-caption", now ? "font-medium text-ink" : done ? "text-ink-2" : "text-ink-3")}
          >
            <i
              aria-hidden="true"
              style={now ? ({ "--share": `${String(Math.round(progress * 100))}%` } as React.CSSProperties) : undefined}
              className={cn(
                "block h-1 rounded-xs",
                now ? "bg-[linear-gradient(90deg,var(--color-accent)_0_var(--share),var(--color-track)_var(--share))] shadow-led-on" : done ? "bg-ink-3" : "bg-track",
              )}
            />
            <span>{station.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The way back, always the biggest thing here. */
function Stay() {
  const { dispatch } = useToday();
  return (
    <Button
      variant="light"
      size="lg"
      icon={<LockSimpleIcon weight="fill" />}
      onClick={() => {
        dispatch({ type: "lock-stage", stage: "locked" });
      }}
    >
      Never mind, stay locked in
    </Button>
  );
}

function Body({ lock }: { lock: Lock }) {
  const { api, dispatch } = useToday();
  const now = useNow();
  const ok = lock.confess === SENTENCE;
  const go = (stage: LockStage) => () => {
    dispatch({ type: "lock-stage", stage });
  };
  switch (lock.stage) {
    case "cooldown":
      return (
        <>
          <p className="mt-4 text-label text-ink-2">Most urges die in five minutes. This preview only makes you wait five seconds.</p>
          <Counter label="Cool-off time left" value={clock((lock.cooldownUntil - now) / 1000)} size="lg" className="mt-2" />
          <Actions onward={<Keep disabled={!lock.ready} onClick={go("confess")} />} note="Wait it out to keep going" />
        </>
      );
    case "confess":
      return (
        <>
          <p className="mt-4 text-label text-ink-2">Type it word for word. Paste is off.</p>
          <form
            className="mt-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (ok) go("roast")();
            }}
          >
            <Field
              variant="lock"
              label="Type the sentence"
              placeholder={SENTENCE}
              autoComplete="off"
              spellCheck={false}
              value={lock.confess}
              className="w-full"
              onChange={(event) => {
                dispatch({ type: "lock-confess", text: event.target.value });
              }}
              onPaste={(event) => {
                event.preventDefault();
                toast("No pasting. Type every letter of it.");
              }}
            />
          </form>
          <Actions onward={<Keep disabled={!ok} onClick={go("roast")} />} note="Finish the sentence to keep going" />
        </>
      );
    case "roast":
      return (
        <>
          <p data-liber-line="" className="mt-4 max-w-prose text-body text-ink">
            This morning you said the sign bug scares you. So you’d like to go read strangers being confident instead. Bold. The bug will wait, and X will be exactly as useless at twelve thirty.
          </p>
          <Actions onward={<Keep onClick={go("hold")}>I heard you. Continue</Keep>} note="One more step" />
        </>
      );
    case "hold": {
      const ms = holdMs();
      return (
        <>
          <p className="mt-4 text-label text-ink-2">Hold for ten seconds. Let go and it resets.</p>
          <Actions onward={<HoldButton {...(ms ? { holdMs: ms } : {})} size="sm" onConfirm={api.unlock}>Hold to unlock</HoldButton>} note="No second chances" />
        </>
      );
    }
    default:
      return (
        <>
          <p className="mt-4 text-label text-ink-2">Everything noisy is dark. Getting out early takes four steps and goes in your weekly review.</p>
          <div className="mt-4 flex items-center">
            <Button variant="quiet" onClick={api.quit}>
              I want to quit early
            </Button>
          </div>
        </>
      );
  }
}

function Keep({ children = "Keep going", disabled = false, onClick }: { children?: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

function Actions({ onward, note }: { onward: ReactNode; note: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Stay />
      <span className="flex-1" />
      <span className="text-caption text-ink-3 max-sheet:hidden">{note}</span>
      {onward}
    </div>
  );
}

/** Getting out early: four stations, and the way back is always the big button. */
export function Gauntlet({ lock }: { lock: Lock }) {
  const { dispatch } = useToday();
  const root = useRef<HTMLDivElement>(null);
  const now = useNow();
  const stage = lock.stage;

  // Each step puts you at its first thing to do: the field, or the way to stay.
  useEffect(() => {
    if (stage === "locked") return;
    root.current?.querySelector<HTMLElement>("input, button:not(:disabled)")?.focus({ preventScroll: true });
  }, [stage]);

  const progress =
    stage === "cooldown"
      ? Math.min(1, Math.max(0, 1 - (lock.cooldownUntil - now) / 5000))
      : stage === "confess"
        ? matched(lock.confess)
        : stage === "roast"
          ? 0.5
          : 0;
  return (
    <div
      ref={root}
      role="group"
      aria-label="Unlock gauntlet"
      onKeyDown={(event) => {
        if (event.key === "Escape" && stage !== "locked") dispatch({ type: "lock-stage", stage: "locked" });
      }}
      className="mt-auto rounded-xl bg-glass-strong px-5 pt-4.5 pb-5 shadow-floating backdrop-blur-veil"
    >
      <div className="flex items-center gap-3 text-label text-ink-2">
        <h2 className="text-label font-medium text-ink">{stage === "locked" ? "Need to open something?" : "You asked to open X"}</h2>
        <span className="flex-1" />
        <span className="text-right">Folding early goes in your weekly review</span>
      </div>
      <Stations lock={lock} progress={progress} />
      <div key={stage} className="arrive">
        <Body lock={lock} />
      </div>
    </div>
  );
}
