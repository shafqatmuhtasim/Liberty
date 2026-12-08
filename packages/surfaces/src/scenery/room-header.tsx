import { Scenery } from "@liberty/ds";
import type { ReactNode } from "react";
import { sceneryById } from "./images";
import type { SceneryId } from "./images";

export interface RoomHeaderProps {
  readonly scenery: SceneryId;
  /** The bar along the top: where you are and a few pills. */
  readonly top: ReactNode;
  /** The head at the foot of the picture: a SceneryTitle and anything beside it. */
  readonly head: ReactNode;
}

/** The picture of a room, feathered into the canvas, with its top bar and head. Paper is the canvas itself, with a fine grain. */
export function RoomHeader({ scenery, top, head }: RoomHeaderProps) {
  const image = sceneryById(scenery);
  if (image.src) {
    return (
      <Scenery
        src={image.src}
        {...(image.blur ? { blurSrc: image.blur } : {})}
        position={image.banner}
        focus={image.focus}
        zoom={image.zoom}
        ink={image.ink}
        top={top}
        head={head}
      />
    );
  }
  return (
    <div className="@container relative">
      <div data-ink="dark" className="group/scenery relative flex scenery-height flex-col justify-between px-4 pt-4 pb-1 @max-scenery-narrow:h-(--scenery-narrow)">
        <i aria-hidden="true" className="paper-grain pointer-events-none absolute inset-0" />
        <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-2">{top}</div>
        <div className="relative flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 @max-scenery-narrow:px-2">{head}</div>
      </div>
    </div>
  );
}
