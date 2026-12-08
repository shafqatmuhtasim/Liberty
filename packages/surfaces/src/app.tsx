import { useLockdownStatus } from "@liberty/client";
import { Button, Pill, Toaster, TooltipProvider, cn, useSheet } from "@liberty/ds";
import { CompassIcon } from "@phosphor-icons/react";
import { useEffect } from "react";
import { InboxRoom } from "./inbox/inbox-room";
import { LearnRoom } from "./learn/learn-room";
import { LockdownRoom } from "./lockdown/lockdown-room";
import { warmScenery } from "./scenery/images";
import { Night } from "./scenery/night";
import { LiberCompanion } from "./shell/companion";
import { ROOM_NAME, ShellProvider, useShell } from "./shell/context";
import { ModuleRegistryProvider } from "./shell/modules";
import type { ModuleBlockRegistry } from "./shell/modules";
import { Empty, RoomBody } from "./shell/parts";
import { PhoneDock } from "./shell/phone-dock";
import { LiberAvatar, useLiberPresence } from "./shell/presence";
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
  }
}

function Screen() {
  const { room, spaceId, drawer, openLiber, stream, listening } = useShell();
  const phone = useSheet();
  const lockdown = useLockdownStatus();
  const presence = useLiberPresence(stream, listening);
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
        <Sidebar />
        <main
          className={cn(
            "relative flex min-w-0 flex-1 overflow-hidden rounded-3xl shadow-frame max-sheet:rounded-none max-sheet:shadow-none",
            dark ? "bg-transparent" : "bg-canvas",
          )}
        >
          <div key={`${room}:${spaceId ?? ""}`} className="scenery-in @container/horizon min-w-0 flex-1 overflow-y-auto scrollbar-quiet">
            <RoomScreen />
          </div>
          <div className={cn("shrink-0 overflow-hidden max-sheet:contents", drawer ? "w-(--container-drawer)" : "w-0")}>
            <LiberCompanion />
          </div>
          {drawer || phone ? null : (
            <div className="arrive absolute end-5.5 bottom-5.5">
              <Pill
                as="button"
                variant="solid"
                leading={<LiberAvatar presence={presence} size="sm" />}
                onClick={() => {
                  openLiber();
                }}
              >
                Liber
              </Pill>
            </div>
          )}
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
 * Liberty, live: the rail, the five rooms, and Liber one click away. Every list reads the client's replica and every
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
