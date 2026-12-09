import { Button, Kbd, SceneryPicker, Switch } from "@liberty/ds";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { Fragment } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { DEFAULT_DRAWER_WIDTH, ROOM_NAME, useShell } from "../shell/context";
import type { RailRoom } from "../shell/context";
import { SettingRow, SettingsGroup, SettingsPage } from "./parts";

/** The two rooms that keep a picture across the top. The workbenches stay plain. */
const SCENIC: readonly { readonly room: RailRoom; readonly line: string }[] = [
  { room: "today", line: "The banner over your day." },
  { room: "lockdown", line: "The night behind a focus session." },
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
    <li className="flex min-h-12 items-center justify-between gap-4 px-5 py-2.5">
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

/** Workspace: the pictures on the two scenic rooms, how the frame opens, and the keys that matter. */
export function WorkspaceTab() {
  const { sidebarCollapsed, setSidebarCollapsed, drawer, setDrawer, drawerWidth, setDrawerWidth } = useShell();

  return (
    <SettingsPage title="Workspace" line="Scenery, layout and keyboard shortcuts.">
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
          description="Drag the panel's edge to resize. Double-click it to reset."
          control={
            <>
              <span className="inline-flex items-baseline gap-1 text-label">
                <span className="font-medium text-ink tabular-nums">{drawerWidth}</span>
                <span className="text-ink-3">px</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                icon={<ArrowCounterClockwiseIcon />}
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

      <SettingsGroup title="Shortcuts">
        <ul aria-label="Keyboard shortcuts" className="divide-y divide-line">
          {SHORTCUTS.map((shortcut) => (
            <ShortcutLine key={shortcut.words} {...shortcut} />
          ))}
        </ul>
      </SettingsGroup>
    </SettingsPage>
  );
}
