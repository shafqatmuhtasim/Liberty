import { Button, NavItem, Popover, Presence, Receipt, SpaceOrb } from "@liberty/ds";
import { GraduationCapIcon, LockSimpleIcon, SquaresFourIcon, SunHorizonIcon, TrayIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { useState } from "react";
import { ROOMS, SPACE_RAIL } from "./data";
import { isSpaceKey } from "./space";
import { useToday } from "./today-context";
import type { RoomId } from "./types";

/** An icon of a tab: regular, or fill while it is the place you are in. */
function Glyph({ of: Of, filled }: { of: Icon; filled: boolean }) {
  return <Of size={22} weight={filled ? "fill" : "regular"} />;
}

/** At the foot of a phone: Liber's last receipt and a place to ramble to it, then the rooms. */
export function PhoneDock() {
  const { state, api, dispatch } = useToday();
  const unread = state.signals.filter((signal) => signal.unread).length;
  const receipt = state.chats.today.find((line) => line.who === "receipt");
  const go = (room: RoomId) => () => {
    api.go(room);
  };
  const spaceRoom = isSpaceKey(state.room);
  const [spacesOpen, setSpacesOpen] = useState(false);
  return (
    <div className="absolute inset-x-0 bottom-0 z-5 bg-linear-to-b from-transparent to-canvas to-25% px-3 pt-7.5">
      <div className="rounded-3xl bg-raised p-2.5 shadow-floating">
        {state.room === "today" && receipt?.who === "receipt" ? (
          <Receipt
            state={receipt.undone ? "undone" : "done"}
            className="mb-2"
            onAction={() => {
              dispatch({ type: "undo", id: receipt.id });
            }}
          >
            {receipt.text}
          </Receipt>
        ) : null}
        <Button variant="secondary" size="lg" icon={<Presence size="md" state="watching" />} onClick={api.openChat} className="h-12 w-full justify-start">
          <span className="flex-1 text-start font-normal text-ink-3">{state.room === "lockdown" ? "Tell Liber what’s pulling you" : "Ramble to Liber"}</span>
        </Button>
      </div>
      <nav aria-label="Rooms" className="flex h-18 justify-around pt-2 pb-[max(1.125rem,env(safe-area-inset-bottom))]">
        <NavItem layout="tab" label="Today" current={state.room === "today"} icon={<Glyph of={SunHorizonIcon} filled={false} />} activeIcon={<Glyph of={SunHorizonIcon} filled />} onClick={go("today")} />
        <Popover
          label="Spaces"
          open={spacesOpen}
          onOpenChange={setSpacesOpen}
          side="top"
          size="sm"
          trigger={<NavItem layout="tab" label="Spaces" current={spaceRoom} icon={<Glyph of={SquaresFourIcon} filled={false} />} activeIcon={<Glyph of={SquaresFourIcon} filled />} />}
        >
          <Popover.Header title="Spaces" />
          <ul className="flex flex-col">
            {SPACE_RAIL.map((id) => (
              <li key={id}>
                <NavItem
                  label={ROOMS[id].name}
                  current={state.room === id}
                  onClick={() => {
                    setSpacesOpen(false);
                    api.go(id);
                  }}
                  icon={<SpaceOrb space={id} size="md" />}
                  surface="raised"
                />
              </li>
            ))}
          </ul>
        </Popover>
        <NavItem
          layout="tab"
          label="Inbox"
          current={state.room === "inbox"}
          icon={<Glyph of={TrayIcon} filled={false} />}
          activeIcon={<Glyph of={TrayIcon} filled />}
          {...(unread ? { badge: unread, badgeLabel: `${String(unread)} need you` } : {})}
          onClick={go("inbox")}
        />
        <NavItem layout="tab" label="Learn" current={state.room === "learn"} icon={<Glyph of={GraduationCapIcon} filled={false} />} activeIcon={<Glyph of={GraduationCapIcon} filled />} onClick={go("learn")} />
        <NavItem layout="tab" label="Lockdown" current={state.room === "lockdown"} icon={<Glyph of={LockSimpleIcon} filled={false} />} activeIcon={<Glyph of={LockSimpleIcon} filled />} onClick={go("lockdown")} />
      </nav>
    </div>
  );
}
