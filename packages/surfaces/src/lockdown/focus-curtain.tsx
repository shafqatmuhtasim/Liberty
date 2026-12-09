import { useLiberty } from "@liberty/client";
import { Button, Meter, toast } from "@liberty/ds";
import type { GauntletInput, GauntletView, LockdownStatus } from "@liberty/domain";
import { instantFromMs } from "@liberty/domain";
import { AppWindowIcon, DoorOpenIcon, GlobeSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Sep } from "../shell/parts";
import { hhmm } from "../shell/time";
import { Gauntlet } from "./gauntlet";
import { BigClock, Chip, Lamp } from "./instrument";
import { durationShort, isFullPath, presetName, useTighten } from "./presets";
import type { Preset } from "./presets";

export type Locked = Extract<LockdownStatus["lock"], { state: "locked" }>;

const EXTEND = [
  { minutes: 30, label: "30m", words: "30 minutes" },
  { minutes: 60, label: "1h", words: "an hour" },
] as const;

/** One-way ratchet: each press moves the end later, from wherever it is now. */
function Extend({ lock }: { lock: Locked }) {
  const { busy, run } = useTighten();
  const extend = (minutes: number, words: string) => {
    const from = Math.max(Date.parse(lock.until), Date.now());
    void run([{ edit: "lock.extend", until: instantFromMs(from + minutes * 60_000) }], `Extended by ${words}.`);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {EXTEND.map((each) => (
        <Button
          key={each.minutes}
          variant="light"
          size="sm"
          icon={<PlusIcon weight="bold" />}
          disabled={busy}
          onClick={() => {
            extend(each.minutes, each.words);
          }}
        >
          {each.label}
        </Button>
      ))}
      <span className="text-label text-ink-3">Tighten any time. It never loosens from here.</span>
    </div>
  );
}

/** The way out, asked for. At the PC it starts the four steps; anywhere else it says where they run. */
function FoldEarly({ gauntlet }: { gauntlet: GauntletView | null }) {
  const store = useLiberty();
  const bridge = store.lockdown;
  const [asked, setAsked] = useState(false);
  const [starting, setStarting] = useState(false);

  const send = (input: GauntletInput) => {
    if (bridge.role === "enforcer" && gauntlet) void bridge.advance(gauntlet.attempt, input);
    else if (input.in === "never_mind") setAsked(false);
  };

  if (gauntlet) return <Gauntlet stage={gauntlet.stage} send={send} title="Leaving early" note="Folding early goes in your weekly review" />;

  if (!asked) {
    return (
      <Button
        variant="quiet"
        size="sm"
        icon={<DoorOpenIcon />}
        loading={starting}
        onClick={() => {
          if (bridge.role === "remote") {
            setAsked(true);
            return;
          }
          setStarting(true);
          void bridge
            .apply([{ edit: "lock.release" }])
            .catch(() => {
              toast("The guard didn’t answer. Still locked in.");
            })
            .finally(() => {
              setStarting(false);
            });
        }}
      >
        Need to fold early?
      </Button>
    );
  }

  return (
    <div className="arrive max-w-xl rounded-xl bg-glass-strong px-5 py-4.5 shadow-floating backdrop-blur-veil">
      <h2 className="text-label font-medium text-ink">The way out runs at your PC</h2>
      <p className="mt-2 text-body-sm text-ink-2">
        This device can only tighten. To leave early, sit at the PC keyboard: a cool-down, a typed confession, a word from Liber and a ten-second hold. In a real
        emergency the PC’s break-glass track opens it, and that lands in your weekly review.
      </p>
      <Button
        variant="light"
        size="sm"
        className="mt-4"
        onClick={() => {
          setAsked(false);
        }}
      >
        Stay locked in
      </Button>
    </div>
  );
}

/** The curtain: the clock, the promise you made, the session tape, what it holds, a ratchet and, quietly, the way out. */
export function FocusCurtain({ lock, now, gauntlet, presets }: { lock: Locked; now: number; gauntlet: GauntletView | null; presets: readonly Preset[] }) {
  const preset = presets.find((each) => each.id === lock.preset);
  const since = Date.parse(lock.startedAt);
  const until = Date.parse(lock.until);
  const total = Math.max(1, until - since);
  const share = Math.min(100, Math.max(0, ((now - since) / total) * 100));
  const minutesIn = Math.max(0, Math.floor((now - since) / 60_000));
  return (
    <>
      <p className="mt-9 flex items-center gap-2 text-body-sm font-medium text-ink">
        <Lamp on />
        Locked in
        <Sep />
        <span className="text-ink-2">{presetName(lock.preset, presets)}</span>
        {preset?.strict ? <Chip>Strict</Chip> : null}
      </p>
      <BigClock seconds={(until - now) / 1000} label="Time left locked in" tone="live" />
      {lock.why ? <p className="mt-3 max-w-prose text-body-lg text-ink-2">“{lock.why}”</p> : null}
      <p className="mt-2 text-label text-ink-3">
        Opens by itself at <span className="font-medium text-ink-2 tabular-nums">{hhmm(until)}</span>
        <span className="tabular-nums"> · {minutesIn} min in</span>
      </p>
      <Meter
        label="Session progress"
        value={share}
        segments={56}
        now={share}
        valueText={`${String(minutesIn)} minutes of ${String(Math.round(total / 60_000))}`}
        labels={{ start: hhmm(since), now: `Now ${hhmm(now)}`, end: hhmm(until) }}
        className="mt-8"
      />
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <Extend lock={lock} />
        {preset ? (
          <p className="flex flex-wrap items-center gap-2 text-caption text-ink-3 tabular-nums">
            <span>Holding</span>
            <Chip>
              <GlobeSimpleIcon size={12} aria-hidden="true" />
              {preset.domains.length} sites
            </Chip>
            {preset.processes.some(isFullPath) ? (
              <Chip>
                <AppWindowIcon size={12} aria-hidden="true" />
                {preset.processes.filter(isFullPath).length} apps
              </Chip>
            ) : null}
            <Chip>{durationShort(Math.round(total / 60_000))} session</Chip>
          </p>
        ) : null}
      </div>
      <div className="mt-auto pt-12">
        <FoldEarly gauntlet={gauntlet} />
      </div>
    </>
  );
}
