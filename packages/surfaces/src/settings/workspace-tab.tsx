import { Button, Card, Kbd, SceneryPicker, Switch } from "@liberty/ds";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { Fragment } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { DEFAULT_DRAWER_WIDTH, ROOM_NAME, useShell } from "../shell/context";
import type { RailRoom } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { WorkbenchSection } from "../shell/workbench";
import { SettingRow, SettingsCard } from "./parts";

/** The two rooms that keep a picture across the top. The workbenches stay plain. */
const SCENIC: readonly { readonly room: RailRoom; readonly line: string }[] = [
  { room: "today", line: "Today header" },
  { room: "lockdown", line: "Lockdown backdrop" },
];

const SHORTCUTS: readonly { readonly keys: readonly string[]; readonly words: string; readonly where?: string }[] = [
  { keys: ["Ctrl", "K"], words: "Search or quick capture" },
  { keys: ["Ctrl", "L"], words: "Toggle Liber" },
  { keys: ["Ctrl", "\\"], words: "Toggle sidebar" },
  { keys: ["Ctrl", ","], words: "Open Settings" },
  { keys: ["1–4"], words: "Grade drill card", where: "Learn" },
  { keys: ["Esc"], words: "Close overlay" },
];

function SceneryCard({ room, line }: { room: RailRoom; line: string }) {
  const { sceneryFor, setScenery } = useShell();
  return (
    <Card padding="none" className="flex min-w-0 flex-col">
      <div className="flex items-center gap-2.5 px-5 pt-4.5 pb-3">
        <span aria-hidden="true" className="grid size-7 place-items-center rounded-xs bg-sunken text-ink-2 shadow-hairline">
          <RoomIcon room={room} size={15} />
        </span>
        <div className="min-w-0">
          <h3 className="text-body-sm font-medium text-ink">{ROOM_NAME[room]}</h3>
          <p className="text-caption text-ink-3">{line}</p>
        </div>
      </div>
      <div className="px-3 pb-3">
        <SceneryPicker
          aria-label={`Scenery for ${ROOM_NAME[room]}`}
          groups={PICKER_GROUPS}
          value={sceneryFor(room)}
          onValueChange={(id) => {
            setScenery(room, id);
          }}
        />
      </div>
    </Card>
  );
}

/** One shortcut as a line of the instrument table: what it does on the start side, its keys on the end. */
function ShortcutLine({ keys, words, where }: (typeof SHORTCUTS)[number]) {
  return (
    <li className="flex min-h-12 items-center justify-between gap-4 px-5 py-2.5">
      <span className="min-w-0 text-body-sm text-ink">
        {words}
        {where ? <span className="text-ink-3"> · {where}</span> : null}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="sr-only">{keys.join(" plus ")}</span>
        {keys.map((key, index) => (
          <Fragment key={key}>
            {index > 0 ? (
              <span aria-hidden="true" className="text-caption text-ink-3">
                +
              </span>
            ) : null}
            <Kbd aria-hidden="true">{key}</Kbd>
          </Fragment>
        ))}
      </span>
    </li>
  );
}

/** Workspace and shortcuts: the pictures on the two scenic rooms, how the frame opens, and every key that matters. */
export function WorkspaceTab() {
  const { sidebarCollapsed, setSidebarCollapsed, drawer, setDrawer, drawerWidth, setDrawerWidth } = useShell();
  const half = Math.ceil(SHORTCUTS.length / 2);

  return (
    <div className="flex flex-col gap-10">
      <WorkbenchSection title="Scenery">
        <div className="grid grid-cols-2 gap-4 @max-split/horizon:grid-cols-1">
          {SCENIC.map((each) => (
            <SceneryCard key={each.room} room={each.room} line={each.line} />
          ))}
        </div>
      </WorkbenchSection>

      <WorkbenchSection title="Layout">
        <SettingsCard>
          <SettingRow
            title="Collapsed sidebar"
            description="Show icons only (Ctrl \)."
            control={<Switch label="Collapsed sidebar" checked={sidebarCollapsed} onCheckedChange={setSidebarCollapsed} />}
          />
          <SettingRow
            title="Show Liber panel"
            description="Keep Liber open beside the current room (Ctrl L)."
            control={<Switch label="Show Liber panel" checked={drawer} onCheckedChange={setDrawer} />}
          />
          <SettingRow
            title="Liber panel width"
            description="Drag the left edge to resize, or double-click to reset."
            control={
              <>
                <span className="inline-flex h-8 items-baseline gap-1 rounded-full bg-sunken px-3 pt-1.5 text-label shadow-hairline">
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
        </SettingsCard>
      </WorkbenchSection>

      <WorkbenchSection title="Shortcuts">
        <Card padding="none" clip className="grid grid-cols-2 @max-split/horizon:grid-cols-1">
          <ul className="divide-y divide-line">
            {SHORTCUTS.slice(0, half).map((shortcut) => (
              <ShortcutLine key={shortcut.words} {...shortcut} />
            ))}
          </ul>
          <ul className="divide-y divide-line shadow-flush @max-split/horizon:shadow-rule">
            {SHORTCUTS.slice(half).map((shortcut) => (
              <ShortcutLine key={shortcut.words} {...shortcut} />
            ))}
          </ul>
        </Card>
      </WorkbenchSection>
    </div>
  );
}
