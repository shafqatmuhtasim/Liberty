import { useLockdownStatus } from "@liberty/client";
import { Button, Toaster, TooltipProvider, cn, useSheet } from "@liberty/ds";
import { CompassIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { InboxRoom } from "./inbox/inbox-room";
import { LearnRoom } from "./learn/learn-room";
import { LockdownRoom } from "./lockdown/lockdown-room";
import { warmScenery } from "./scenery/images";
import { Night } from "./scenery/night";
import { SettingsRoom } from "./settings/settings-room";
import { LiberCompanion } from "./shell/companion";
import { MIN_DRAWER_WIDTH, ROOM_NAME, ShellProvider, useShell } from "./shell/context";
import { ModuleRegistryProvider } from "./shell/modules";
import type { ModuleBlockRegistry } from "./shell/modules";
import { Empty, RoomBody } from "./shell/parts";
import { PhoneDock } from "./shell/phone-dock";
import { useLiberPresence } from "./shell/presence";
import { Sidebar } from "./shell/sidebar";
import { Spotlight } from "./shell/spotlight";
import { SpacesRoom } from "./spaces/spaces-room";
import { TodayRoom } from "./today/today-room";

/** A room the domain names but this build does not open yet. It says so, and points somewhere that is open. */
export function NotYetRoom() {
  const { go } = useShell();
  return (
    <RoomBody>
      <Empty icon={<CompassIcon />} title="Not open yet" line="This room comes in a later build. Everything you need today is on the rail.">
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
  }
}

function Screen() {
  const { room, spaceId, drawer, drawerWidth, stream, listening } = useShell();
  const phone = useSheet();
  const lockdown = useLockdownStatus();
  const presence = useLiberPresence(stream, listening);
  const [resizing, setResizing] = useState(false);
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const dark = locked || room === "lockdown";

  useEffect(warmScenery, []);
  useEffect(() => {
    document.title = `${ROOM_NAME[room]} · Liberty`;
  }, [room]);

  return (
    <div data-app="liberty" data-mode={dark ? "lockdown" : undefined} className="fixed inset-0 isolate overflow-hidden bg-rail text-ink">
      {dark ? <Night /> : null}
      <div className="flex h-dvh py-2.5 pe-2.5 max-sheet:p-0">
        <Sidebar presence={presence} />
        <main
          className={cn(
            "relative flex min-w-0 flex-1 overflow-hidden rounded-3xl shadow-frame max-sheet:rounded-none max-sheet:shadow-none",
            dark ? "bg-transparent" : "bg-canvas",
          )}
        >
          {/* The room: every pixel the frame can spare, scrolling on its own. A workbench can fill it exactly instead. */}
          <div key={`${room}:${spaceId ?? ""}`} className="scenery-in @container/horizon flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto scrollbar-quiet">
            <RoomScreen />
          </div>
          {/* Liber's column: it glides open to the width you last dragged it to (never so wide the room is crowded out), and
              follows the hand exactly while you drag. */}
          <div
            data-resizing={resizing ? "" : undefined}
            style={{ "--drawer-width": `min(${String(drawerWidth)}px, max(${String(MIN_DRAWER_WIDTH)}px, 100vw - 40rem))` } as CSSProperties}
            className={cn("shrink-0 overflow-hidden layout-glide max-sheet:contents", drawer ? "w-[var(--drawer-width)]" : "w-0")}
          >
            <LiberCompanion onResizingChange={setResizing} />
          </div>
          {phone ? <PhoneDock presence={presence} locked={locked} /> : null}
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

/**
 * Liberty, live: the sidebar, the five rooms and Settings edge to edge, and Liber one shortcut away. Every list reads the client's replica and every
 * change goes through the store, so what you see is what the server holds, a moment ahead of it.
 * Render it inside `<LibertyProvider store={...}>`.
 */
export function LibertyApp({ modules = NO_MODULES }: LibertyAppProps = {}) {
  return (
    <ShellProvider>
      <ModuleRegistryProvider modules={modules}>
        <TooltipProvider>
          <Screen />
          <Toaster />
        </TooltipProvider>
      </ModuleRegistryProvider>
    </ShellProvider>
  );
}
