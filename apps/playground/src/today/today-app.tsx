import { Pill, Presence, cn, useSheet } from "@liberty/ds";
import { useEffect } from "react";
import { Banner } from "./banner";
import { useCommands } from "./commands";
import { LiberDrawer } from "./liber-drawer";
import { LockChip, LockTakeover } from "./lock-takeover";
import { Rail } from "./rail";
import { RoomView } from "./room-view";
import { useToday } from "./today-context";
import { TodayProvider } from "./today-provider";

function Screen() {
  const { state, api } = useToday();
  const commands = useCommands();
  const covered = state.lock?.show ?? false;
  const phone = useSheet();

  useEffect(() => {
    const before = document.title;
    document.title = "Today · Liberty";
    return () => {
      document.title = before;
    };
  }, []);

  return (
    <div data-app="today" className="fixed inset-0 bg-canvas">
      <div
        inert={covered}
        className={cn(
          "grid h-dvh gap-x-2 py-2 pe-2",
          state.drawer ? "grid-cols-[var(--container-rail)_minmax(0,1fr)_var(--container-drawer)]" : "grid-cols-[var(--container-rail)_minmax(0,1fr)_0] gap-x-0",
          "max-sheet:grid-cols-1 max-sheet:grid-rows-[minmax(0,1fr)_auto] max-sheet:gap-y-1 max-sheet:ps-2 max-sheet:pb-0",
        )}
      >
        <Rail commands={commands} />
        <main className="relative min-h-0 min-w-0 overflow-hidden rounded-2xl bg-surface shadow-raised max-sheet:row-start-1">
          <div key={state.room} className="scenery-in @container/horizon h-full overflow-y-auto scrollbar-quiet">
            <Banner />
            <div className="mx-auto max-w-room px-9 pt-5.5 pb-20 @max-room-narrow/horizon:px-5">
              <RoomView />
            </div>
          </div>
          {state.drawer || phone ? null : (
            <div className="arrive absolute end-5.5 bottom-5.5">
              <Pill as="button" variant="solid" leading={<Presence size="sm" />} onClick={api.openChat}>
                Liber
              </Pill>
            </div>
          )}
        </main>
        <LiberDrawer />
      </div>
      <LockTakeover />
      <LockChip />
    </div>
  );
}

/** The Horizon Today screen: the whole app, full-screen, outside the docs. */
export function TodayApp() {
  return (
    <TodayProvider>
      <Screen />
    </TodayProvider>
  );
}
