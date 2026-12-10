import { useLockdownStatus } from "@liberty/client";
import { ArrowLeftIcon, Button, Dot, LockdownIcon, Pill, PlugIcon } from "@liberty/ds";
import { useEffect, useState } from "react";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Sep } from "../shell/parts";
import { useLockdownConfig } from "../shell/settings-api";
import { useSystemStatus } from "../shell/system";
import type { SystemStatus } from "../shell/system";
import { useNow } from "../shell/time";
import { ArmingConsole, ScopePreview } from "./arming-console";
import { FocusCurtain } from "./focus-curtain";
import { GauntletPreview } from "./gauntlet-preview";
import { HistoryTab } from "./history";
import { Lamp } from "./instrument";
import { PresetsTab } from "./preset-editor";
import { presetsFrom } from "../shell/lock-presets";
import { SchedulesTab } from "./schedules";

type LockdownView = "control" | "presets" | "schedules" | "history";

const VIEW_NAME: Readonly<Record<LockdownView, string>> = {
  control: "Control",
  presets: "Presets",
  schedules: "Schedules",
  history: "History",
};

const PAGES: readonly Exclude<LockdownView, "control">[] = ["presets", "schedules", "history"];

const ADMIN_HINT = "Enable the Admin guard in the tray for OS blocking.";

/** How Lockdown holds: the OS blocks for it, the guard only rehearses (dry-run), or a timer on this side alone. */
function holdLine({ enforcing = false, guardConnected }: SystemStatus["lockdown"]): string {
  if (enforcing) return "OS blocking";
  return guardConnected ? "Dry-run" : "Local timer";
}

/** Who is holding the line: the guard enforcing on your PC, the guard in dry-run, the server's stand-in, or nobody because the PC is away. */
function GuardPill({ offline, system }: { offline: boolean; system: SystemStatus | null }) {
  if (offline) {
    return (
      <Pill variant="glass" leading={<PlugIcon size={15} />}>
        <span className="text-ink-2">PC offline</span>
      </Pill>
    );
  }
  if (system === null) return null;
  const { mode, guardConnected, guardDevice, enforcing = false } = system.lockdown;
  if (enforcing) {
    return (
      <Pill variant="glass" leading={<Dot variant="positive" />} {...(guardDevice ? { title: guardDevice } : {})}>
        <span className="text-ink-2">Enforcing</span>
      </Pill>
    );
  }
  if (guardConnected) {
    return (
      <Pill variant="glass" leading={<span aria-hidden="true" className="inline-block size-1.75 shrink-0 rounded-full bg-ink-3" />} title={ADMIN_HINT}>
        <span className="text-ink-2">Dry-run</span>
      </Pill>
    );
  }
  if (mode === "simulate") {
    return (
      <Pill variant="glass" leading={<Dot variant="accent" />}>
        <span className="text-ink-2">Simulated</span>
      </Pill>
    );
  }
  return (
    <Pill variant="glass" leading={<Dot variant="attention" />}>
      <span className="text-ink-2">Guard offline</span>
    </Pill>
  );
}

/**
 * Lockdown: the same room after dark, always on the night ridge. The console is the room: a clock, a preset, how
 * long and why, and the breaker, with what goes dark beside it; once thrown it gives way to the curtain and its one
 * clock. Presets, Schedules and History are pages of their own from the top bar, each with a way back.
 */
export function LockdownRoom() {
  const { setViewContext } = useShell();
  const status = useLockdownStatus();
  const system = useSystemStatus();
  const { config, loading, save } = useLockdownConfig();
  const now = useNow(1000);
  const [view, setView] = useState<LockdownView>("control");
  const [presetId, setPresetId] = useState<string | null>(null);

  const offline = status === "pc_offline";
  const lock = offline ? null : status.lock;
  const locked = lock?.state === "locked" ? lock : null;
  const presets = presetsFrom(config);
  const preset = presets.find((each) => each.id === presetId) ?? presets[0];

  useEffect(() => {
    setViewContext({ tab: VIEW_NAME[view] });
  }, [setViewContext, view]);

  const back = () => {
    setView("control");
  };

  return (
    <section aria-label="Lockdown" className="relative mx-auto flex min-h-full w-full max-w-room flex-col px-12 pb-9 @max-room-narrow/horizon:px-5 max-sheet:pb-56">
      <div className="flex h-14 shrink-0 items-center gap-2.5">
        <Pill variant="glass" leading={<LockdownIcon size={15} filled={locked !== null} />}>
          <h1 className="font-medium text-ink">Lockdown</h1>
        </Pill>
        <span className="flex min-w-0 items-center gap-2 ps-1.5 text-caption text-ink-3 @max-room-narrow/horizon:hidden">
          <Lamp on={locked !== null} />
          <span className="shrink-0">{locked ? "Locked in" : offline ? "PC offline" : "Open"}</span>
          {system && !offline ? (
            <>
              <Sep />
              <span className="min-w-0 truncate" {...(system.lockdown.enforcing ? {} : { title: ADMIN_HINT })}>
                {holdLine(system.lockdown)}
              </span>
            </>
          ) : null}
        </span>
        <span className="flex-1" />
        <nav aria-label="Lockdown pages" className="flex items-center gap-0.5 @max-room-narrow/horizon:hidden">
          {PAGES.map((page) => (
            <Button
              key={page}
              variant="quiet"
              size="sm"
              aria-current={view === page ? "page" : undefined}
              onClick={() => {
                setView(view === page ? "control" : page);
              }}
            >
              <span className={view === page ? "text-lock-ink" : undefined}>{VIEW_NAME[page]}</span>
            </Button>
          ))}
        </nav>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-line @max-room-narrow/horizon:hidden" />
        <GuardPill offline={offline} system={system} />
        <SyncPill variant="glass" />
      </div>

      {view === "control" ? (
        <div key="control" className="arrive pt-4">
          {locked ? (
            <FocusCurtain lock={locked} now={now} gauntlet={offline ? null : status.gauntlet} presets={presets} />
          ) : (
            <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-x-8 gap-y-7 @max-split/horizon:grid-cols-1">
              <ArmingConsole
                key={config ? "saved" : "built-in"}
                now={now}
                offline={offline}
                presets={presets}
                preset={preset}
                onPreset={(next) => {
                  setPresetId(next.id);
                }}
              />
              <div className="flex min-w-0 flex-col gap-4 pt-1">
                <ScopePreview preset={preset} />
                <GauntletPreview />
              </div>
            </div>
          )}
          <nav aria-label="Lockdown pages" className="mt-8 hidden items-center gap-1 @max-room-narrow/horizon:flex">
            {PAGES.map((page) => (
              <Button
                key={page}
                variant="quiet"
                size="sm"
                onClick={() => {
                  setView(page);
                }}
              >
                {VIEW_NAME[page]}
              </Button>
            ))}
          </nav>
        </div>
      ) : (
        <div key={view} className="arrive flex flex-col gap-5 pt-4">
          <p className="flex items-center gap-2">
            <Button variant="quiet" size="sm" icon={<ArrowLeftIcon />} onClick={back} className="-ms-3">
              Back to Lockdown
            </Button>
            <Sep />
            <span className="text-label font-medium text-ink">{VIEW_NAME[view]}</span>
          </p>
          {view === "presets" ? (
            <PresetsTab config={config} loading={loading} save={save} />
          ) : view === "schedules" ? (
            <SchedulesTab config={config} presets={presets} now={now} locked={locked !== null} save={save} />
          ) : (
            <HistoryTab config={config} presets={presets} status={status} system={system} now={now} />
          )}
        </div>
      )}
    </section>
  );
}
