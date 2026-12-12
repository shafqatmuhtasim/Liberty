import { useLockdownStatus } from "@liberty/client";
import { Button, Toaster, TooltipProvider, cn, useSheet, useVisibleViewport } from "@liberty/ds";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { InboxRoom } from "./inbox/inbox-room";
import { LearnRoom } from "./learn/learn-room";
import { LockdownRoom } from "./lockdown/lockdown-room";
import {
  OperatorDecisionFeed,
  OperatorDecisionPart,
  OperatorFeed,
  OperatorJobReceipt,
  OperatorPanel,
  OperatorRuntime,
  OperatorSkillDraftPart,
  OperatorSplitContent,
  registerAutoOpenJob,
  submitDelegation,
  useOperatorCounts,
} from "./liber/operator-panel";
import { warmScenery } from "./scenery/images";
import { SettingsRoom } from "./settings/settings-room";
import { LiberCompanion } from "./shell/companion";
import { MIN_DRAWER_WIDTH, ROOM_NAME, ShellProvider, useShell } from "./shell/context";
import { LiberRoom } from "./shell/liber-room";
import { ModuleRegistryProvider } from "./shell/modules";
import type { ModuleBlockRegistry } from "./shell/modules";
import { OperatorSlotsProvider } from "./shell/operator-slots";
import type { OperatorSlots } from "./shell/operator-slots";
import { Empty, RoomBody } from "./shell/parts";
import { PhoneDock } from "./shell/phone-dock";
import { useLiberPresence } from "./shell/presence";
import { Sidebar } from "./shell/sidebar";
import { SplitProvider } from "./shell/split-context";
import { Spotlight } from "./shell/spotlight";
import { SpacesRoom } from "./spaces/spaces-room";
import { TodayRoom } from "./today/today-room";

/** A room the domain names but this build does not open yet. It says so, and points somewhere that is open. */
export function NotYetRoom() {
  const { go } = useShell();
  return (
    <RoomBody>
      <Empty title="Not open yet" line="This room comes in a later build. Everything you need today is on the rail.">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            go("today");
          }}
        >
          Go to Today
        </Button>
      </Empty>
    </RoomBody>
  );
}

function RoomScreen() {
  const { room } = useShell();
  switch (room) {
    case "today":
      return <TodayRoom />;
    case "space":
      return <SpacesRoom />;
    case "learn":
      return <LearnRoom />;
    case "inbox":
      return <InboxRoom />;
    case "lockdown":
      return <LockdownRoom />;
    case "settings":
      return <SettingsRoom />;
    case "liber":
      return <LiberRoom />;
  }
}

function Screen() {
  const { room, spaceId, drawer, drawerWidth, stream } = useShell();
  const phone = useSheet();
  const { keyboardOpen } = useVisibleViewport();
  const lockdown = useLockdownStatus();
  const presence = useLiberPresence(stream);
  const [resizing, setResizing] = useState(false);
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const dark = locked || room === "lockdown";
  const drawerSize = `min(${String(drawerWidth)}px, max(${String(MIN_DRAWER_WIDTH)}px, 100vw - 26rem))`;
  const beside = drawer && !phone && room !== "liber";

  useEffect(warmScenery, []);
  useEffect(() => {
    document.title = `${ROOM_NAME[room]} · Liberty`;
  }, [room]);

  return (
    <div
      data-app="liberty"
      data-mode={dark ? "lockdown" : undefined}
      className="fixed inset-x-0 app-viewport isolate overflow-hidden bg-rail text-ink"
    >
      <div className="flex h-full">
        <Sidebar presence={presence} />
        <main className="inset-pane relative my-2 me-2 flex min-w-0 flex-1 overflow-hidden rounded-pane max-sheet:m-0 max-sheet:rounded-none">
          {/* The room: full height inside the rounded inset sheet, scrolling independently. It makes way for the open drawer, so nothing is covered. */}
          <div
            key={`${room}:${spaceId ?? ""}`}
            data-resizing={resizing ? "" : undefined}
            style={{ width: beside ? `calc(100% - ${drawerSize})` : "100%" }}
            className="@container/horizon layout-glide flex min-w-0 shrink-0 flex-col overflow-x-hidden overflow-y-auto scrollbar-quiet"
          >
            <RoomScreen />
          </div>
          {/* Liber's mini quick-chat drawer: only mounted outside the full Liber room; composited transform slide on desktop. */}
          {room !== "liber" ? (
            <div
              data-resizing={resizing ? "" : undefined}
              aria-hidden={!drawer && !phone ? true : undefined}
              inert={!drawer && !phone ? true : undefined}
              style={{ "--drawer-width": drawerSize } as CSSProperties}
              className={cn(
                "absolute inset-y-0 end-0 z-20 w-[var(--drawer-width)] border-s border-line bg-drawer",
                "transition-[transform,opacity,visibility] duration-drawer ease-drawer data-resizing:transition-none",
                "max-sheet:contents",
                drawer ? "visible translate-x-0 opacity-100" : "invisible pointer-events-none translate-x-full opacity-0",
              )}
            >
              <LiberCompanion onResizingChange={setResizing} />
            </div>
          ) : null}
          {phone && room !== "liber" && !keyboardOpen ? <PhoneDock locked={locked} /> : null}
        </main>
      </div>
      <Spotlight />
    </div>
  );
}

export interface LibertyAppProps {
  /** Module blocks drawn live in Today, in a Space and in Liber's replies: `{ agents: agentsWeb.blocks, ... }`. */
  readonly modules?: ModuleBlockRegistry;
}

const NO_MODULES: ModuleBlockRegistry = {};

/** The operator surface, plugged into the shell here because the shell may not import it. */
const OPERATOR: OperatorSlots = {
  Panel: OperatorPanel,
  Feed: OperatorFeed,
  useCounts: useOperatorCounts,
  submitDelegation,
  SplitContent: OperatorSplitContent,
  DecisionFeed: OperatorDecisionFeed,
  DecisionPart: OperatorDecisionPart,
  SkillDraftPart: OperatorSkillDraftPart,
  JobReceipt: OperatorJobReceipt,
  registerAutoOpenJob,
  Runtime: OperatorRuntime,
};

/**
 * Liberty, live: the sidebar, the five rooms and Settings edge to edge, and Liber one shortcut away. Every list reads the client's replica and every
 * change goes through the store, so what you see is what the server holds, a moment ahead of it.
 * Render it inside `<LibertyProvider store={...}>`.
 */
export function LibertyApp({ modules = NO_MODULES }: LibertyAppProps = {}) {
  return (
    <ShellProvider>
      <SplitProvider>
        <ModuleRegistryProvider modules={modules}>
          <OperatorSlotsProvider value={OPERATOR}>
            <OPERATOR.Runtime>
              <TooltipProvider>
                <Screen />
                <Toaster />
              </TooltipProvider>
            </OPERATOR.Runtime>
          </OperatorSlotsProvider>
        </ModuleRegistryProvider>
      </SplitProvider>
    </ShellProvider>
  );
}
