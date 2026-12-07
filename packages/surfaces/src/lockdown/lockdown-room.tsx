import { useLiberty, useLockdownStatus } from "@liberty/client";
import { Button, Counter, Dot, Field, Meter, Pill, Segmented, cn, toast } from "@liberty/ds";
import type { GauntletInput, GauntletStage, LockdownStatus, NonEmpty, PresetId, TighteningEdit } from "@liberty/domain";
import { MAX_REMOTE_LOCK_MS, clampRemoteTighten, instantFromMs } from "@liberty/domain";
import { LockSimpleIcon, PlugsIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { SyncPill } from "../shell/chrome";
import { clock, hhmm, nowInstant, useNow } from "../shell/time";
import { Gauntlet } from "./gauntlet";

type Stage = GauntletStage["stage"];
type Locked = Extract<LockdownStatus["lock"], { state: "locked" }>;

const PRESET = "focus" as PresetId;
const CAP_HOURS = MAX_REMOTE_LOCK_MS / 3_600_000;

/** The clock, with its seconds a shade quieter: the hours and minutes are what you are waiting for. */
function BigClock({ seconds, label, muted }: { seconds: number; label: string; muted: boolean }) {
  const value = clock(seconds);
  return (
    <div className={cn("mt-4.5 flex", muted ? "text-ink-3" : "text-ink")}>
      <Counter size="xl" label={label} value={value.slice(0, -3)} />
      <Counter size="xl" tone="quiet" value={value.slice(-3)} aria-hidden="true" />
    </div>
  );
}

/** Tightening only: start a lock or stretch the one running. The server and the PC refuse anything looser. */
function Tighten({ lock }: { lock: LockdownStatus["lock"] | null }) {
  const store = useLiberty();
  const [minutes, setMinutes] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = lock?.state === "locked" ? lock : null;

  const tighten = async (mins: number) => {
    if (!Number.isFinite(mins) || mins <= 0) {
      toast("Give it a number of minutes.");
      return;
    }
    const now = Date.now();
    const from = locked ? Math.max(Date.parse(locked.until), now) : now;
    const until = instantFromMs(from + mins * 60_000);
    const edits: NonEmpty<TighteningEdit> = locked
      ? [{ edit: "lock.extend", until }]
      : [{ edit: "lock.start", preset: PRESET, until, why: "Locked in from the web" }];
    const capped = clampRemoteTighten(edits, nowInstant());
    const first = capped[0];
    const cut = (first.edit === "lock.start" || first.edit === "lock.extend") && first.until !== until;
    setBusy(true);
    try {
      const bridge = store.lockdown;
      const result = bridge.role === "remote" ? await bridge.tighten(capped) : (await bridge.apply(capped), "applied" as const);
      const said = result === "applied" ? (locked ? "Lock extended." : "Locked in.") : "Queued for your PC. It locks the moment it’s back.";
      toast(cut ? `${said} Capped at ${String(CAP_HOURS)} hours from now.` : said);
      setMinutes("");
    } catch {
      toast("That didn’t reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 rounded-xl bg-glass px-5 py-4.5 shadow-hairline backdrop-blur-glass">
      <h2 className="text-label font-medium text-ink">{locked ? "Stay longer" : "Lock in from here"}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="light" size="sm" loading={busy} onClick={() => void tighten(45)}>
          {locked ? "+45 minutes" : "45 minutes"}
        </Button>
        <Button variant="light" size="sm" disabled={busy} onClick={() => void tighten(120)}>
          {locked ? "+2 hours" : "2 hours"}
        </Button>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void tighten(Number(minutes));
          }}
        >
          <Field
            variant="lock"
            label="Custom minutes"
            placeholder="Minutes"
            inputMode="numeric"
            autoComplete="off"
            value={minutes}
            onChange={(event) => {
              setMinutes(event.target.value.replace(/[^\d]/g, ""));
            }}
            className="w-28"
          />
          <Button type="submit" variant="quiet" size="sm" disabled={busy || !minutes}>
            {locked ? "Extend" : "Lock"}
          </Button>
        </form>
      </div>
      <p className="mt-3 text-caption text-ink-3">
        From this device you can only tighten. A remote lock stops at <span className="tabular-nums">{CAP_HOURS}</span> hours from now, for safety; longer locks are
        set at your PC keyboard.
      </p>
    </div>
  );
}

const SAMPLE: Readonly<Record<Stage, GauntletStage>> = {
  cooldown: { stage: "cooldown", secondsLeft: 0, why: "You asked to open X", minutesLasted: 42 },
  confession: { stage: "confession", phrase: "I am trading the work I care about for a feed", accepted: 0 },
  roast: {
    stage: "roast",
    lines: ["This morning you said the sign bug scares you.", "So now you’d like to read strangers being confident instead. Bold.", "The bug will wait. The feed will be exactly as useless at noon."],
    secondsLeft: 0,
  },
  shame_hold: { stage: "shame_hold", heldMs: 0, neededMs: 10_000 },
};
const ORDER: readonly Stage[] = ["cooldown", "confession", "roast", "shame_hold"];

/** The way out, played locally so you know what it asks before you ever need it. Nothing here touches a lock. */
function GauntletPreview() {
  const [stage, setStage] = useState<GauntletStage>(SAMPLE.cooldown);
  const send = (input: GauntletInput) => {
    switch (input.in) {
      case "never_mind":
        setStage(SAMPLE.cooldown);
        toast("Good. Still locked in.");
        return;
      case "next": {
        const next = ORDER[ORDER.indexOf(stage.stage) + 1];
        if (next) setStage(SAMPLE[next]);
        return;
      }
      case "type":
        if (stage.stage === "confession") {
          const typed = stage.phrase.slice(0, stage.accepted) + input.append;
          let accepted = 0;
          while (accepted < typed.length && typed[accepted] === stage.phrase[accepted]) accepted++;
          setStage({ ...stage, accepted });
        }
        return;
      case "hold":
        if (!input.down) toast("In the real thing, this is where the lock opens.");
        return;
      case "poll":
        return;
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Preview a step"
        value={stage.stage}
        options={ORDER.map((each) => ({ value: each, label: each === "shame_hold" ? "Hold" : each === "confession" ? "Confess" : each === "roast" ? "Roast" : "Cool down" }))}
        onValueChange={(value) => {
          const found = ORDER.find((each) => each === value);
          if (found) setStage(SAMPLE[found]);
        }}
        className="self-start"
      />
      <Gauntlet stage={stage} send={send} title="Preview: the way out" note="Nothing here opens a lock" />
    </div>
  );
}

function LockedFace({ lock, now }: { lock: Locked; now: number }) {
  const since = Date.parse(lock.startedAt);
  const until = Date.parse(lock.until);
  const total = Math.max(1, until - since);
  const share = Math.min(100, Math.max(0, ((now - since) / total) * 100));
  const minutesIn = Math.max(0, Math.floor((now - since) / 60_000));
  return (
    <>
      <BigClock seconds={(until - now) / 1000} label="Time left locked in" muted={false} />
      <p className="mt-3.5 text-body text-ink-2">
        Opens by itself at <b className="font-medium text-ink tabular-nums">{hhmm(until)}</b>. Locked at <span className="tabular-nums">{hhmm(since)}</span>,{" "}
        <span className="tabular-nums">{minutesIn}</span> minutes ago{lock.why ? `: ${lock.why}` : "."}
      </p>
      <Meter
        label="Time into the lock"
        value={share}
        segments={56}
        now={share}
        valueText={`${String(minutesIn)} minutes of ${String(Math.round(total / 60_000))}`}
        labels={{ start: hhmm(since), now: `Now ${hhmm(now)}`, end: hhmm(until) }}
        className="mt-6.5"
      />
    </>
  );
}

/** Lockdown: the same room after dark. What is locked, for how long, how to tighten it, and what leaving early asks. */
export function LockdownRoom() {
  const status = useLockdownStatus();
  const now = useNow(1000);
  const offline = status === "pc_offline";
  const lock = offline ? null : status.lock;
  const locked = lock?.state === "locked" ? lock : null;
  const gauntlet = offline ? null : status.gauntlet;
  const store = useLiberty();

  const sendLive = (input: GauntletInput) => {
    const bridge = store.lockdown;
    if (bridge.role === "enforcer" && gauntlet) void bridge.advance(gauntlet.attempt, input);
    else if (input.in === "never_mind") toast("Good. Still locked in.");
    else toast("The way out only runs at your PC keyboard.");
  };

  return (
    <section aria-label="Lockdown" className="relative flex min-h-full flex-col px-12 pb-7.5 @max-room-narrow/horizon:px-5 max-sheet:pb-56">
      <div className="flex h-14 items-center gap-2.5 text-label">
        <h1 className="flex items-center gap-2 font-medium text-ink">
          <LockSimpleIcon size={16} aria-hidden="true" />
          Lockdown
        </h1>
        <span className="flex-1" />
        {offline ? (
          <Pill variant="glass" leading={<PlugsIcon size={14} />}>
            <span className="text-ink-2">PC offline</span>
          </Pill>
        ) : null}
        <SyncPill variant="glass" />
      </div>

      <p className="mt-7 flex items-center gap-2 text-body-sm font-semibold tracking-tight">
        {locked ? <span aria-hidden="true" className="block size-1.75 rounded-full bg-led-on shadow-led-on" /> : null}
        {locked ? "Locked in" : offline ? "Your PC is offline" : "Open"}
      </p>
      {locked ? (
        <LockedFace lock={locked} now={now} />
      ) : (
        <>
          <BigClock seconds={0} label="Nothing is locked" muted />
          <p className="mt-3.5 max-w-prose text-body text-ink-2">
            {offline
              ? "Anything you lock from here queues and takes hold the moment your PC is back."
              : "Lock in and everything noisy goes dark until the clock runs out. Leaving early is slow and a little humiliating, on purpose."}
          </p>
        </>
      )}

      <Tighten lock={lock} />

      {!offline && status.enforcers.length > 0 ? (
        <ul aria-label="Enforcers" className="mt-6 flex flex-wrap gap-2">
          {status.enforcers.map((enforcer) => (
            <li key={enforcer.name}>
              <Pill variant="glass" leading={<Dot variant={enforcer.healthy ? "positive" : "attention"} />}>
                <span className="text-ink-2">
                  {enforcer.name} {enforcer.healthy ? "holding" : "needs a look"}
                </span>
              </Pill>
            </li>
          ))}
        </ul>
      ) : null}
      {!offline && status.integrity === "recovered" ? (
        <p className="mt-3 flex items-center gap-1.5 text-caption text-ink-3">
          <ShieldCheckIcon size={13} aria-hidden="true" />
          The guard recovered its state after a restart. Nothing was loosened.
        </p>
      ) : null}

      <div className="mt-auto pt-8">
        {gauntlet ? (
          <Gauntlet stage={gauntlet.stage} send={sendLive} title="Leaving early" note="Folding early goes in your weekly review" />
        ) : (
          <GauntletPreview />
        )}
      </div>
    </section>
  );
}
