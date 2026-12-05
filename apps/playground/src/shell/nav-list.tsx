import { hrefOf } from "../router";
import { NAV_GROUPS } from "./nav";
import type { NavPage } from "./nav";

/** The grouped page list. Group labels are semibold ink; rows are muted, and the current one is a soft fill. */
export function NavList({ pages, currentPath }: { pages: readonly NavPage[]; currentPath: string | undefined }) {
  return (
    <nav aria-label="Design system" className="flex flex-col gap-6">
      {NAV_GROUPS.map((group) => {
        const inGroup = pages.filter((page) => page.group === group);
        if (inGroup.length === 0) return null;
        const id = `nav-${group.toLowerCase()}`;
        return (
          <div key={group} className="flex flex-col">
            <p id={id} className="flex h-10 items-center px-3 text-body font-bold text-ink">
              {group}
            </p>
            <ul aria-labelledby={id} className="flex flex-col">
              {inGroup.map((page) => (
                <li key={page.path}>
                  <a
                    href={hrefOf(page.path)}
                    aria-current={page.path === currentPath ? "page" : undefined}
                    className="flex h-10 items-center rounded-sm px-3 text-body text-ink-3 transition-[color] duration-hover ease-out hover-fine:text-ink aria-[current=page]:bg-wash aria-[current=page]:text-ink aria-[current=page]:transition-none"
                  >
                    {page.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
