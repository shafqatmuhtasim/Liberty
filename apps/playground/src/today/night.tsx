import type { CSSProperties } from "react";
import { sceneryById } from "../scenery/images";

/** Lockdown's ground: the same ridgeline after dark, behind the sidebar as well as the frame, darkened where you read. */
export function Night() {
  const image = sceneryById("night");
  return (
    <div
      aria-hidden="true"
      style={{ "--night": `url("${image.src}"), url("${image.blur}")` } as CSSProperties}
      className="scenery-in absolute inset-0 -z-10 overflow-hidden"
    >
      <i className="absolute inset-0 bg-(image:--night) bg-cover bg-position-[62%_100%] bg-no-repeat" />
      <i className="absolute inset-0 scenery-veil" />
    </div>
  );
}
