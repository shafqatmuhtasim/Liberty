import { Button, DocIcon, LayersIcon, NavItem, PlugIcon, RefreshIcon, Segmented, SlidersIcon, SparkIcon } from "@liberty/ds";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { SyncPill } from "../shell/chrome";
import { ConnectorsTab } from "../shell/connectors";
import { useSignals } from "../shell/signals";
import { useShell } from "../shell/context";
import type { SettingsTab } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Empty } from "../shell/parts";
import { useLibertySettings } from "../shell/settings-api";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { AiBrainTab } from "./ai-brain-tab";
import { MemoriesTab } from "./memories-tab";
import { SettingsSkeleton } from "./parts";
import { PersonaTab } from "./persona-tab";
import { SearchSettingsSection } from "./search-settings";
import { WorkspaceTab } from "./workspace-tab";

const SECTIONS: readonly { readonly id: SettingsTab; readonly label: string; readonly icon: ReactNode }[] = [
  { id: "brain", label: "Models", icon: <SparkIcon size={16} /> },
  { id: "persona", label: "Persona", icon: <SlidersIcon size={16} /> },
  { id: "memories", label: "Memories", icon: <DocIcon size={16} /> },
  { id: "connectors", label: "Connectors", icon: <PlugIcon size={16} /> },
  { id: "workspace", label: "Workspace", icon: <LayersIcon size={16} /> },
];

const isSettingsTab = (id: string): id is SettingsTab => SECTIONS.some((section) => section.id === id);

function ConnectorSettings({ state }: { state: ReturnType<typeof useLibertySettings> }) {
  const signals = useSignals();
  return (
    <div className="flex flex-col gap-9">
      <ConnectorsTab signals={signals} />
      <SearchSettingsSection settings={state.settings} saving={state.saving} update={state.update} />
    </div>
  );
}

/** The open section, or a calm state while the server's half of Settings loads or can't be reached. */
function SectionBody({ tab, state }: { tab: SettingsTab; state: ReturnType<typeof useLibertySettings> }) {
  const { settings, loading, saving, error, reload, update } = state;
  if (tab === "workspace") return <WorkspaceTab settings={settings} saving={saving} update={update} />;
  if (tab === "connectors") return <ConnectorSettings state={state} />;
  // The saved list is the live notes, so Memories opens at once; only its auto-save switch waits for the server.
  if (tab === "memories") return <MemoriesTab settings={settings} saving={saving} update={update} />;
  if (settings === null) {
    if (loading) return <SettingsSkeleton />;
    return (
      <Empty title="Server unreachable" line={error ?? "Couldn’t load settings. Local changes sync when the server is back."}>
        <Button
          variant="secondary"
          size="sm"
          icon={<RefreshIcon />}
          onClick={() => {
            void reload();
          }}
        >
          Try again
        </Button>
      </Empty>
    );
  }
  return tab === "brain" ? <AiBrainTab settings={settings} saving={saving} update={update} /> : <PersonaTab settings={settings} saving={saving} update={update} />;
}

/**
 * Settings as one sheet: a narrow column of four places on the start side, its icons on the header's leading edge,
 * and the open one on a calm reading measure beside it. Under the split width the column folds into a segmented switch over the page. Ctrl+, and Spotlight
 * open a place through the shell, so the choice here is the shell's own.
 */
export function SettingsRoom() {
  const { settingsTab, openSettings, setViewContext, innerSidebarOpen } = useShell();
  // Loaded once for the room, so moving between places never flashes a loading state.
  const state = useLibertySettings();
  const section = SECTIONS.find((each) => each.id === settingsTab) ?? SECTIONS[0];

  useEffect(() => {
    setViewContext({ tab: section?.label ?? null });
  }, [setViewContext, section]);

  return (
    <Workbench>
      <WorkbenchHeader
        title="Settings"
        icon={<RoomIcon room="settings" />}
        actions={<SyncPill />}
      />
      <WorkbenchBody>
        <div className={innerSidebarOpen ? "grid grid-cols-[12.25rem_minmax(0,44rem)] gap-x-12 @max-split/horizon:grid-cols-1 @max-split/horizon:gap-y-7" : "mx-auto max-w-176"}>
          {innerSidebarOpen ? (
            <nav aria-label="Settings" className="sticky top-20 -ms-2.5 flex flex-col gap-0.5 self-start @max-split/horizon:hidden">
              {SECTIONS.map((each) => (
                <NavItem
                  key={each.id}
                  label={each.label}
                  icon={each.icon}
                  current={each.id === settingsTab}
                  onClick={() => {
                    openSettings(each.id);
                  }}
                />
              ))}
            </nav>
          ) : null}
          <div className="hidden max-w-full overflow-x-auto pb-0.5 scrollbar-quiet @max-split/horizon:block">
            <Segmented
              label="Settings section"
              value={settingsTab}
              options={SECTIONS.map((each) => ({ value: each.id, label: each.label }))}
              onValueChange={(id) => {
                if (isSettingsTab(id)) openSettings(id);
              }}
              className="max-w-none"
            />
          </div>
          <div key={settingsTab} className="arrive min-w-0 pt-1">
            <SectionBody tab={settingsTab} state={state} />
          </div>
        </div>
      </WorkbenchBody>
    </Workbench>
  );
}
