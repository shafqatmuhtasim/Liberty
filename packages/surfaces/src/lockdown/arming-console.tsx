import { Field, Segmented, SlideSwitch, Tile, cn, toast } from "@liberty/ds";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { hhmm } from "../shell/time";
import { BigClock, Chip, Section } from "./instrument";
import { CAP_HOURS, EXACT_PATH_NOTE, durationShort, durationWords, isFullPath, startEdits, untilFrom, useTighten } from "../shell/lock-presets";
import type { Preset } from "../shell/lock-presets";

const DURATIONS = [
  { value: "45", label: "45m", ariaLabel: "45 minutes" },
  { value: "90", label: "90m", ariaLabel: "90 minutes" },
  { value: "120", label: "2h", ariaLabel: "2 hours" },
  { value: "240", label: "4h", ariaLabel: "4 hours" },
  { value: "custom", label: "Custom", ariaLabel: "Custom minutes" },
] as const;

type DurationChoice = (typeof DURATIONS)[number]["value"];

const MAX_CUSTOM_MINUTES = CAP_HOURS * 60;

/** The dial for a preset's own length: one of the stops when it is one, otherwise custom with its minutes in. */
function dialFor(preset: Preset | undefined): { choice: DurationChoice; custom: string } {
  const minutes = String(preset?.minutes ?? 120);
  const stop = DURATIONS.find((each) => each.value === minutes);
  return stop ? { choice: stop.value, custom: "" } : { choice: "custom", custom: minutes };
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${String(n)} ${many}`);

/** One preset as a line you press: a radio point, its name and what it is for, and what goes dark for how long. */
function PresetRow({ preset, chosen, onChoose }: { preset: Preset; chosen: boolean; onChoose: () => void }) {
  const apps = preset.processes.length;
  return (
    <div role="none" className={cn("overflow-hidden rounded-control", chosen && "bg-sunken")}>
      <Tile variant="row" role="radio" aria-checked={chosen} title={preset.line} onClick={onChoose} className="flex items-center gap-3.5">
        <span aria-hidden="true" className={cn("grid size-4 shrink-0 place-items-center rounded-full border transition-colors duration-hover ease-out", chosen ? "border-ink" : "border-line-2")}>
          <span className={cn("size-2 rounded-full bg-ink transition-opacity duration-hover ease-out", chosen ? "opacity-100" : "opacity-0")} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm text-ink">{preset.name}</span>
          {preset.line ? <span className="mt-0.5 block truncate text-caption text-ink-3">{preset.line}</span> : null}
        </span>
        <span className="shrink-0 text-caption text-ink-3 tabular-nums">
          {count(preset.domains.length, "site", "sites")}
          {apps > 0 ? ` · ${count(apps, "app", "apps")}` : ""} · {durationShort(preset.minutes)}
        </span>
      </Tile>
    </div>
  );
}

/** One line of a form: its name on the start side, its control beside it. Under the room's narrow width they stack. */
function FormRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-6 gap-y-2 border-t border-line py-4 first:border-t-0 @max-room-narrow/horizon:grid-cols-1">
      <span className="pt-2 text-body-sm text-ink-2">{label}</span>
      <div className="flex min-w-0 flex-col gap-2">
        {children}
        {hint}
      </div>
    </div>
  );
}

/**
 * The arming console: what goes dark, for how long and why, and then the breaker. The clock above it already
 * shows the time you have dialled, so throwing the switch only starts it.
 */
export function ArmingConsole({
  now,
  offline,
  presets,
  preset,
  onPreset,
}: {
  now: number;
  offline: boolean;
  presets: readonly Preset[];
  preset: Preset | undefined;
  onPreset: (preset: Preset) => void;
}) {
  const { busy, run } = useTighten();
  const [dial, setDial] = useState(() => dialFor(preset));
  const [why, setWhy] = useState("");
  const [thrown, setThrown] = useState(false);
  const presetHead = useId();

  const { choice, custom } = dial;
  const minutes = choice === "custom" ? Math.min(MAX_CUSTOM_MINUTES, Number(custom) || 0) : Number(choice);
  const ready = preset !== undefined && minutes > 0;
  const capped = choice === "custom" && Number(custom) > MAX_CUSTOM_MINUTES;

  const choose = (next: Preset) => {
    onPreset(next);
    setDial(dialFor(next));
  };

  const arm = async (next: boolean) => {
    if (!next || thrown || busy) return;
    if (!ready) {
      toast("Pick a duration first.");
      return;
    }
    setThrown(true);
    const said = await run(startEdits(preset, untilFrom(Date.now(), minutes), why.trim() || `${preset.name}, ${durationWords(minutes)}`), "Locked in.");
    if (said !== "applied") setThrown(false);
  };

  return (
    <div className="flex min-w-0 flex-col gap-9">
      <div className="flex flex-col gap-3">
        <BigClock seconds={minutes * 60} label={`Dialled: ${durationWords(minutes)}`} tone="dialled" />
        <p className="max-w-prose text-body text-ink-2">
          {ready ? (
            <>
              {preset.name} for {durationWords(minutes)}, until <span className="text-ink tabular-nums">{hhmm(now + minutes * 60_000)}</span>.
            </>
          ) : (
            "Pick a duration, then slide to lock."
          )}
          {offline ? " PC is offline; this starts when it reconnects." : ""}
        </p>
      </div>

      <section aria-labelledby={presetHead} className="flex min-w-0 flex-col gap-3">
        <div className="flex min-h-7 items-baseline border-b border-line pb-2">
          <h2 id={presetHead} className="text-caption text-ink-3">
            Preset
          </h2>
        </div>
        <div role="radiogroup" aria-labelledby={presetHead} className="-mx-4 flex flex-col divide-y divide-line">
          {presets.map((each) => (
            <PresetRow
              key={each.id}
              preset={each}
              chosen={each.id === preset?.id}
              onChoose={() => {
                choose(each);
              }}
            />
          ))}
        </div>
      </section>

      <Section title="Session">
        <div>
          <FormRow
            label="Duration"
            hint={
              choice === "custom" ? (
                <p className={cn("text-caption tabular-nums", capped ? "text-accent-text" : "text-ink-3")}>
                  {capped ? `Capped at ${String(CAP_HOURS)}h.` : `Up to ${String(CAP_HOURS)}h.`}
                </p>
              ) : null
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="max-w-full overflow-x-auto scrollbar-quiet">
                <Segmented
                  label="Duration"
                  value={choice}
                  options={DURATIONS}
                  onValueChange={(value) => {
                    setDial({ choice: DURATIONS.find((each) => each.value === value)?.value ?? "120", custom });
                  }}
                  className="max-w-none"
                />
              </div>
              {choice === "custom" ? (
                <span className="arrive inline-flex">
                  <Field
                    label="Custom minutes"
                    placeholder="Minutes"
                    inputMode="numeric"
                    autoComplete="off"
                    value={custom}
                    onChange={(event) => {
                      setDial({ choice, custom: event.target.value.replace(/[^\d]/g, "").slice(0, 4) });
                    }}
                    className="w-28"
                  />
                </span>
              ) : null}
            </div>
          </FormRow>
          <FormRow label="Goal">
            <Field
              label="Goal"
              placeholder="What are you working on?"
              autoComplete="off"
              maxLength={120}
              value={why}
              onChange={(event) => {
                setWhy(event.target.value);
              }}
              className="w-full"
            />
          </FormRow>
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <SlideSwitch label="Lockdown" checked={thrown} disabled={busy} onCheckedChange={(next) => void arm(next)}>
          <span className="text-body text-ink">{thrown ? "Locking…" : "Slide to lock"}</span>
          <span className="text-label text-ink-3 tabular-nums">{ready ? `${preset.name} · ${durationWords(minutes)}` : "Pick a duration"}</span>
        </SlideSwitch>
        <p className="min-w-0 flex-1 basis-48 text-label text-ink-3">You can extend a lock, never shorten it. Your goal shows on the lock screen.</p>
      </div>
    </div>
  );
}

/** How many entries a list names before it says how many more there are. */
const SHOWN = 8;

/** One line of the scope: what it is and how many on the start side, the entries beside it. */
function ScopeRow({ title, total, children }: { title: string; total: number; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-x-5 gap-y-1.5 border-t border-line py-4 first:border-t-0 @max-room-narrow/horizon:grid-cols-1">
      <h3 className="flex items-baseline gap-2 text-body-sm text-ink-2">
        {title}
        <span className="text-caption text-ink-3 tabular-nums">{total}</span>
      </h3>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
    </div>
  );
}

/** Entries as one calm line of words: up to eight, then how many more. */
function Words({ label, items, empty }: { label: string; items: readonly string[]; empty: string }) {
  if (items.length === 0) return <p className="text-body-sm text-ink-3">{empty}</p>;
  const more = items.length - SHOWN;
  return (
    <p aria-label={label} className="text-body-sm text-pretty text-ink">
      {items.slice(0, SHOWN).join(", ")}
      {more > 0 ? <span className="text-ink-3 tabular-nums">, +{more} more</span> : null}
    </p>
  );
}

/** Exactly what the chosen preset holds: its sites, its Windows apps (only full paths bite), and what stays open. */
export function ScopePreview({ preset }: { preset: Preset | undefined }) {
  if (!preset) return null;
  const paths = preset.processes.filter(isFullPath);
  const names = preset.processes.filter((each) => !isFullPath(each));
  return (
    <section aria-label="What gets blocked" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-7 items-baseline justify-between gap-3 border-b border-line pb-2">
        <h2 className="text-caption text-ink-3">What gets blocked</h2>
        {preset.strict ? <Chip>Strict</Chip> : null}
      </div>
      <p className="-mt-1 text-label text-ink-3">
        {preset.name}
        {preset.line ? `. ${preset.line}` : ""}
      </p>
      <div>
        <ScopeRow title="Sites" total={preset.domains.length}>
          <Words label="Blocked sites" items={preset.domains} empty="No blocked sites." />
        </ScopeRow>
        <ScopeRow title="Windows apps" total={preset.processes.length}>
          {paths.map((path) => (
            <p key={path} title={path} className="truncate text-code text-ink">
              {path}
            </p>
          ))}
          {names.length > 0 ? <Words label="Name-only apps" items={names} empty="" /> : null}
          {preset.processes.length === 0 ? <p className="text-body-sm text-ink-3">No blocked apps.</p> : null}
          <p className="text-caption text-ink-3">
            {names.length > 0 ? `${count(names.length, "name-only entry", "name-only entries")} won’t block. ` : ""}
            {EXACT_PATH_NOTE}
          </p>
        </ScopeRow>
        <ScopeRow title="Always open" total={preset.allowUrls.length}>
          <Words label="Allowed exceptions" items={preset.allowUrls} empty="No exceptions." />
        </ScopeRow>
      </div>
    </section>
  );
}
