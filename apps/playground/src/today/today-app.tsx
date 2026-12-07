import { Pill, Presence, cn, useSheet } from "@liberty/ds";
import { useEffect } from "react";
import { SCENERY } from "../scenery/images";
import { useCommands } from "./commands";
import { LiberDrawer } from "./liber-drawer";
import { Night } from "./night";
import { PhoneDock } from "./phone-dock";
import { RoomScreen } from "./room-screen";
import { Sidebar } from "./sidebar";
import { DrawerHost } from "./drawer-host";
import { useDrawer, useToday } from "./today-context";
import { TodayProvider } from "./today-provider";

function Screen() {
  const { state, api } = useToday();
  const drawer = useDrawer();
  const commands = useCommands();
  const phone = useSheet();
  const dark = state.room === "lockdown";

  // Decode every picture once the screen is idle, so choosing a scene never decodes one in the middle of its fade.
  useEffect(() => {
    const warm = () => {
      for (const image of SCENERY) {
        if (!image.src) continue;
        const picture = new Image();
        picture.src = image.src;
        void picture.decode().catch(() => undefined);
      }
    };
    const handle = window.setTimeout(warm, 600);
    return () => {
      window.clearTimeout(handle);
    };
  }, []);

  useEffect(() => {
    const before = document.title;
    document.title = "Today · Liberty";
    return () => {
      document.title = before;
    };
  }, []);

  return (
    <div data-app="today" data-mode={dark ? "lockdown" : undefined} className="fixed inset-0 isolate overflow-hidden bg-rail text-ink">
      {dark ? <Night /> : null}
      <div className="flex h-dvh py-2.5 pe-2.5 max-sheet:p-0">
        <Sidebar commands={commands} />
        <main
          className={cn(
            "relative flex min-w-0 flex-1 overflow-hidden rounded-3xl shadow-frame max-sheet:rounded-none max-sheet:shadow-none",
            dark ? "bg-[color-mix(in_srgb,var(--color-lock-night)_28%,transparent)]" : "bg-canvas",
          )}
        >
          <div key={state.room} className="scenery-in @container/horizon min-w-0 flex-1 overflow-y-auto scrollbar-quiet">
            <RoomScreen />
          </div>
          <div className={cn("shrink-0 overflow-hidden max-sheet:contents", drawer ? "w-(--container-drawer)" : "w-0")}>
            <LiberDrawer />
          </div>
          {drawer || phone ? null : (
            <div className="arrive absolute end-5.5 bottom-5.5">
              <Pill as="button" variant="solid" leading={<Presence size="sm" />} onClick={api.openChat}>
                Liber
              </Pill>
            </div>
          )}
          {phone ? <PhoneDock /> : null}
        </main>
      </div>
    </div>
  );
}

/** The Today screen: the whole app, full-screen, outside the docs. */
export function TodayApp() {
  return (
    <DrawerHost>
      <TodayProvider>
        <Screen />
      </TodayProvider>
    </DrawerHost>
  );
}
