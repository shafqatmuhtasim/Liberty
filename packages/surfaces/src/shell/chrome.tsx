import { useSyncStatus } from "@liberty/client";
import { Dot, Mark, NavItem, Pill, Popover, SceneryPicker, SpaceOrb, cn, useSheet } from "@liberty/ds";
import type { DotVariant, SpaceOrbSpec } from "@liberty/ds";
import type { SyncStatus } from "@liberty/domain";
import { ImageIcon } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { ROOM_NAME, useShell } from "./context";
import type { RailRoom } from "./context";
import { RoomIcon } from "./icons";

const LINK: Readonly<Record<SyncStatus["link"], { readonly dot: DotVariant; readonly words: string }>> = {
  live: { dot: "live", words: "Live" },
  catching_up: { dot: "accent", words: "Catching up" },
  offline: { dot: "attention", words: "Offline" },
};

/** Whether this device is in step with the server, and how many changes are still waiting to go. */
export function SyncPill({ variant = "plain" }: { variant?: "plain" | "glass" }) {
  const sync = useSyncStatus();
  const look = LINK[sync.link];
  return (
    <span role="status" aria-live="polite" className="inline-flex">
      <Pill variant={variant} leading={<Dot variant={look.dot} />}>
        <span className="font-medium text-ink">{look.words}</span>
        {sync.unsent > 0 ? <span className="text-ink-3 tabular-nums">{sync.unsent} unsent</span> : null}
      </Pill>
    </span>
  );
}

/** The picture behind the room you are in, or one picture for every room. */
export function SceneryChooser({ trigger }: { trigger: ReactElement }) {
  const { room, sceneryFor, setScenery, setSceneryEverywhere } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <Popover label={`Scenery for ${ROOM_NAME[room]}`} size="sm" side="top" align="start" open={open} onOpenChange={setOpen} trigger={trigger}>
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

/** The bar along the top of a room: where you are, and on a phone the sync and scenery the rail would hold. */
export function TopBar({ room, title, orb }: { room: RailRoom; title?: string; orb?: SpaceOrbSpec }) {
  const phone = useSheet();
  return (
    <div className="flex h-10 w-full items-center gap-2.5 ps-4 text-label @max-scenery-narrow:ps-2">
      {phone ? (
        <span aria-hidden="true" className="size-5.5 text-ink group-data-[ink=light]/scenery:text-ink-inverse">
          <Mark brand="liberty" />
        </span>
      ) : null}
      <span className={cn("flex items-center gap-2 font-medium text-ink group-data-[ink=light]/scenery:text-ink-inverse", phone && "sr-only")}>
        {orb === undefined ? <RoomIcon room={room} size={16} /> : <SpaceOrb space={orb} size="sm" lit />}
        {title ?? ROOM_NAME[room]}
      </span>
      {phone ? (
        <div className="ms-auto flex items-center gap-2">
          <SyncPill variant="glass" />
          <SceneryChooser
            trigger={
              <Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
                <span className="sr-only">Scenery</span>
              </Pill>
            }
          />
        </div>
      ) : null}
    </div>
  );
}

export function SceneryNavItem() {
  return <SceneryChooser trigger={<NavItem label="Scenery" icon={<ImageIcon size={17} />} />} />;
}
