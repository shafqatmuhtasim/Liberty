import { useLockdownStatus } from "@liberty/client";
import { Dot, Pill, TabPanel, Tabs } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import { CalendarCheckIcon, ChartLineUpIcon, ListChecksIcon, LockSimpleIcon, PlugsIcon } from "@phosphor-icons/react";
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
import { presetsFrom } from "./presets";
import { SchedulesTab } from "./schedules";

type LockdownTab = "control" | "presets" | "schedules" | "history";

const TABS_ID = "lockdown";
const TAB_KEY = "liberty.lockdown.tab";
const TAB_NAME: Readonly<Record<LockdownTab, string>> = {
  control: "Control",
  presets: "Blocklists & Presets",
  schedules: "Schedules",
  history: "History & Stats",
};
const isLockdownTab = (id: string | null): id is LockdownTab => id === "control" || id === "presets" || id === "schedules" || id === "history";

/** The tab you were on, kept on this device between visits. */
function useLockdownTab(): [LockdownTab, (tab: LockdownTab) => void] {
  const [tab, setTab] = useState<LockdownTab>(() => {
    try {
      const saved = window.localStorage.getItem(TAB_KEY);
      return isLockdownTab(saved) ? saved : "control";
    } catch {
      return "control";
    }
  });
  const choose = (next: LockdownTab) => {
    setTab(next);
    try {
      window.localStorage.setItem(TAB_KEY, next);
    } catch {
      // A remembered tab is a convenience; the room works without it.
    }
  };
  return [tab, choose];
}

/** Who is holding the line: the guard on your PC, the server's stand-in while developing, or nobody because the PC is away. */
function GuardPill({ offline, system }: { offline: boolean; system: SystemStatus | null }) {
  if (offline) {
    return (
      <Pill variant="glass" leading={<PlugsIcon size={14} />}>
        <span className="text-ink-2">PC offline</span>
      </Pill>
    );
  }
  if (system === null) return null;
  const { mode, guardConnected, guardDevice } = system.lockdown;
  if (mode === "simulate") {
    return (
      <Pill variant="glass" leading={<Dot variant="accent" />}>
        <span className="text-ink-2">Simulated (dev)</span>
      </Pill>
    );
  }
  return (
    <Pill variant="glass" leading={<Dot variant={guardConnected ? "positive" : "attention"} />}>
      <span className="text-ink-2">
        {guardConnected ? "PC Guard connected" : "PC Guard away"}
        {guardConnected && guardDevice ? <span className="text-ink-3"> · {guardDevice}</span> : null}
      </span>
    </Pill>
  );
}

/**
 * Lockdown: the same room after dark, always on the night ridge. Control arms a preset with a breaker, or shows the
 * curtain and its one clock once thrown. Blocklists & Presets edits what each preset holds, Schedules keeps the weekly
 * windows, and History & Stats reads the ledger and the guard's health.
 */
export function LockdownRoom() {
  const { setViewContext } = useShell();
  const status = useLockdownStatus();
  const system = useSystemStatus();
  const { config, loading, save } = useLockdownConfig();
  const now = useNow(1000);
  const [tab, setTab] = useLockdownTab();
  const [presetId, setPresetId] = useState<string | null>(null);

  const offline = status === "pc_offline";
  const lock = offline ? null : status.lock;
  const locked = lock?.state === "locked" ? lock : null;
  const presets = presetsFrom(config);
  const preset = presets.find((each) => each.id === presetId) ?? presets[0];
  const schedulesOn = (config?.schedules ?? []).filter((schedule) => schedule.enabled).length;
  const sessions = (config?.history ?? []).filter((entry) => entry.outcome !== "extended").length;

  useEffect(() => {
    setViewContext({ tab: TAB_NAME[tab] });
  }, [setViewContext, tab]);

  const items: TabItem[] = [
    { id: "control", label: TAB_NAME.control, icon: <LockSimpleIcon />, dot: locked !== null, dotLabel: "Locked in" },
    { id: "presets", label: TAB_NAME.presets, icon: <ListChecksIcon />, count: presets.length },
    { id: "schedules", label: TAB_NAME.schedules, icon: <CalendarCheckIcon />, count: schedulesOn },
    { id: "history", label: TAB_NAME.history, icon: <ChartLineUpIcon />, count: sessions },
  ];

  return (
    <section aria-label="Lockdown" className="relative mx-auto flex min-h-full w-full max-w-room flex-col px-12 pb-9 @max-room-narrow/horizon:px-5 max-sheet:pb-56">
      <div className="flex h-14 items-center gap-2.5">
        <Pill variant="glass" leading={<LockSimpleIcon size={15} weight={locked ? "fill" : "regular"} />}>
          <h1 className="font-medium text-ink">Lockdown</h1>
        </Pill>
        <span className="flex-1" />
        <GuardPill offline={offline} system={system} />
        <SyncPill variant="glass" />
      </div>

      <Tabs
        id={TABS_ID}
        label="Lockdown sections"
        items={items}
        value={tab}
        onValueChange={(id) => {
          if (isLockdownTab(id)) setTab(id);
        }}
        className="mt-3"
        trailing={
          <span className="flex items-center gap-2 text-caption text-ink-3 @max-room-narrow/horizon:hidden">
            <Lamp on={locked !== null} />
            {locked ? "Locked in" : offline ? "PC offline" : "Open"}
          </span>
        }
      />

      <TabPanel tabs={TABS_ID} value={tab}>
        <div key={tab} className="arrive pt-7">
          {tab === "control" ? (
            locked ? (
              <FocusCurtain lock={locked} now={now} gauntlet={offline ? null : status.gauntlet} presets={presets} />
            ) : (
              <>
                <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
                  <Lamp on={false} />
                  Open
                  <Sep />
                  <span className="text-ink-2">{offline ? "Your PC is offline. Locks queue until it’s back." : "Nothing is locked"}</span>
                </p>
                <div className="mt-6 grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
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
                  <div className="flex min-w-0 flex-col gap-7">
                    <ScopePreview preset={preset} />
                    <GauntletPreview />
                  </div>
                </div>
              </>
            )
          ) : tab === "presets" ? (
            <PresetsTab config={config} loading={loading} save={save} />
          ) : tab === "schedules" ? (
            <SchedulesTab config={config} presets={presets} now={now} locked={locked !== null} save={save} />
          ) : (
            <HistoryTab config={config} presets={presets} status={status} system={system} now={now} />
          )}
        </div>
      </TabPanel>
    </section>
  );
}
