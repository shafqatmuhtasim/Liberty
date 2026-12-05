import { CommandBar, CommandBarField } from "@liberty/ds";
import type { CommandGroup } from "@liberty/ds";
import { hrefOf } from "../router";
import { NAV_GROUPS } from "./nav";
import type { NavPage } from "./nav";

function groupsOf(pages: readonly NavPage[], currentPath: string | undefined): readonly CommandGroup[] {
  return NAV_GROUPS.map((group) => ({
    heading: group,
    items: pages
      .filter((page) => page.group === group)
      .map((page) => ({
        label: page.title,
        keywords: page.keywords,
        current: page.path === currentPath,
        onSelect: () => {
          window.location.hash = hrefOf(page.path);
        },
      })),
  })).filter((group) => group.items.length > 0);
}

/** The top bar's search: a field that opens the command bar, which lists every page. */
export function Search({ pages, currentPath }: { pages: readonly NavPage[]; currentPath: string | undefined }) {
  return (
    <CommandBar label="Search Liberty" placeholder="Search Liberty" emptyText="No page matches that." groups={groupsOf(pages, currentPath)}>
      <CommandBarField>Search Liberty</CommandBarField>
    </CommandBar>
  );
}
