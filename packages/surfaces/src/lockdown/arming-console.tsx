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

/** One preset as a compact tile you press: its name and a lamp that lights when it is the one, then what goes dark and for how long. */
function PresetCard({ preset, chosen, onChoose }: { preset: Preset; chosen: boolean; onChoose: () => void }) {
  const apps = preset.processes.length;
  return (
    <Tile role="radio" selected={chosen} aria-checked={chosen} title={preset.line} onClick={onChoose} className="h-full">
      <span className="flex h-full flex-col gap-1.5">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-body-sm font-medium text-ink">{preset.name}</span>
          <Lamp on={chosen} />
        </span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption text-ink-3 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <GlobeSimpleIcon size={12} aria-hidden="true" />
            {preset.domains.length}
          </span>
          {apps > 0 ? (
            <span className="inline-flex items-center gap-1">
              <AppWindowIcon size={12} aria-hidden="true" />
              {apps}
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
      toast("Pick a duration first.");
      return;
    }
    setThrown(true);
    const said = await run(startEdits(preset, untilFrom(Date.now(), minutes), why.trim() || `${preset.name}, ${durationWords(minutes)}`), "Locked in.");
    if (said !== "applied") setThrown(false);
  };

  return (
    <div className="flex min-w-0 flex-col">
      <BigClock seconds={minutes * 60} label={`Dialled: ${durationWords(minutes)}`} tone="dialled" />
      <p className="mt-2 max-w-prose text-body text-ink-2">
        {ready ? (
          <>
            {preset.name} for {durationWords(minutes)}, until <b className="font-medium text-ink tabular-nums">{hhmm(now + minutes * 60_000)}</b>.
          </>
        ) : (
          "Pick a duration, then slide to lock."
        )}
        {offline ? " PC is offline; this starts when it reconnects." : ""}
      </p>

      <Panel label="Arming console" className="mt-5">
        <div className="px-5 pt-4 pb-4">
          <h2 id={presetHead} className="mb-2.5 text-label font-medium text-ink">
            Preset
          </h2>
          <div role="radiogroup" aria-labelledby={presetHead} className="-m-1.5 grid auto-cols-[minmax(9.5rem,1fr)] grid-flow-col gap-2.5 overflow-x-auto p-1.5 scrollbar-quiet">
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

        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-6 gap-y-4 border-t border-line px-5 py-4 @max-room/horizon:grid-cols-1">
          <div className="flex flex-col gap-2">
            <h2 className="text-label font-medium text-ink">Duration</h2>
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
            {choice === "custom" ? (
              <p className={cn("text-caption tabular-nums", capped ? "text-accent-text" : "text-ink-3")}>
                {capped ? `Capped at ${String(CAP_HOURS)}h.` : `Up to ${String(CAP_HOURS)}h.`}
              </p>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <h2 className="text-label font-medium text-ink">Goal</h2>
            <Field
              variant="lock"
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
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line bg-wash px-5 py-4">
          <SlideSwitch label="Lockdown" checked={thrown} disabled={busy} onCheckedChange={(next) => void arm(next)}>
            <span className="text-body font-medium text-ink">{thrown ? "Locking…" : "Slide to lock"}</span>
            <span className="text-label text-ink-3 tabular-nums">{ready ? `${preset.name} · ${durationWords(minutes)}` : "Pick a duration"}</span>
          </SlideSwitch>
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-label text-ink-3 @max-room-narrow/horizon:basis-full">
            <CheckIcon size={13} aria-hidden="true" className="shrink-0" />
            You can extend a lock, never shorten it. Your goal shows on the lock screen.
          </p>
        </div>
      </Panel>
    </div>
  );
}

/** How many chips a group shows before it says how many more there are. */
const SHOWN = 8;

function ScopeGroup({ icon, title, count, children }: { icon: ReactNode; title: string; count: number; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line px-5 py-3.5">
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

/** Up to eight chips, then one quiet chip that says how many more. */
function Chips({ label, items, quiet = false, empty }: { label: string; items: readonly { readonly key: string; readonly node: ReactNode }[]; quiet?: boolean; empty: string }) {
  if (items.length === 0) return <p className="text-caption text-ink-3">{empty}</p>;
  const more = items.length - SHOWN;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {items.slice(0, SHOWN).map((item) => (
        <li key={item.key} className="flex min-w-0">
          <Chip quiet={quiet}>{item.node}</Chip>
        </li>
      ))}
      {more > 0 ? (
        <li className="flex">
          <Chip quiet>
            <span className="tabular-nums">+{more} more</span>
          </Chip>
        </li>
      ) : null}
    </ul>
  );
}

/** Exactly what the chosen preset holds: its sites, its Windows apps (only full paths bite), and what stays open. */
export function ScopePreview({ preset }: { preset: Preset | undefined }) {
  if (!preset) return null;
  const paths = preset.processes.filter(isFullPath);
  const names = preset.processes.filter((each) => !isFullPath(each));
  const plain = (words: readonly string[]) => words.map((word) => ({ key: word, node: word }));
  const apps = [
    ...paths.map((path) => ({ key: path, node: <span className="truncate">{path}</span> })),
    ...names.map((name) => ({
      key: name,
      node: (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate">{name}</span>
          <span className="text-ink-3">name only</span>
        </span>
      ),
    })),
  ];
  return (
    <Panel label="Active scope">
      <PanelHead title={preset.name} line={preset.line} trailing={preset.strict ? <Chip>Strict</Chip> : null} />
      <div className="mt-3">
        <ScopeGroup icon={<GlobeSimpleIcon size={14} />} title="Sites" count={preset.domains.length}>
          <Chips label="Blocked sites" items={plain(preset.domains)} empty="No blocked sites." />
        </ScopeGroup>
        <ScopeGroup icon={<AppWindowIcon size={14} />} title="Windows apps" count={preset.processes.length}>
          <Chips label="Blocked apps" items={apps} empty="No blocked apps." />
          {names.length > 0 ? <p className="text-caption text-ink-3">Name-only entries don't block. Use a full .exe path.</p> : null}
        </ScopeGroup>
        <ScopeGroup icon={<SealCheckIcon size={14} />} title="Always open" count={preset.allowUrls.length}>
          <Chips label="Allowed exceptions" items={plain(preset.allowUrls)} quiet empty="No exceptions." />
        </ScopeGroup>
        <p className="flex items-start gap-1.5 border-t border-line px-5 py-3 text-caption text-ink-3">
          <ShieldCheckIcon size={13} aria-hidden="true" className="mt-px shrink-0" />
          {EXACT_PATH_NOTE}
        </p>
      </div>
    </Panel>
  );
}
