import { Monogram, Pill, Popover, RailItem } from "@liberty/ds";
import type { MonogramSize } from "@liberty/ds";
import type { ReactNode } from "react";
import { ROOMS, SPACE_RAIL } from "./data";
import { SPACE_ICONS, SPACE_ICON_IDS, SPACE_ICON_NAMES } from "./space-icons";
import { useToday } from "./today-context";
import type { RoomId, SpaceKey } from "./types";

export function isSpaceKey(room: RoomId): room is SpaceKey {
  return (SPACE_RAIL as readonly RoomId[]).includes(room);
}

function initialOf(space: SpaceKey): string {
  return ROOMS[space].name.slice(0, 1);
}

/** What a space's tile holds: the letter of its name, or the icon its owner picked. */
export function SpaceGlyphView({ space }: { space: SpaceKey }) {
  const { state } = useToday();
  const glyph = state.glyphs[space];
  if (glyph.kind === "icon") {
    const Glyph = SPACE_ICONS[glyph.icon];
    return <Glyph />;
  }
  return <>{initialOf(space)}</>;
}

/** A space as a tile, in the size of the place it sits: the rail, a plan row, the timeline. */
export function SpaceMonogram({ space, size, current = false }: { space: SpaceKey; size: MonogramSize; current?: boolean }) {
  return (
    <Monogram size={size} current={current}>
      <SpaceGlyphView space={space} />
    </Monogram>
  );
}

/** One choice in the picker, drawn as the tile it would become: the chosen one is solid cobalt. */
function GlyphOption({ label, chosen, onChoose, children }: { label: string; chosen: boolean; onChoose: () => void; children: ReactNode }) {
  return (
    <RailItem label={label} pressed={chosen} tooltip={false} onClick={onChoose}>
      {children}
    </RailItem>
  );
}

/** The control in a space's banner that chooses its glyph: its letter, or one of twelve icons. */
export function GlyphPopover({ space }: { space: SpaceKey }) {
  const { state, dispatch } = useToday();
  const name = ROOMS[space].name;
  const glyph = state.glyphs[space];
  return (
    <Popover
      label={`Icon for ${name}`}
      size="sm"
      align="start"
      trigger={
        <Pill variant="glass" as="button" leading={<SpaceMonogram space={space} size="xs" />}>
          Icon
        </Pill>
      }
    >
      <Popover.Header title={`Icon for ${name}`} />
      <div role="group" aria-label={`Icon for ${name}`} className="flex flex-col gap-3 px-1.5 pb-1.5">
        <GlyphOption
          label={`Use the letter ${initialOf(space)}`}
          chosen={glyph.kind === "letter"}
          onChoose={() => {
            dispatch({ type: "glyph", space, glyph: { kind: "letter" } });
          }}
        >
          {initialOf(space)}
        </GlyphOption>
        <div className="grid grid-cols-6 gap-2">
          {SPACE_ICON_IDS.map((id) => {
            const Glyph = SPACE_ICONS[id];
            return (
              <GlyphOption
                key={id}
                label={SPACE_ICON_NAMES[id]}
                chosen={glyph.kind === "icon" && glyph.icon === id}
                onChoose={() => {
                  dispatch({
                    type: "glyph",
                    space,
                    glyph: { kind: "icon", icon: id },
                  });
                }}
              >
                <Glyph />
              </GlyphOption>
            );
          })}
        </div>
      </div>
    </Popover>
  );
}
