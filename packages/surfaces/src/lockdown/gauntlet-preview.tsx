import { ChevronDownIcon, Segmented, Tile, cn, toast } from "@liberty/ds";
import type { GauntletInput, GauntletStage } from "@liberty/domain";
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
        toast("Stayed locked.");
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
        if (played.stage === "shame_hold") toast("A real lock would end here.");
        return;
      case "hold":
        return;
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Rehearse a step"
        value={played.stage}
        options={ORDER.map((each) => ({ value: each, label: LABEL[each] }))}
        onValueChange={(value) => {
          const found = ORDER.find((each) => each === value);
          if (found) go(found);
        }}
      />
      <Gauntlet stage={stage} send={send} title="Preview" note="Demo only" />
    </div>
  );
}

/**
 * The early-unlock flow, on demand: one hairline row counts the four steps, and opening it runs a rehearsal with
 * short clocks right here, so the real thing is never a surprise.
 */
export function GauntletPreview() {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Early unlock preview" className="flex min-w-0 flex-col">
      <div className="overflow-hidden rounded-sm bg-raised border border-line">
        <Tile
          variant="row"
          aria-expanded={open}
          onClick={() => {
            setOpen((last) => !last);
          }}
          className="flex items-center gap-3"
        >
          <span className="min-w-0 flex-1 text-body-sm text-ink-2">{open ? "Close preview" : "Preview early unlock flow"}</span>
          {open ? null : <span className="shrink-0 text-caption whitespace-nowrap text-ink-3 tabular-nums">{ORDER.length} steps</span>}
          <span aria-hidden="true" className={cn("inline-grid shrink-0 text-ink-3 transition-transform duration-hover ease-out", open && "rotate-180")}>
            <ChevronDownIcon size={16} />
          </span>
        </Tile>
      </div>
      {open ? (
        <div className="arrive pt-5">
          <Rehearsal />
        </div>
      ) : null}
    </section>
  );
}
