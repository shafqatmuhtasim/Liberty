import { useSyncStatus } from "@liberty/client";
import { Dot, ImageIcon, Mark, NavItem, Pill, Popover, RailItem, SceneryPicker, SearchIcon, cn, useSheet } from "@liberty/ds";
import type { DotVariant } from "@liberty/ds";
import type { SyncStatus } from "@liberty/domain";
import type { ReactElement } from "react";
import { useState } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { ROOM_NAME, useShell } from "./context";
import type { ActiveRoom, RailRoom } from "./context";
import { RoomIcon } from "./icons";

const LINK: Readonly<Record<SyncStatus["link"], { readonly dot: DotVariant; readonly words: string }>> = {
  live: { dot: "live", words: "Live" },
  catching_up: { dot: "accent", words: "Catching up" },
  offline: { dot: "attention", words: "Offline" },
};

/** Only appears when offline or when local changes are still waiting to sync. Silent when live. */
export function SyncPill({ variant = "plain" }: { variant?: "plain" | "glass" }) {
  const sync = useSyncStatus();
  if (sync.link === "live" && sync.unsent === 0) return null;
  const look = LINK[sync.link];
  return (
    <span role="status" aria-live="polite" className="inline-flex">
      <Pill variant={variant} leading={<Dot variant={look.dot} />}>
        <span className="text-ink">{look.words}</span>
        {sync.unsent > 0 ? <span className="text-ink-3 tabular-nums">{sync.unsent} unsent</span> : null}
      </Pill>
    </span>
  );
}

/** The room whose picture a chooser sets. Settings and Liber have no picture of their own, so they speak for Today. */
export function sceneryRoom(room: ActiveRoom): RailRoom {
  return room === "settings" || room === "liber" ? "today" : room;
}

/** The room that wears a picture across the top: Today. Workbenches and Lockdown are plain. */
export const SCENIC_ROOMS: readonly RailRoom[] = ["today"];

/** The picture behind the room you are in (or the room named), or one picture for every room. */
export function SceneryChooser({
  trigger,
  side = "top",
  align = "start",
  for: forRoom,
}: {
  trigger: ReactElement;
  side?: "top" | "bottom" | "right";
  align?: "start" | "end";
  /** Choose for this room rather than the one you are in. */
  for?: RailRoom;
}) {
  const shell = useShell();
  const { sceneryFor, setScenery, setSceneryEverywhere } = shell;
  const room = forRoom ?? sceneryRoom(shell.room);
  const [open, setOpen] = useState(false);
  return (
    <Popover label={`Scenery for ${ROOM_NAME[room]}`} size="sm" side={side} align={align} open={open} onOpenChange={setOpen} trigger={trigger}>
      <Popover.Header title={`Scenery for ${ROOM_NAME[room]}`} />
      <SceneryPicker
        groups={PICKER_GROUPS}
        value={sceneryFor(room)}
        onValueChange={(id) => {
          setScenery(room, id);
        }}
        onUseEverywhere={(group) => {
          setSceneryEverywhere(group.choices.find((choice) => choice.id === sceneryFor(room))?.id ?? group.choices[0]?.id ?? "");
        }}
      />
    </Popover>
  );
}

/** The bar along the top of a room: where you are, plus a direct Scenery switcher right on the banner. */
export function TopBar({ room, title }: { room: RailRoom; title?: string }) {
  const phone = useSheet();
  const { go, setSpotlight } = useShell();
  return (
    <div className="flex h-10 w-full items-center gap-2.5 ps-2 pe-2 text-label">
      {phone ? (
        <span aria-hidden="true" className="size-5.5 text-ink group-data-[ink=light]/scenery:text-ink-photo">
          <Mark brand="liberty" />
        </span>
      ) : null}
      <div className={cn(phone && "sr-only")}>
        <Pill variant="glass" leading={<RoomIcon room={room} size={15} />}>
          <span className="text-section text-ink">{title ?? ROOM_NAME[room]}</span>
        </Pill>
      </div>
      <div className="ms-auto flex items-center gap-2">
        <SyncPill variant="glass" />
        {phone ? (
          <Pill
            variant="glass"
            as="button"
            leading={<SearchIcon size={15} />}
            onClick={() => {
              setSpotlight(true);
            }}
          >
            <span className="sr-only">Search</span>
          </Pill>
        ) : null}
        <SceneryChooser
          side="bottom"
          align="end"
          trigger={
            <Pill variant="glass" as="button" leading={<ImageIcon size={15} />}>
              <span className={cn(phone && "sr-only")}>Scenery</span>
            </Pill>
          }
        />
        {phone ? (
          <Pill
            variant="glass"
            as="button"
            leading={<RoomIcon room="lockdown" size={15} />}
            onClick={() => {
              go("lockdown");
            }}
          >
            <span className="sr-only">Lockdown</span>
          </Pill>
        ) : null}
        {phone ? (
          <Pill
            variant="glass"
            as="button"
            leading={<RoomIcon room="settings" size={15} />}
            onClick={() => {
              go("settings");
            }}
          >
            <span className="sr-only">Settings</span>
          </Pill>
        ) : null}
      </div>
    </div>
  );
}

/** The foot of the sidebar on a scenic room: its picture, as a row, or as a rail button when the sidebar is folded. */
export function SceneryNavItem({ compact = false }: { compact?: boolean }) {
  return compact ? (
    <SceneryChooser side="right" trigger={<RailItem label="Scenery" tile={false} icon={<ImageIcon />} />} />
  ) : (
    <SceneryChooser trigger={<NavItem label="Scenery" icon={<ImageIcon size={18} />} />} />
  );
}
