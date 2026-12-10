import { useLiberty } from "@liberty/client";
import { Button, Meter, PlusIcon, toast } from "@liberty/ds";
import type { GauntletInput, GauntletView, LockdownStatus } from "@liberty/domain";
import { instantFromMs } from "@liberty/domain";
import { useEffect, useState } from "react";
import { Sep } from "../shell/parts";
import { startLockdownGauntlet, stepLockdownGauntlet } from "../shell/settings-api";
import { useSystemStatus } from "../shell/system";
import { hhmm } from "../shell/time";
import { Gauntlet } from "./gauntlet";
import { BigClock, Chip, Lamp } from "./instrument";
import { durationShort, isFullPath, presetName, useTighten } from "../shell/lock-presets";
import type { Preset } from "../shell/lock-presets";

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
          icon={<PlusIcon />}
          disabled={busy}
          onClick={() => {
            extend(each.minutes, each.words);
          }}
        >
          {each.label}
        </Button>
      ))}
      <span className="text-label text-ink-3">You can extend time, not shorten it.</span>
    </div>
  );
}

/** A countdown station ticks once a second while it runs, so the clock moves without a keypress. */
const POLL_MS = 1000;

const ticking = (view: GauntletView | null | undefined): boolean =>
  view !== null && view !== undefined && (view.stage.stage === "cooldown" || view.stage.stage === "roast") && view.stage.secondsLeft > 0;

/**
 * The way out, asked for. On the PC that runs Liberty (the guard's own shell, or this server when it is local, not
 * a relay), it starts the four stations right here: cool down, confess, Liber's turn, hold. Anywhere else it says
 * where they run, because a relay can only make a lock stricter.
 */
function FoldEarly({ gauntlet }: { gauntlet: GauntletView | null }) {
  const store = useLiberty();
  const bridge = store.lockdown;
  const system = useSystemStatus();
  const local = bridge.role === "remote" && system !== null && system.lockdown.mode !== "relay";
  const [asked, setAsked] = useState(false);
  const [starting, setStarting] = useState(false);
  // The gauntlet as the server last answered a start or a step: undefined until this device has asked.
  const [mine, setMine] = useState<GauntletView | null | undefined>(undefined);
  const live = mine === undefined ? gauntlet : mine;
  const attempt = live?.attempt ?? null;
  const running = local && ticking(live);

  // Every answer from the local gauntlet: show where it stands, and once it lets go, bring the store's lock up to date
  // so the curtain lifts and History records the break-out.
  useEffect(() => {
    if (!running || attempt === null) return;
    const timer = window.setInterval(() => {
      stepLockdownGauntlet(attempt, { in: "poll" })
        .then((next) => {
          setMine(next.gauntlet);
          if (next.lock.state === "open" || next.gauntlet === null) void bridge.status();
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [running, attempt, bridge]);

  const settle = (next: LockdownStatus) => {
    setMine(next.gauntlet);
    if (next.lock.state === "open" || next.gauntlet === null) void bridge.status();
  };

  const send = (input: GauntletInput) => {
    if (bridge.role === "enforcer" && live) {
      void bridge.advance(live.attempt, input);
      return;
    }
    if (local && live) {
      stepLockdownGauntlet(live.attempt, input)
        .then(settle)
        .catch(() => {
          toast("Liberty didn’t answer. Still locked.");
        });
      return;
    }
    if (input.in === "never_mind") setAsked(false);
  };

  if (live) return <Gauntlet stage={live.stage} send={send} title="Unlock early" note="Logged in weekly review" />;

  if (!asked) {
    return (
      <Button
        variant="quiet"
        size="sm"
        loading={starting}
        onClick={() => {
          if (bridge.role === "remote") {
            if (!local) {
              setAsked(true);
              return;
            }
            setStarting(true);
            startLockdownGauntlet()
              .then(settle)
              .catch(() => {
                toast("Couldn’t start the unlock steps. Still locked.");
              })
              .finally(() => {
                setStarting(false);
              });
            return;
          }
          setStarting(true);
          void bridge
            .apply([{ edit: "lock.release" }])
            .catch(() => {
              toast("Guard didn’t respond. Still locked.");
            })
            .finally(() => {
              setStarting(false);
            });
        }}
      >
        Unlock early
      </Button>
    );
  }

  return (
    <div className="arrive max-w-xl rounded-sm bg-glass-strong px-5 py-4.5 shadow-floating backdrop-blur-veil">
      <h2 className="text-label font-medium text-ink">Unlock from your PC</h2>
      <p className="mt-2 text-body-sm text-ink-2">
        This device can only extend locks. Early unlock requires your PC keyboard (cooldown, phrase, prompt, and 10-second hold).
      </p>
      <Button
        variant="light"
        size="sm"
        className="mt-4"
        onClick={() => {
          setAsked(false);
        }}
      >
        Stay locked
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
        Ends at <span className="font-medium text-ink-2 tabular-nums">{hhmm(until)}</span>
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
            <Chip>{preset.domains.length} sites</Chip>
            {preset.processes.some(isFullPath) ? (
              <Chip>{preset.processes.filter(isFullPath).length} apps</Chip>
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
