import type { ReactNode } from "react";

/** What a quiet control in a heading does at rest: it is not there until the heading is hovered or focused, and always on touch. */
export const ON_HEADING =
  "opacity-0 transition-opacity duration-press ease-out group-hover/head:opacity-100 group-focus-within/head:opacity-100 pointer-coarse:opacity-100 aria-expanded:opacity-100";

/**
 * The head of a section on Today: the title at the start, a quiet count or control at the end, and the hairline of the
 * list under it. The heading is the group its quiet controls reveal on.
 */
export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="group/head flex min-h-8 items-center justify-between gap-3 pb-1.5">
      <h2 className="text-subhead">{title}</h2>
      {children}
    </div>
  );
}
