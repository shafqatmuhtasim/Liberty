import { Field, Segmented, SlideSwitch, Tile, cn, toast } from "@liberty/ds";
import type { PresetId } from "@liberty/domain";
import { CheckIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { hhmm } from "../shell/time";
import { BigClock, Lamp } from "./instrument";
import { CAP_HOURS, EXACT_PATH_NOTE, PRESETS, startEdits, untilFrom, useTighten } from "./presets";
import type { Preset } from "./presets";

const DURATIONS = [
  { value: "45", label: "45m", ariaLabel: "45 minutes" },
  { value: "120", label: "2h", ariaLabel: "2 hours" },
  { value: "240", label: "4h", ariaLabel: "4 hours" },
  { value: "custom", label: "Custom", ariaLabel: "Custom minutes" },
] as const;

type DurationChoice = (typeof DURATIONS)[number]["value"];

const MAX_CUSTOM_MINUTES = CAP_HOURS * 60;

function durationWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${String(m)} minutes`;
  const hours = h === 1 ? "1 hour" : `${String(h)} hours`;
  return m === 0 ? hours : `${hours} ${String(m)} min`;
}

/** One preset as a card you press: its name, what it is for, what goes dark, and a lamp that lights when it is the one. */
function PresetCard({ preset, chosen, onChoose }: { preset: Preset; chosen: boolean; onChoose: () => void }) {
  const [first, second, ...rest] = preset.domains;
  return (
    <Tile role="radio" aria-checked={chosen} onClick={onChoose} className="h-full">
      <span className="flex h-full flex-col">
        <span className="flex items-center justify-between gap-3">
          <span className="text-body font-medium text-ink">{preset.name}</span>
          <Lamp on={chosen} />
        </span>
        <span className="mt-1.5 block text-label text-ink-2">{preset.line}</span>
        <span className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-caption text-ink-3">
          {[first, second].map((domain) => (domain ? <span key={domain} className="rounded-full bg-sunken px-2 py-0.5 shadow-hairline">{domain}</span> : null))}
          {rest.length > 0 ? <span className="tabular-nums">+{rest.length}</span> : null}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 rounded-[inherit] shadow-chosen transition-opacity duration-hover ease-out",
          chosen ? "opacity-100" : "opacity-0",
        )}
      />
    </Tile>
  );
}

/**
 * The arming console: what goes dark, for how long and why, and then the breaker. The clock above it already
 * shows the time you have dialled, so throwing the switch only starts it.
 */
export function ArmingConsole({ now, offline }: { now: number; offline: boolean }) {
  const { busy, run } = useTighten();
  const [presetId, setPresetId] = useState<PresetId>(PRESETS[0]?.id ?? ("deep-code" as PresetId));
  const [choice, setChoice] = useState<DurationChoice>("120");
  const [custom, setCustom] = useState("");
  const [why, setWhy] = useState("");
  const [thrown, setThrown] = useState(false);
  const presetHead = useId();

  const preset = PRESETS.find((each) => each.id === presetId) ?? PRESETS[0];
  const minutes = choice === "custom" ? Math.min(MAX_CUSTOM_MINUTES, Number(custom) || 0) : Number(choice);
  const ready = preset !== undefined && minutes > 0;

  const arm = async (next: boolean) => {
    if (!next || thrown || busy) return;
    if (!ready) {
      toast("Dial in how long first.");
      return;
    }
    setThrown(true);
    const said = await run(startEdits(preset, untilFrom(Date.now(), minutes), why.trim() || `${preset.name}, ${durationWords(minutes)}`), "Locked in.");
    if (said !== "applied") setThrown(false);
  };

  return (
    <>
      <BigClock seconds={minutes * 60} label={`Dialled: ${durationWords(minutes)}`} tone="dialled" />
      <p className="mt-3.5 max-w-prose text-body text-ink-2">
        {ready ? (
          <>
            {preset.name} for {durationWords(minutes)}. It opens by itself at <b className="font-medium text-ink tabular-nums">{hhmm(now + minutes * 60_000)}</b>.
          </>
        ) : (
          "Dial in how long, then throw the breaker."
        )}{" "}
        {offline ? "Your PC is offline, so this queues and takes hold the moment it’s back." : "Leaving early is slow and a little humiliating, on purpose."}
      </p>

      <div className="mt-7 overflow-hidden rounded-xl bg-glass-strong shadow-floating backdrop-blur-veil">
        <div className="px-5 pt-4.5 pb-5">
          <h2 id={presetHead} className="mb-3 text-label font-medium text-ink">
            What goes dark
          </h2>
          <div role="radiogroup" aria-labelledby={presetHead} className="grid grid-cols-3 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
            {PRESETS.map((each) => (
              <PresetCard
                key={each.id}
                preset={each}
                chosen={each.id === presetId}
                onChoose={() => {
                  setPresetId(each.id);
                }}
              />
            ))}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-caption text-ink-3">
            <ShieldCheckIcon size={13} aria-hidden="true" className="mt-px shrink-0" />
            {EXACT_PATH_NOTE}
          </p>
        </div>

        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-5 border-t border-line px-5 py-4.5 @max-room-narrow/horizon:grid-cols-1">
          <div className="flex flex-col gap-2.5">
            <h2 className="text-label font-medium text-ink">For how long</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Duration"
                value={choice}
                options={DURATIONS}
                onValueChange={(value) => {
                  setChoice(DURATIONS.find((each) => each.value === value)?.value ?? "120");
                }}
              />
              {choice === "custom" ? (
                <span className="arrive inline-flex">
                <Field
                  variant="lock"
                  label="Custom minutes"
                  placeholder="Minutes"
                  inputMode="numeric"
                  autoComplete="off"
                  value={custom}
                  onChange={(event) => {
                    setCustom(event.target.value.replace(/[^\d]/g, "").slice(0, 4));
                  }}
                  className="w-28"
                />
                </span>
              ) : null}
            </div>
            <p className="text-caption text-ink-3">
              From the web or your phone a lock stops at <span className="tabular-nums">{CAP_HOURS}</span> hours, for safety.
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-2.5">
            <h2 className="text-label font-medium text-ink">Why am I locking in?</h2>
            <Field
              variant="lock"
              label="Why am I locking in?"
              placeholder="Ship the sign fix before lunch"
              autoComplete="off"
              maxLength={120}
              value={why}
              onChange={(event) => {
                setWhy(event.target.value);
              }}
              className="w-full"
            />
            <p className="text-caption text-ink-3">Shown back to you on the clock, and again if you try to leave.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line bg-wash px-5 py-4.5">
          <SlideSwitch label="Lockdown" checked={thrown} disabled={busy} onCheckedChange={(next) => void arm(next)}>
            <span className="text-body font-medium text-ink">{thrown ? "Locking in" : "Throw to lock in"}</span>
            <span className="text-label text-ink-3 tabular-nums">
              {ready ? `${preset.name} · ${durationWords(minutes)}` : "Pick a duration"}
            </span>
          </SlideSwitch>
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-label text-ink-3 @max-room-narrow/horizon:basis-full">
            <CheckIcon size={13} aria-hidden="true" className="shrink-0" />
            Drag or press it. Once thrown it only tightens: you can add time, never take it off.
          </p>
        </div>
      </div>
    </>
  );
}
