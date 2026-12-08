import { Button, Segmented, cn, toast } from "@liberty/ds";
import type { GauntletInput, GauntletStage } from "@liberty/domain";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useNow } from "../shell/time";
import { Gauntlet } from "./gauntlet";

type Stage = GauntletStage["stage"];

const ORDER: readonly Stage[] = ["cooldown", "confession", "roast", "shame_hold"];
const LABEL: Readonly<Record<Stage, string>> = { cooldown: "Cool down", confession: "Confess", roast: "Roast", shame_hold: "Hold" };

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

/** Folded away until asked for: the unlock gauntlet, safe to try with no lock running. */
export function GauntletPreview() {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Unlock gauntlet preview">
      <Button
        variant="quiet"
        size="sm"
        aria-expanded={open}
        icon={<CaretDownIcon className={cn("transition-[rotate] duration-hover ease-out", open && "rotate-180")} />}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? "Hide the way out" : "Rehearse the way out"}
      </Button>
      {open ? <Rehearsal /> : null}
    </section>
  );
}
