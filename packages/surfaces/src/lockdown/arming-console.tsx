import { Field, Segmented, SlideSwitch, Tile, cn, toast } from "@liberty/ds";
import { AppWindowIcon, CheckIcon, GlobeSimpleIcon, ShieldCheckIcon, SealCheckIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { hhmm } from "../shell/time";
import { BigClock, Chip, Lamp, Panel, PanelHead } from "./instrument";
import { CAP_HOURS, EXACT_PATH_NOTE, durationShort, durationWords, isFullPath, startEdits, untilFrom, useTighten } from "./presets";
import type { Preset } from "./presets";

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

/** One preset as a card you press: its name, what it is for, what goes dark, and a lamp that lights when it is the one. */
function PresetCard({ preset, chosen, onChoose }: { preset: Preset; chosen: boolean; onChoose: () => void }) {
  const apps = preset.processes.length;
  return (
    <Tile role="radio" selected={chosen} aria-checked={chosen} onClick={onChoose} className="h-full">
      <span className="flex h-full flex-col">
        <span className="flex items-center justify-between gap-3">
          <span className="truncate text-body font-medium text-ink">{preset.name}</span>
          <Lamp on={chosen} />
        </span>
        <span className="mt-1.5 line-clamp-2 text-label text-ink-2">{preset.line}</span>
        <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-caption text-ink-3 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <GlobeSimpleIcon size={12} aria-hidden="true" />
            {preset.domains.length} sites
          </span>
          {apps > 0 ? (
            <span className="inline-flex items-center gap-1">
              <AppWindowIcon size={12} aria-hidden="true" />
              {apps} apps
            </span>
          ) : null}
          <span>{durationShort(preset.minutes)}</span>
        </span>
      </span>
    </Tile>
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
      toast("Dial in how long first.");
      return;
    }
    setThrown(true);
    const said = await run(startEdits(preset, untilFrom(Date.now(), minutes), why.trim() || `${preset.name}, ${durationWords(minutes)}`), "Locked in.");
    if (said !== "applied") setThrown(false);
  };

  return (
    <div className="flex min-w-0 flex-col">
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

      <Panel label="Arming console" className="mt-7">
        <div className="px-5 pt-4.5 pb-5">
          <h2 id={presetHead} className="mb-3 text-label font-medium text-ink">
            What goes dark
          </h2>
          <div role="radiogroup" aria-labelledby={presetHead} className="grid grid-cols-3 gap-2.5 @max-room/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
            {presets.map((each) => (
              <PresetCard
                key={each.id}
                preset={each}
                chosen={each.id === preset?.id}
                onChoose={() => {
                  choose(each);
                }}
              />
            ))}
          </div>
        </div>

        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-5 border-t border-line px-5 py-4.5 @max-room/horizon:grid-cols-1">
          <div className="flex flex-col gap-2.5">
            <h2 className="text-label font-medium text-ink">For how long</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Duration"
                value={choice}
                options={DURATIONS}
                onValueChange={(value) => {
                  setDial({ choice: DURATIONS.find((each) => each.value === value)?.value ?? "120", custom });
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
                      setDial({ choice, custom: event.target.value.replace(/[^\d]/g, "").slice(0, 4) });
                    }}
                    className="w-28"
                  />
                </span>
              ) : null}
            </div>
            <p className="flex items-center gap-2 text-caption text-ink-3 tabular-nums">
              <span className={cn("rounded-full px-2 py-0.5 shadow-hairline", capped ? "bg-accent-soft text-accent-text" : "bg-wash")}>{capped ? "Capped" : "Cap"} {CAP_HOURS}h</span>
              <span>From the web or your phone a lock stops at {CAP_HOURS} hours, for safety.</span>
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
            <span className="text-label text-ink-3 tabular-nums">{ready ? `${preset.name} · ${durationWords(minutes)}` : "Pick a duration"}</span>
          </SlideSwitch>
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-label text-ink-3 @max-room-narrow/horizon:basis-full">
            <CheckIcon size={13} aria-hidden="true" className="shrink-0" />
            Drag or press it. Once thrown it only tightens: you can add time, never take it off.
          </p>
        </div>
      </Panel>
    </div>
  );
}

function ScopeGroup({ icon, title, count, children }: { icon: ReactNode; title: string; count: number; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 border-t border-line px-5 py-4">
      <h3 className="flex items-center gap-1.5 text-label font-medium text-ink">
        <span aria-hidden="true" className="inline-grid text-ink-3">
          {icon}
        </span>
        {title}
        <span className="ms-auto text-caption font-regular text-ink-3 tabular-nums">{count}</span>
      </h3>
      {children}
    </div>
  );
}

/** Exactly what the chosen preset holds: every site, every Windows app (only full paths bite), and what stays open. */
export function ScopePreview({ preset }: { preset: Preset | undefined }) {
  if (!preset) return null;
  const paths = preset.processes.filter(isFullPath);
  const names = preset.processes.filter((each) => !isFullPath(each));
  return (
    <Panel label="Active scope">
      <PanelHead
        title={`Scope · ${preset.name}`}
        line="What the guard will hold the moment the breaker is thrown."
        trailing={preset.strict ? <Chip>Strict</Chip> : null}
      />
      <div className="mt-3.5">
        <ScopeGroup icon={<GlobeSimpleIcon size={14} />} title="Sites" count={preset.domains.length}>
          {preset.domains.length > 0 ? (
            <ul aria-label="Blocked sites" className="flex flex-wrap gap-1.5">
              {preset.domains.map((domain) => (
                <li key={domain} className="flex min-w-0">
                  <Chip>{domain}</Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption text-ink-3">No sites in this preset.</p>
          )}
        </ScopeGroup>
        <ScopeGroup icon={<AppWindowIcon size={14} />} title="Windows apps" count={preset.processes.length}>
          {preset.processes.length > 0 ? (
            <ul aria-label="Blocked apps" className="flex flex-wrap gap-1.5">
              {paths.map((path) => (
                <li key={path} className="flex min-w-0">
                  <Chip>
                    <span className="truncate">{path}</span>
                  </Chip>
                </li>
              ))}
              {names.map((name) => (
                <li key={name} className="flex min-w-0">
                  <Chip quiet>
                    <span className="truncate">{name}</span>
                    <span className="text-ink-3">name only</span>
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption text-ink-3">No apps in this preset.</p>
          )}
          {names.length > 0 ? <p className="text-caption text-ink-3">A bare name is kept as a note and blocks nothing. Add the app’s full path to hold it.</p> : null}
        </ScopeGroup>
        <ScopeGroup icon={<SealCheckIcon size={14} />} title="Always open" count={preset.allowUrls.length}>
          {preset.allowUrls.length > 0 ? (
            <ul aria-label="Allowed exceptions" className="flex flex-wrap gap-1.5">
              {preset.allowUrls.map((url) => (
                <li key={url} className="flex min-w-0">
                  <Chip quiet>{url}</Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption text-ink-3">No exceptions. Everything listed above goes dark.</p>
          )}
        </ScopeGroup>
        <p className="flex items-start gap-1.5 border-t border-line bg-wash px-5 py-3 text-caption text-ink-3">
          <ShieldCheckIcon size={13} aria-hidden="true" className="mt-px shrink-0" />
          {EXACT_PATH_NOTE}
        </p>
      </div>
    </Panel>
  );
}
