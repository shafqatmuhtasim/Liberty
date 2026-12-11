import { useLockdownStatus } from "@liberty/client";
import { useEffect, useState } from "react";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { useLockdownConfig } from "../shell/settings-api";
import { useSystemStatus } from "../shell/system";
import type { SystemStatus } from "../shell/system";
import { useNow } from "../shell/time";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { ArmingConsole, ScopePreview } from "./arming-console";
import { FocusCurtain } from "./focus-curtain";
import { GauntletPreview } from "./gauntlet-preview";
import { HistoryTab } from "./history";
import { PresetsTab } from "./preset-editor";
import { presetsFrom } from "../shell/lock-presets";
import { SchedulesTab } from "./schedules";

type LockdownView = "control" | "presets" | "schedules" | "history";

const VIEWS: readonly { readonly id: LockdownView; readonly label: string }[] = [
  { id: "control", label: "Control" },
  { id: "presets", label: "Presets" },
  { id: "schedules", label: "Schedules" },
  { id: "history", label: "History" },
];

const VIEW_NAME: Readonly<Record<LockdownView, string>> = {
  control: "Control",
  presets: "Presets",
  schedules: "Schedules",
  history: "History",
};

const isView = (id: string): id is LockdownView => VIEWS.some((view) => view.id === id);

const ADMIN_HINT = "Enable the Admin guard in the tray for OS blocking.";

/** Who is holding the line: the guard enforcing on your PC, the guard in dry-run, or a timer on this side alone. */
function holdLine({ enforcing = false, guardConnected }: SystemStatus["lockdown"]): string {
  if (enforcing) return "Enforcing";
  return guardConnected ? "Dry-run" : "Local timer";
}

/**
 * Lockdown: the same workbench as every other room, on the flat obsidian ground. The console is the room: a clock, a
 * preset, how long and why, and the breaker, with what goes dark beside it; once thrown it gives way to the curtain
 * and its one clock. Presets, Schedules and History are tabs beside Control.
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

  const state = locked ? "Locked in" : offline ? "PC offline" : "Open";
  const hold = system && !offline ? holdLine(system.lockdown) : null;
  const meta = hold ? `${state} · ${hold}` : state;

  return (
    <Workbench>
      <WorkbenchHeader
        title="Lockdown"
        icon={<RoomIcon room="lockdown" filled={locked !== null} />}
        meta={<span {...(system && !system.lockdown.enforcing ? { title: ADMIN_HINT } : {})}>{meta}</span>}
        actions={<SyncPill />}
        tabs={{
          label: "Lockdown pages",
          items: VIEWS.map((each) => ({ id: each.id, label: each.label })),
          value: view,
          onValueChange: (id) => {
            if (isView(id)) setView(id);
          },
        }}
      />
      <WorkbenchBody>
        <div className="mx-auto flex w-full max-w-6xl flex-col">
          {view === "control" ? (
            <div key="control" className="arrive flex flex-1 flex-col">
              {locked ? (
                <FocusCurtain lock={locked} now={now} gauntlet={offline ? null : status.gauntlet} presets={presets} />
              ) : (
                <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start gap-x-14 gap-y-10 @max-split/horizon:grid-cols-1">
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
                  <div className="flex min-w-0 flex-col gap-8">
                    <ScopePreview preset={preset} />
                    <GauntletPreview />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div key={view} className="arrive">
              {view === "presets" ? (
                <PresetsTab config={config} loading={loading} save={save} />
              ) : view === "schedules" ? (
                <SchedulesTab config={config} presets={presets} now={now} locked={locked !== null} save={save} />
              ) : (
                <HistoryTab config={config} presets={presets} status={status} system={system} now={now} />
              )}
            </div>
          )}
        </div>
      </WorkbenchBody>
    </Workbench>
  );
}
