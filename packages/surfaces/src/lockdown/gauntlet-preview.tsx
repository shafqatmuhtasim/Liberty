import { Button, Segmented, toast } from "@liberty/ds";
import type { GauntletInput, GauntletStage } from "@liberty/domain";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useNow } from "../shell/time";
import { Gauntlet } from "./gauntlet";
import { Panel, PanelHead } from "./instrument";

type Stage = GauntletStage["stage"];

const ORDER: readonly Stage[] = ["cooldown", "confession", "roast", "shame_hold"];
const LABEL: Readonly<Record<Stage, string>> = { cooldown: "Cool down", confession: "Confess", roast: "Roast", shame_hold: "Hold" };
const STEP_LINE: Readonly<Record<Stage, string>> = {
  cooldown: "A wait first. Most urges fade inside five minutes.",
  confession: "Type why you are leaving, word for word. Paste is off.",
  roast: "Liber says what you told it this morning, plainly.",
  shame_hold: "Hold for ten seconds. Let go and it starts again.",
};

/** The preview runs short clocks, so each step can be felt without waiting out the real ones. */
const COOLDOWN_S = 10;
const ROAST_S = 6;
const PHRASE = "I am trading the work I care about for a feed";
const ROAST = [
  "This morning you said the sign bug scares you.",
  "So now you’d like to read strangers being confident instead. Bold.",
  "The bug will wait. The feed will be exactly as useless at noon.",
] as const;

interface Played {
  readonly stage: Stage;
  readonly since: number;
  readonly accepted: number;
}

function stageOf(played: Played, now: number): GauntletStage {
  const elapsed = Math.floor((now - played.since) / 1000);
  switch (played.stage) {
    case "cooldown":
      return { stage: "cooldown", secondsLeft: Math.max(0, COOLDOWN_S - elapsed), why: "You asked to open x.com", minutesLasted: 42 };
    case "confession":
      return { stage: "confession", phrase: PHRASE, accepted: played.accepted };
    case "roast":
      return { stage: "roast", lines: ROAST, secondsLeft: Math.max(0, ROAST_S - elapsed) };
    case "shame_hold":
      return { stage: "shame_hold", heldMs: 0, neededMs: 10_000 };
  }
}

/** The four steps, played here with short clocks so you know what leaving asks before you ever need it. */
function Rehearsal() {
  const now = useNow(250);
  const [played, setPlayed] = useState<Played>({ stage: "cooldown", since: Date.now(), accepted: 0 });
  const stage = stageOf(played, now);
  const go = (next: Stage) => {
    setPlayed({ stage: next, since: Date.now(), accepted: 0 });
  };
  const send = (input: GauntletInput) => {
    switch (input.in) {
      case "never_mind":
        go("cooldown");
        toast("Good. That’s the answer most of the time.");
        return;
      case "next": {
        const next = ORDER[ORDER.indexOf(played.stage) + 1];
        if (next) go(next);
        return;
      }
      case "type": {
        const typed = PHRASE.slice(0, played.accepted) + input.append;
        let accepted = 0;
        while (accepted < typed.length && typed[accepted] === PHRASE[accepted]) accepted++;
        setPlayed({ ...played, accepted });
        return;
      }
      case "poll":
        if (played.stage === "shame_hold") toast("In a real lock, this is where it opens.");
        return;
      case "hold":
        return;
    }
  };
  return (
    <div className="arrive mt-4 flex flex-col gap-3">
      <Segmented
        label="Rehearse a step"
        variant="glass"
        value={played.stage}
        options={ORDER.map((each) => ({ value: each, label: LABEL[each] }))}
        onValueChange={(value) => {
          const found = ORDER.find((each) => each === value);
          if (found) go(found);
        }}
      />
      <Gauntlet stage={stage} send={send} title="Rehearsal" note="Nothing here opens a lock" />
    </div>
  );
}

/** The four steps of the way out, laid out as a card: what each asks, and a rehearsal you can run with nothing locked. */
export function GauntletPreview() {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <section aria-label="Unlock gauntlet rehearsal" className="flex min-w-0 flex-col">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-body font-medium text-ink">Rehearsal</h2>
          <Button
            variant="quiet"
            size="sm"
            aria-expanded
            icon={<CaretDownIcon className="rotate-180" />}
            onClick={() => {
              setOpen(false);
            }}
          >
            Fold it away
          </Button>
        </div>
        <Rehearsal />
      </section>
    );
  }
  return (
    <Panel label="Unlock gauntlet preview">
      <PanelHead title="The way out" line="Four steps stand between you and an early exit. Feel them here; nothing opens." />
      <ol aria-label="The four steps" className="mt-3 flex flex-col">
        {ORDER.map((stage, index) => (
          <li key={stage} className="flex items-start gap-3.5 border-t border-line px-5 py-3">
            <span aria-hidden="true" className="mt-0.5 grid size-5.5 shrink-0 place-items-center rounded-full bg-wash text-micro font-medium text-ink-2 shadow-hairline tabular-nums">
              {index + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-label font-medium text-ink">{LABEL[stage]}</span>
              <span className="block text-caption text-ink-3">{STEP_LINE[stage]}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-3 border-t border-line bg-wash px-5 py-3.5">
        <p className="min-w-0 flex-1 text-caption text-ink-3">Short clocks, so each step can be felt without waiting out the real ones.</p>
        <Button
          variant="light"
          size="sm"
          aria-expanded={false}
          icon={<CaretDownIcon />}
          onClick={() => {
            setOpen(true);
          }}
        >
          Rehearse
        </Button>
      </div>
    </Panel>
  );
}
