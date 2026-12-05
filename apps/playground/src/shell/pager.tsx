import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { hrefOf } from "../router";
import type { NavPage } from "./nav";

interface PagerProps {
  previous: NavPage | undefined;
  next: NavPage | undefined;
}

/** A small muted label over a semibold title with a chevron. Previous on the left, Next on the right. */
export function Pager({ previous, next }: PagerProps) {
  return (
    <nav aria-label="Pages" className="grid grid-cols-2 border-t border-line">
      {previous ? (
        <a
          href={hrefOf(previous.path)}
          className="group flex flex-col items-start gap-1 px-4 py-8 text-ink transition-[background-color] duration-hover ease-out hover-fine:bg-surface sm:px-12"
        >
          <span className="text-label text-ink-3">Previous</span>
          <span className="flex items-center gap-1.5 text-body-lg font-bold">
            <CaretLeftIcon size={14} weight="bold" aria-hidden="true" className="shrink-0" />
            {previous.title}
          </span>
        </a>
      ) : (
        <span />
      )}
      {next ? (
        <a
          href={hrefOf(next.path)}
          className="group flex flex-col items-end gap-1 border-s border-line px-4 py-8 text-ink transition-[background-color] duration-hover ease-out hover-fine:bg-surface sm:px-12"
        >
          <span className="text-label text-ink-3">Next</span>
          <span className="flex items-center gap-1.5 text-body-lg font-bold">
            {next.title}
            <CaretRightIcon size={14} weight="bold" aria-hidden="true" className="shrink-0" />
          </span>
        </a>
      ) : (
        <span className="border-s border-line" />
      )}
    </nav>
  );
}
