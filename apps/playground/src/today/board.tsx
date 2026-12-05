import { Tile, cn, project, spring, trackPointer } from "@liberty/ds";
import { useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { COLUMNS } from "./room-data";
import { useToday } from "./today-context";
import type { BoardCard, SpaceId } from "./types";

/** How far a card tilts at most while it is carried, in degrees, and how many pixels of travel make one degree. */
const TILT_MAX = 3;
const TILT_PER_PX = 70;
/** Friction for where a throw would come to rest: a little heavier than the sheet's. */
const THROW = 0.98;

/** To do, Doing and Done. Pick a card up and drop it on a column, or press it to send it on to the next. */
export function Board({ space }: { space: SpaceId }) {
  const { state, api } = useToday();
  const root = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const carried = useRef(false);
  const landing = useRef<{ id: string; left: number; top: number } | null>(null);
  const cards = state.cards[space];

  // A card that was dropped has been re-rendered in its new column: fly it from where it was let go.
  useLayoutEffect(() => {
    const flight = landing.current;
    if (!flight) return;
    landing.current = null;
    const tile = [...(root.current?.querySelectorAll<HTMLElement>("[data-card]") ?? [])].find((each) => each.dataset.card === flight.id);
    if (!tile) return;
    const after = tile.getBoundingClientRect();
    const ox = flight.left - after.left;
    const oy = flight.top - after.top;
    tile.style.transform = `translate(${ox}px, ${oy}px)`;
    spring({
      from: 1,
      to: 0,
      response: 0.4,
      onUpdate: (k) => {
        tile.style.transform = `translate(${ox * k}px, ${oy * k}px)`;
      },
      onDone: () => {
        tile.style.transform = "";
      },
    });
  }, [cards]);

  const columns = () => [...(root.current?.querySelectorAll<HTMLElement>("[data-column]") ?? [])];
  const nearest = (x: number, y: number) => {
    const away = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    };
    const list = columns();
    return Math.max(0, list.reduce((best, el, index) => (away(el) < away(list[best] ?? el) ? index : best), 0));
  };

  const pickUp = (event: PointerEvent<HTMLButtonElement>, card: BoardCard) => {
    // A finger scrolls; only a mouse or a pen carries a card. Touch uses press to send it on.
    if (event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    const tile = event.currentTarget;
    trackPointer(event, {
      threshold: 8,
      onStart: () => {
        tile.setAttribute("data-dragging", "");
      },
      onMove: (dx, dy, move) => {
        tile.style.transform = `translate(${dx}px, ${dy}px) rotate(${Math.max(-TILT_MAX, Math.min(TILT_MAX, dx / TILT_PER_PX))}deg)`;
        setOver(nearest(move.clientX, move.clientY));
      },
      onEnd: ({ moved, vx, vy, event: release }) => {
        setOver(null);
        if (!moved) return;
        carried.current = true;
        window.setTimeout(() => {
          carried.current = false;
        }, 0);
        const column = nearest(release.clientX + project(vx, THROW), release.clientY + project(vy, THROW));
        const before = tile.getBoundingClientRect();
        tile.removeAttribute("data-dragging");
        tile.style.transform = "";
        landing.current = { id: card.id, left: before.left, top: before.top };
        api.moveCard(space, card.id, column);
      },
    });
  };

  return (
    <div ref={root} className="grid grid-cols-3 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
      {COLUMNS.map((name, col) => {
        const inColumn = cards.filter((card) => card.col === col);
        return (
          <section
            key={name}
            aria-label={name}
            data-column=""
            className={cn(
              "min-h-37.5 rounded-2xl bg-sunken p-1.5 transition-[box-shadow,background-color] duration-hover ease-out",
              over === col && "bg-sunken-active",
            )}
          >
            <h2 className="flex justify-between px-2.5 pt-1.75 pb-2.5 text-label font-medium">
              {name}
              <span className="font-normal text-ink-3">{inColumn.length}</span>
            </h2>
            <ul className="flex flex-col gap-1.5">
              {inColumn.map((card) => (
                <li key={card.id} className="arrive">
                  <Tile
                    data-card={card.id}
                    aria-description={`Drag to move, or press to send to ${COLUMNS[(col + 1) % COLUMNS.length] ?? ""}`}
                    onPointerDown={(event) => {
                      pickUp(event, card);
                    }}
                    onClick={() => {
                      if (!carried.current) api.moveCard(space, card.id, (col + 1) % COLUMNS.length);
                    }}
                  >
                    <span className="block text-body-sm leading-snug font-medium">{card.title}</span>
                    <span className="mt-1.5 block text-caption text-ink-3">{card.meta}</span>
                  </Tile>
                </li>
              ))}
            </ul>
            {inColumn.length === 0 ? <p className="px-2.5 py-2 text-caption text-ink-3">Nothing here, and that’s fine.</p> : null}
          </section>
        );
      })}
    </div>
  );
}
