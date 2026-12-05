import { Button, Mark } from "@liberty/ds";
import { ListIcon, XIcon } from "@phosphor-icons/react";
import { hrefOf } from "../router";
import type { NavPage } from "./nav";
import { Search } from "./search";

interface TopbarProps {
  pages: readonly NavPage[];
  currentPath: string | undefined;
  menuOpen: boolean;
  onMenu: () => void;
}

/** Product mark and name, a hairline, then search. Below the desktop breakpoint the page list moves behind Menu. */
export function Topbar({ pages, currentPath, menuOpen, onMenu }: TopbarProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-20 flex h-14 items-center gap-4 border-b border-line bg-raised px-4 lg:ps-7">
      <a href={hrefOf("/")} className="flex shrink-0 items-center gap-2.5 rounded-sm text-body font-bold text-ink">
        <span aria-hidden="true" className="block size-6 shrink-0">
          <Mark brand="liberty" tone="accent" />
        </span>
        <span className="max-sm:sr-only">Liberty Design System</span>
      </a>
      <span aria-hidden="true" className="h-5 border-s border-line-2 max-sm:hidden" />
      <div className="min-w-0 flex-1 sm:max-w-72">
        <Search pages={pages} currentPath={currentPath} />
      </div>
      <div className="ms-auto lg:hidden">
        <Button
          size="sm"
          variant="secondary"
          icon={menuOpen ? <XIcon /> : <ListIcon />}
          aria-expanded={menuOpen}
          aria-controls="docs-menu"
          onClick={onMenu}
        >
          {menuOpen ? "Close" : "Menu"}
        </Button>
      </div>
    </header>
  );
}
