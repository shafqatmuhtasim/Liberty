import { Button, Counter, Field, HoldButton, Meter, cn, toast } from "@liberty/ds";
import type { GauntletInput, GauntletStage } from "@liberty/domain";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { clock } from "../shell/time";
import type { GauntletViews } from "../shell/views";

type Stage = GauntletStage["stage"];
type ViewProps<S extends Stage> = { readonly view: Extract<GauntletStage, { stage: S }>; send(input: GauntletInput): void };

const STATIONS: readonly { readonly stage: Stage; readonly label: string }[] = [
  { stage: "cooldown", label: "Cool down" },
  { stage: "confession", label: "Confess" },
  { stage: "roast", label: "Liber’s turn" },
  { stage: "shame_hold", label: "Hold" },
];

/** The way back, always the biggest thing here. */
function Stay({ send }: { send: (input: GauntletInput) => void }) {
  return (
    <Button
      variant="light"
      size="lg"
      icon={<LockSimpleIcon weight="fill" />}
      onClick={() => {
        send({ in: "never_mind" });
      }}
    >
      Never mind, stay locked in
    </Button>
  );
}

function Actions({ send, note, onward }: { send: (input: GauntletInput) => void; note: string; onward: ReactNode }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Stay send={send} />
      <span className="flex-1" />
      <span className="text-caption text-ink-3 max-sheet:hidden">{note}</span>
      {onward}
    </div>
  );
}

function Cooldown({ view, send }: ViewProps<"cooldown">) {
  const waiting = view.secondsLeft > 0;
  return (
    <>
      <p className="mt-4 text-label text-ink-2">
        {view.why}. You lasted <span className="tabular-nums">{view.minutesLasted}</span> minutes. Most urges fade in five.
      </p>
      <Counter label="Cool-off time left" value={clock(view.secondsLeft)} size="lg" className="mt-2" />
      <Actions
        send={send}
        note={waiting ? "Wait it out to keep going" : "You waited. Still want out?"}
        onward={
          <Button
            variant="secondary"
            size="sm"
            disabled={waiting}
            onClick={() => {
              send({ in: "next" });
            }}
          >
            Keep going
          </Button>
        }
      />
    </>
  );
}

function Confession({ view, send }: ViewProps<"confession">) {
  const [typed, setTyped] = useState("");
  const done = view.accepted >= view.phrase.length;
  return (
    <>
      <p className="mt-4 text-label text-ink-2">Type it word for word. Paste is off.</p>
      <p className="mt-2 text-body text-ink-3">{view.phrase}</p>
      <Field
        variant="lock"
        label="Type the sentence"
        placeholder="Start typing"
        autoComplete="off"
        spellCheck={false}
        value={typed}
        className="mt-2 w-full"
        onChange={(event) => {
          const next = event.target.value;
          if (next.startsWith(typed) && next.length > typed.length) send({ in: "type", append: next.slice(typed.length) });
          setTyped(next);
        }}
        onPaste={(event) => {
          event.preventDefault();
          toast("No pasting. Type every letter of it.");
        }}
      />
      <Meter label="Sentence typed" value={(view.accepted / Math.max(1, view.phrase.length)) * 100} segments={32} size="sm" className="mt-3" />
      <Actions
        send={send}
        note="Finish the sentence to keep going"
        onward={
          <Button
            variant="secondary"
            size="sm"
            disabled={!done}
            onClick={() => {
              send({ in: "next" });
            }}
          >
            Keep going
          </Button>
        }
      />
    </>
  );
}

function Roast({ view, send }: ViewProps<"roast">) {
  return (
    <>
      <div className="mt-4 flex max-w-prose flex-col gap-2 text-body text-ink">
        {view.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <Actions
        send={send}
        note={view.secondsLeft > 0 ? `Read it. ${clock(view.secondsLeft)}` : "One more step"}
        onward={
          <Button
            variant="secondary"
            size="sm"
            disabled={view.secondsLeft > 0}
            onClick={() => {
              send({ in: "next" });
            }}
          >
            I heard you. Continue
          </Button>
        }
      />
    </>
  );
}

function ShameHold({ view, send }: ViewProps<"shame_hold">) {
  const hold = (down: boolean) => {
    send({ in: "hold", down });
  };
  const isKey = (key: string) => key === "Enter" || key === " ";
  return (
    <>
      <p className="mt-4 text-label text-ink-2">
        Hold for <span className="tabular-nums">{Math.round(view.neededMs / 1000)}</span> seconds. Let go and it starts again.
      </p>
      <Actions
        send={send}
        note="No second chances"
        onward={
          <span
            className="inline-flex"
            onPointerDown={(event) => {
              if (event.button === 0) hold(true);
            }}
            onPointerUp={() => {
              hold(false);
            }}
            onPointerCancel={() => {
              hold(false);
            }}
            onKeyDown={(event) => {
              if (isKey(event.key) && !event.repeat) hold(true);
            }}
            onKeyUp={(event) => {
              if (isKey(event.key)) hold(false);
            }}
          >
            <HoldButton
              size="sm"
              holdMs={view.neededMs}
              onConfirm={() => {
                send({ in: "poll" });
              }}
            >
              Hold to unlock
            </HoldButton>
          </span>
        }
      />
    </>
  );
}

/** One view per stage of the way out, so a new stage does not compile until it can be shown. */
export const GAUNTLET_VIEWS: GauntletViews = {
  cooldown: Cooldown,
  confession: Confession,
  roast: Roast,
  shame_hold: ShameHold,
};

function StageView({ stage, send }: { stage: GauntletStage; send: (input: GauntletInput) => void }) {
  switch (stage.stage) {
    case "cooldown":
      return <GAUNTLET_VIEWS.cooldown view={stage} send={send} />;
    case "confession":
      return <GAUNTLET_VIEWS.confession view={stage} send={send} />;
    case "roast":
      return <GAUNTLET_VIEWS.roast view={stage} send={send} />;
    case "shame_hold":
      return <GAUNTLET_VIEWS.shame_hold view={stage} send={send} />;
  }
}

/** Getting out early: four stations, and the way back is always the big button. */
export function Gauntlet({ stage, send, title, note }: { stage: GauntletStage; send: (input: GauntletInput) => void; title: string; note: string }) {
  const at = STATIONS.findIndex((station) => station.stage === stage.stage);
  return (
    <div
      role="group"
      aria-label="Unlock gauntlet"
      onKeyDown={(event) => {
        if (event.key === "Escape") send({ in: "never_mind" });
      }}
      className="rounded-xl bg-glass-strong px-5 pt-4.5 pb-5 shadow-floating backdrop-blur-veil"
    >
      <div className="flex flex-wrap items-center gap-3 text-label text-ink-2">
        <h2 className="text-label font-medium text-ink">{title}</h2>
        <span className="flex-1" />
        <span>{note}</span>
      </div>
      <ol aria-label="Steps" className="mt-3 grid grid-cols-4 gap-1.5 max-sheet:grid-cols-2 max-sheet:gap-y-3">
        {STATIONS.map((station, index) => (
          <li
            key={station.stage}
            aria-current={index === at ? "step" : undefined}
            className={cn("flex flex-col gap-1.5 text-caption", index === at ? "font-medium text-ink" : index < at ? "text-ink-2" : "text-ink-3")}
          >
            <i aria-hidden="true" className={cn("block h-1 rounded-xs", index === at ? "bg-accent shadow-led-on" : index < at ? "bg-ink-3" : "bg-track")} />
            <span>{station.label}</span>
          </li>
        ))}
      </ol>
      <div key={stage.stage} className="arrive">
        <StageView stage={stage} send={send} />
      </div>
    </div>
  );
}
