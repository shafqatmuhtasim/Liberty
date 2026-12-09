import { Button, Monogram, TabPanel } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import { ArrowClockwiseIcon, BrainIcon, CloudSlashIcon, KeyboardIcon, UserFocusIcon } from "@phosphor-icons/react";
import { useEffect } from "react";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import type { SettingsTab } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Empty } from "../shell/parts";
import { useLibertySettings } from "../shell/settings-api";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { AiBrainTab } from "./ai-brain-tab";
import { SettingsSkeleton } from "./parts";
import { PersonaTab } from "./persona-tab";
import { WorkspaceTab } from "./workspace-tab";

const TABS_ID = "settings";

const TABS: readonly (TabItem & { readonly id: SettingsTab; readonly subtitle: string })[] = [
  { id: "brain", label: "AI Brain & Providers", icon: <BrainIcon />, subtitle: "Which models Liber thinks with, and whether they answer." },
  { id: "persona", label: "Liber Persona & Prompt", icon: <UserFocusIcon />, subtitle: "Who Liber is talking to, how it sounds, and how it acts in each room." },
  { id: "workspace", label: "Workspace & Shortcuts", icon: <KeyboardIcon />, subtitle: "Scenery, the frame around your rooms, and every key that matters." },
];

const isSettingsTab = (id: string): id is SettingsTab => TABS.some((tab) => tab.id === id);

/** The open tab's contents, or a calm state while the server's half of Settings loads or can't be reached. */
function TabBody({ tab, state }: { tab: SettingsTab; state: ReturnType<typeof useLibertySettings> }) {
  const { settings, loading, saving, error, reload, update } = state;
  if (tab === "workspace") return <WorkspaceTab />;
  if (settings === null) {
    if (loading) return <SettingsSkeleton />;
    return (
      <Empty icon={<CloudSlashIcon />} title="Settings aren’t reachable" line={error ?? "Liberty’s server didn’t answer. Your rooms still work here and sync when it’s back."}>
        <Button
          variant="secondary"
          size="sm"
          icon={<ArrowClockwiseIcon />}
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
 * Settings: a plain workbench with three tabs. AI Brain & Providers shows the live chain, times a test and sets up
 * each provider; Liber Persona & Prompt sets the voice, the rules and each room's behaviour; Workspace & Shortcuts
 * picks the two scenic rooms' pictures, the frame's layout, and lists the keys. The tab you were on is kept.
 */
export function SettingsRoom() {
  const { settingsTab, openSettings, setViewContext } = useShell();
  // Loaded once for the room, so moving between tabs never flashes a loading state.
  const state = useLibertySettings();
  const tab = TABS.find((each) => each.id === settingsTab) ?? TABS[0];

  // Liber always knows which part of Settings is open.
  useEffect(() => {
    setViewContext({ tab: tab?.label ?? null });
  }, [setViewContext, tab]);

  return (
    <Workbench>
      <WorkbenchHeader
        title="Settings"
        leading={
          <Monogram size="md" current>
            <RoomIcon room="settings" size={20} />
          </Monogram>
        }
        subtitle={tab?.subtitle}
        actions={<SyncPill />}
        tabs={{
          id: TABS_ID,
          label: "Settings sections",
          items: TABS,
          value: settingsTab,
          onValueChange: (id) => {
            if (isSettingsTab(id)) openSettings(id);
          },
        }}
      />
      <WorkbenchBody>
        <TabPanel tabs={TABS_ID} value={settingsTab}>
          <div key={settingsTab} className="arrive">
            <TabBody tab={settingsTab} state={state} />
          </div>
        </TabPanel>
      </WorkbenchBody>
    </Workbench>
  );
}
