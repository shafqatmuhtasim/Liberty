/** What the docs chrome needs to know about a page. The app supplies the list. */

export type NavGroup = "Foundations" | "Components" | "Screens";

export const NAV_GROUPS: readonly NavGroup[] = ["Foundations", "Components", "Screens"];

export interface NavPage {
  /** "/", "/colors", "/component/button". */
  path: string;
  title: string;
  summary: string;
  group: NavGroup;
  /** Extra words the search matches, such as "colour" for Colors. */
  keywords: readonly string[];
}

/** The page before and after `path` in navigation order, if any. */
export function neighbours(pages: readonly NavPage[], path: string): { previous?: NavPage; next?: NavPage } {
  const index = pages.findIndex((page) => page.path === path);
  if (index < 0) return {};
  const previous = pages[index - 1];
  const next = pages[index + 1];
  return { ...(previous ? { previous } : {}), ...(next ? { next } : {}) };
}
