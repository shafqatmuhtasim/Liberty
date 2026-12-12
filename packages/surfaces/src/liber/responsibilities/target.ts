import type { Briefing, Responsibility, ReviewItem } from "./wire";

/** What a link named in this panel: the thing to bring into view, or the plain reason it is not there. */
export type Target = { readonly key: string; readonly id: string; readonly row: number | null } | { readonly note: string };

/** How many open items a card lists, and how many briefings the list shows. A link can only name one that is on screen. */
const ITEMS_SHOWN = 10;
const BRIEFINGS_SHOWN = 5;

export const needsLookId = (responsibilityId: string): string => `needs-${responsibilityId}`;
export const responsibilityDomId = (id: string): string => `responsibility-${id}`;
export const BRIEFINGS_ID = "briefings";

/** The open items one responsibility's card lists, newest first as the server sent them. */
export function needsLook(items: readonly ReviewItem[], responsibilityId: string): readonly ReviewItem[] {
  return items.filter((item) => item.responsibilityId === responsibilityId && item.status === "open").slice(0, ITEMS_SHOWN);
}

export interface Named {
  readonly responsibility: string | null;
  readonly briefing: string | null;
  readonly item: string | null;
}

/**
 * Where on the page a link points. An item wins over a briefing, and a briefing over its responsibility, because each
 * is the more exact thing. `row` is the position inside the element with that `id`, or null for the element itself.
 */
export function targetOf(named: Named, shown: readonly Responsibility[], items: readonly ReviewItem[], briefings: readonly Briefing[]): Target | null {
  if (named.item !== null) {
    const item = items.find((each) => each.id === named.item);
    const row = item ? needsLook(items, item.responsibilityId).findIndex((each) => each.id === named.item) : -1;
    if (!item || row < 0 || !shown.some((r) => r.id === item.responsibilityId)) return { note: "That item is no longer waiting for you." };
    return { key: `item:${item.id}`, id: needsLookId(item.responsibilityId), row };
  }
  if (named.briefing !== null) {
    const row = briefings.slice(0, BRIEFINGS_SHOWN).findIndex((each) => each.id === named.briefing);
    return row < 0 ? { note: "That briefing is no longer listed." } : { key: `briefing:${named.briefing}`, id: BRIEFINGS_ID, row };
  }
  if (named.responsibility !== null) {
    return shown.some((r) => r.id === named.responsibility) ? { key: `responsibility:${named.responsibility}`, id: responsibilityDomId(named.responsibility), row: null } : { note: "That responsibility is no longer listed." };
  }
  return null;
}
