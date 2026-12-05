import { Button, Counter, Field, HoldButton, toast } from "@liberty/ds";
import { LockSimpleIcon } from "@phosphor-icons/react";
import type { CSSProperties, ReactNode } from "react";
import { clock, useNow } from "./clock";
import { BLOCKED, SENTENCE } from "./data";
import { useToday } from "./today-context";
import type { Lock } from "./types";

function Kicker({ children }: { children: ReactNode }) {
  return <p className="flex items-center gap-2 text-body-sm text-lock-ink-3">{children}</p>;
}

/** What Liber says here, in Inter like everywhere else. */
function Voice({ children }: { children: ReactNode }) {
  return (
    <p data-liber-line="" className="max-w-prose text-lead text-lock-ink">
      {children}
    </p>
  );
}

function Actions({ children, column = false }: { children: ReactNode; column?: boolean }) {
  return <div className={column ? "mt-3.5 flex w-full flex-col items-center gap-3.5" : "mt-3.5 flex w-full flex-wrap items-center justify-center gap-3.5"}>{children}</div>;
}

function Stay() {
  const { dispatch } = useToday();
  return (
    <Button
      variant="light"
      size="xl"
      onClick={() => {
        dispatch({ type: "lock-stage", stage: "locked" });
      }}
    >
      Stay locked in
    </Button>
  );
}

/** How much of the sentence you have typed correctly so far, from the start. */
function matched(typed: string): number {
  let n = 0;
  while (n < typed.length && typed[n] === SENTENCE[n]) n++;
  return n / SENTENCE.length;
}

function Locked({ lock }: { lock: Lock }) {
  const { dispatch } = useToday();
  const now = useNow();
  return (
    <>
      <Kicker>
        <LockSimpleIcon size={16} weight="fill" aria-hidden="true" />
        Locked in
      </Kicker>
      <Counter size="xl" label="Time left locked in" value={clock((lock.until - now) / 1000)} />
      <Voice>Everything noisy is dark. Open the listener and read the save method. That’s the whole job.</Voice>
      <ul aria-label="Goes dark" className="flex flex-wrap justify-center gap-2">
        {BLOCKED.map((site) => (
          <li key={site} className="rounded-full bg-lock-wash px-3.5 py-1.5 text-label text-lock-ink-2">
            {site}
          </li>
        ))}
      </ul>
      <Actions>
        <Button
          variant="light"
          size="xl"
          onClick={() => {
            dispatch({ type: "lock-show", show: false });
          }}
        >
          Back to work
        </Button>
        <QuitButton />
      </Actions>
    </>
  );
}

function QuitButton() {
  const { api } = useToday();
  return (
    <Button variant="quiet" onClick={api.quit}>
      I want to quit early
    </Button>
  );
}

function Cooldown({ lock }: { lock: Lock }) {
  const { dispatch } = useToday();
  const now = useNow();
  return (
    <>
      <Kicker>Step 1 of 4, cool off</Kicker>
      <Counter size="xl" label="Cool-off time left" value={clock((lock.cooldownUntil - now) / 1000)} />
      <Voice>Most urges die in five minutes. This preview only makes you wait five seconds.</Voice>
      <Actions>
        <Stay />
        <Button
          variant="quiet"
          disabled={!lock.ready}
          onClick={() => {
            dispatch({ type: "lock-stage", stage: "confess" });
          }}
        >
          Keep going
        </Button>
      </Actions>
    </>
  );
}

/** Type the sentence, every letter. Pasting is refused, out loud. */
function Confess({ lock }: { lock: Lock }) {
  const { dispatch } = useToday();
  const ok = lock.confess === SENTENCE;
  const next = () => {
    dispatch({ type: "lock-stage", stage: "roast" });
  };
  return (
    <>
      <Kicker>Step 2 of 4, say it</Kicker>
      <p data-liber-line="" className="text-heading font-bold">
        {SENTENCE}
      </p>
      <form
        className="w-full"
        onSubmit={(event) => {
          event.preventDefault();
          if (ok) next();
        }}
      >
        <Field
          variant="lock"
          label="Type the sentence"
          placeholder="Type it exactly. No pasting."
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
      <Meter value={matched(lock.confess)} />
      <Actions>
        <Stay />
        <Button variant="quiet" disabled={!ok} onClick={next}>
          Keep going
        </Button>
      </Actions>
    </>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <div aria-hidden="true" className="h-0.75 w-full overflow-hidden rounded-full bg-lock-wash">
      <i
        style={{ "--matched": value } as CSSProperties}
        className="block h-full origin-left scale-x-(--matched) bg-lock-ink transition-[scale] duration-meter ease-out"
      />
    </div>
  );
}

function Roast() {
  const { dispatch } = useToday();
  return (
    <>
      <Kicker>Step 3 of 4, hear it</Kicker>
      <p data-liber-line="" className="text-subtitle font-medium leading-snug">
        This morning you said the sign bug scares you. So you’d like to go read strangers being confident instead. Bold. The bug will wait, and X will be exactly as useless at three.
      </p>
      <Actions>
        <Stay />
        <Button
          variant="quiet"
          onClick={() => {
            dispatch({ type: "lock-stage", stage: "hold" });
          }}
        >
          I heard you. Continue
        </Button>
      </Actions>
    </>
  );
}

function Hold() {
  const { api } = useToday();
  return (
    <>
      <Kicker>Step 4 of 4, mean it</Kicker>
      <p data-liber-line="" className="text-heading font-bold">
        Hold for five seconds. Let go and it resets.
      </p>
      <Actions column>
        <Stay />
        <HoldButton onConfirm={api.unlock}>Hold to unlock</HoldButton>
      </Actions>
    </>
  );
}

/** The step of the gauntlet you are on. */
export function LockStageView({ lock }: { lock: Lock }) {
  if (lock.stage === "cooldown") return <Cooldown lock={lock} />;
  if (lock.stage === "confess") return <Confess lock={lock} />;
  if (lock.stage === "roast") return <Roast />;
  if (lock.stage === "hold") return <Hold />;
  return <Locked lock={lock} />;
}
