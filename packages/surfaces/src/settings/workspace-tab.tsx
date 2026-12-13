import { Button, Dot, Kbd, ResetIcon, SceneryPicker, Switch, toast } from "@liberty/ds";
import { Fragment, useState } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { DEFAULT_DRAWER_WIDTH, ROOM_NAME, useShell } from "../shell/context";
import type { RailRoom } from "../shell/context";
import { usePushNotifications } from "../shell/push";
import { resetWorkspace } from "../shell/settings-api";
import type { PublicLibertySettings, SettingsUpdatePatch } from "../shell/settings-api";
import { useSystemStatus } from "../shell/system";
import { NotificationPrefsRows } from "./notification-prefs";
import { SettingRow, SettingsGroup, SettingsPage } from "./parts";

/** Long enough to read the toast before the page comes back empty. */
const RELOAD_AFTER_MS = 900;

/** The room that wears a header image. Workbenches and Lockdown stay plain. */
const SCENIC: readonly { readonly room: RailRoom; readonly line: string }[] = [
  { room: "today", line: "Header image for Today." },
];

const SHORTCUTS: readonly { readonly keys: readonly string[]; readonly words: string; readonly where?: string }[] = [
  { keys: ["Ctrl", "K"], words: "Search or capture" },
  { keys: ["Ctrl", "L"], words: "Show or hide Liber" },
  { keys: ["Ctrl", "\\"], words: "Collapse the sidebar" },
  { keys: ["Ctrl", ","], words: "Open Settings" },
  { keys: ["J", "K"], words: "Next and previous card", where: "Inbox" },
  { keys: ["1–4"], words: "Grade a drill card", where: "Learn" },
  { keys: ["Esc"], words: "Close an overlay" },
];

function SceneryRow({ room, line }: { room: RailRoom; line: string }) {
  const { sceneryFor, setScenery } = useShell();
  return (
    <SettingRow title={ROOM_NAME[room]} description={line}>
      <SceneryPicker
        aria-label={`Scenery for ${ROOM_NAME[room]}`}
        groups={PICKER_GROUPS}
        value={sceneryFor(room)}
        onValueChange={(id) => {
          setScenery(room, id);
        }}
      />
    </SettingRow>
  );
}

/** One shortcut: what it does on the start side, its keys on the end. */
function ShortcutLine({ keys, words, where }: (typeof SHORTCUTS)[number]) {
  const joiner = keys.length === 2 && keys[0] === "J" ? "/" : "+";
  return (
    <li className="flex min-h-12 items-center justify-between gap-4 py-2.5">
      <span className="min-w-0 text-body-sm text-ink">
        {words}
        {where ? <span className="text-ink-3"> · {where}</span> : null}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="sr-only">{keys.join(joiner === "+" ? " plus " : " or ")}</span>
        {keys.map((key, index) => (
          <Fragment key={key}>
            {index > 0 ? (
              <span aria-hidden="true" className="text-caption text-ink-4">
                {joiner}
              </span>
            ) : null}
            <Kbd aria-hidden="true">{key}</Kbd>
          </Fragment>
        ))}
      </span>
    </li>
  );
}

/** Whether Liberty.exe is beside this server, and whether a lock is enforced by Windows or only timed. */
function DesktopRow() {
  const system = useSystemStatus();
  const lockdown = system?.lockdown;
  const connected = lockdown?.guardConnected === true;
  const enforcing = lockdown?.enforcing === true;
  const title = connected ? "Liberty.exe connected" : "Local timer mode";
  const line = !system
    ? "Checking desktop app…"
    : connected
      ? enforcing
        ? "OS blocking is on. Blocked apps and sites are enforced by Windows."
        : "Locks are timed only. Select Enable Real OS Lockdown (Admin) in the system tray for OS-level blocking."
      : "Locks are timed only. Open Liberty.exe and select Enable Real OS Lockdown (Admin) in the system tray for OS-level blocking.";
  return (
    <SettingRow
      title={title}
      description={line}
      control={
        <span className="inline-flex items-center gap-2 text-label text-ink-2">
          <Dot variant={connected && enforcing ? "positive" : connected ? "accent" : "attention"} />
          {connected && enforcing ? "Blocking" : connected ? "Timed" : "Not running"}
        </span>
      }
    />
  );
}

const PUSH_LINE = {
  checking: "Checking this device…",
  on: "Morning briefs and evening reviews arrive here, even when Liberty is closed.",
  off: "Receive morning briefs and evening reviews here, even when Liberty is closed.",
  denied: "Blocked in this browser. Allow notifications in site settings, then reload.",
  unsupported: "Not supported in this browser. On iPhone, add Liberty to your Home Screen first.",
  insecure: "Open Liberty over HTTPS to enable notifications.",
  unavailable: "Open the installed Liberty app from your server to enable notifications.",
} as const;

/** Phone and browser notifications for this device: a switch, and a test once it's on. */
function NotificationsRow() {
  const { status, busy, enable, disable, test } = usePushNotifications();
  const settable = status === "on" || status === "off";
  const toggle = (next: boolean) => {
    (next ? enable() : disable()).catch(() => {
      toast("Couldn’t change notifications. Try again.");
    });
  };
  return (
    <SettingRow
      title="Notifications on this device"
      description={PUSH_LINE[status]}
      control={
        <>
          {status === "on" ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                test()
                  .then(() => toast("Test sent."))
                  .catch(() => toast("Couldn’t reach the server."));
              }}
            >
              Send test
            </Button>
          ) : null}
          <Switch label="Notifications on this device" checked={status === "on"} disabled={!settable || busy} onCheckedChange={toggle} />
        </>
      }
    />
  );
}

/** Start clean: wipes the workspace on the server after a second, deliberate press. */
function ResetRow() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const wipe = () => {
    setBusy(true);
    resetWorkspace()
      .then(() => {
        toast("Workspace reset. Starting clean.");
        window.setTimeout(() => {
          window.location.reload();
        }, RELOAD_AFTER_MS);
      })
      .catch(() => {
        setBusy(false);
        setConfirming(false);
        toast("Couldn’t reach the server. Nothing was deleted.");
      });
  };
  return (
    <SettingRow
      title="Reset workspace"
      description="Deletes all Spaces, tasks, tracks, cards, chats, and lock records. This can’t be undone."
      control={
        confirming ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger" size="sm" loading={busy} onClick={wipe}>
              Reset workspace
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Reset workspace
          </Button>
        )
      }
    />
  );
}

export interface WorkspaceTabProps {
  readonly settings?: PublicLibertySettings | null;
  readonly saving?: boolean;
  readonly update?: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings>;
}

/** Whether push notifications may include brief headlines or stay fully generic on lock screens. */
function LockScreenPreviewRow({ settings, saving = false, update }: WorkspaceTabProps) {
  const checked = settings?.notifications?.showSensitivePreviews ?? false;
  const disabled = !settings || !update || saving;
  const toggle = (next: boolean) => {
    if (!update) return;
    update({ notifications: { showSensitivePreviews: next } })
      .then(() => toast(next ? "Lock-screen previews enabled." : "Lock-screen previews hidden."))
      .catch(() => {
        toast("Couldn’t save preview preference. Try again.");
      });
  };
  return (
    <SettingRow
      title="Lock-screen previews"
      description="Show brief headlines and details in push notifications. Keep off so private titles stay hidden on your lock screen."
      control={<Switch label="Show previews on lock screen" checked={checked} disabled={disabled} onCheckedChange={toggle} />}
    />
  );
}

/** Workspace: the pictures on the two scenic rooms, how the frame opens, the desktop app, and the keys that matter. */
export function WorkspaceTab({ settings, saving, update }: WorkspaceTabProps = {}) {
  const { sidebarCollapsed, setSidebarCollapsed, drawer, setDrawer, drawerWidth, setDrawerWidth } = useShell();

  return (
    <SettingsPage title="Workspace" line="Scenery, layout, notifications, desktop app, and shortcuts.">
      <SettingsGroup title="Scenery">
        {SCENIC.map((each) => (
          <SceneryRow key={each.room} room={each.room} line={each.line} />
        ))}
      </SettingsGroup>

      <SettingsGroup title="Layout">
        <SettingRow
          title="Collapsed sidebar"
          description="Icons only."
          control={<Switch label="Collapsed sidebar" checked={sidebarCollapsed} onCheckedChange={setSidebarCollapsed} />}
        />
        <SettingRow
          title="Liber panel"
          description="Keep Liber open beside the room."
          control={<Switch label="Show Liber panel" checked={drawer} onCheckedChange={setDrawer} />}
        />
        <SettingRow
          title="Panel width"
          description="Drag the edge to resize, or double-click to reset."
          control={
            <>
              <span className="inline-flex items-baseline gap-1 text-label">
                <span className="text-ink tabular-nums">{drawerWidth}</span>
                <span className="text-ink-3">px</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                icon={<ResetIcon />}
                disabled={drawerWidth === DEFAULT_DRAWER_WIDTH}
                onClick={() => {
                  setDrawerWidth(DEFAULT_DRAWER_WIDTH);
                }}
              >
                Reset
              </Button>
            </>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Notifications">
        <NotificationsRow />
        <LockScreenPreviewRow settings={settings} saving={saving} update={update} />
        <NotificationPrefsRows />
      </SettingsGroup>

      <SettingsGroup title="Desktop app and OS lockdown">
        <DesktopRow />
      </SettingsGroup>

      <SettingsGroup title="Shortcuts">
        <ul aria-label="Keyboard shortcuts" className="divide-y divide-line">
          {SHORTCUTS.map((shortcut) => (
            <ShortcutLine key={shortcut.words} {...shortcut} />
          ))}
        </ul>
      </SettingsGroup>

      <SettingsGroup title="Start clean">
        <ResetRow />
      </SettingsGroup>
    </SettingsPage>
  );
}
