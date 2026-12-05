import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useHash } from "../router";
import { NavList } from "./nav-list";
import type { NavPage } from "./nav";
import { Topbar } from "./topbar";

interface DocsShellProps {
  pages: readonly NavPage[];
  currentPath: string | undefined;
  children: ReactNode;
}

/** Keeps the current row in view when the list is longer than the window. */
function revealWithin(container: HTMLElement, row: HTMLElement) {
  const top = row.offsetTop - container.offsetTop;
  const bottom = top + row.offsetHeight;
  if (top < container.scrollTop) container.scrollTop = top;
  else if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight;
}

/**
 * The docs chrome: a fixed top bar, a fixed left sidebar with its own scroll, and one bordered
 * column of content between hairlines. Below 1024px the sidebar becomes a Menu sheet.
 */
export function DocsShell({ pages, currentPath, children }: DocsShellProps) {
  const hash = useHash();
  const sidebar = useRef<HTMLElement>(null);
  // The sheet is open for one address only, so following a link closes it without an effect.
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menuOpen = menuAt === hash;

  useEffect(() => {
    window.scrollTo(0, 0);
    const container = sidebar.current;
    const row = container?.querySelector<HTMLElement>('[aria-current="page"]');
    if (container && row) revealWithin(container, row);
  }, [hash]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuAt(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <div className="flex min-h-dvh flex-col bg-raised pt-14">
      <a
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("content")?.focus();
        }}
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-4 focus-visible:z-30 focus-visible:rounded-sm focus-visible:bg-raised focus-visible:px-3 focus-visible:py-2 focus-visible:text-body focus-visible:font-medium focus-visible:shadow-floating"
      >
        Skip to content
      </a>
      <Topbar
        pages={pages}
        currentPath={currentPath}
        menuOpen={menuOpen}
        onMenu={() => {
          setMenuAt(menuOpen ? null : hash);
        }}
      />
      <aside
        ref={sidebar}
        className="fixed start-0 top-14 bottom-0 z-10 hidden w-sidebar overflow-y-auto overscroll-contain px-4 pt-4 pb-12 lg:block"
      >
        <NavList pages={pages} currentPath={currentPath} />
      </aside>
      {menuOpen ? (
        <div id="docs-menu" className="fixed inset-x-0 top-14 bottom-0 z-10 overflow-y-auto overscroll-contain bg-raised px-4 pt-4 pb-12 lg:hidden">
          <NavList pages={pages} currentPath={currentPath} />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col lg:ps-(--container-sidebar)">
        <main
          id="content"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-docs flex-1 flex-col border-line outline-none sm:border-x"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
