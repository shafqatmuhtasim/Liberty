import { useEffect, useRef } from "react";

/** What a revealed row looks like. A list applies it to its rows; the row only has to be marked current. */
export const REVEALED = "[&_[aria-current=true]]:bg-sunken";

/** The element a link points at: the one with this `id`, or its `row`th row. */
export function elementOf(id: string, row: number | null): HTMLElement | null {
  const host = document.getElementById(id);
  if (host === null || row === null) return host;
  const child = (host.querySelector("ul") ?? host).children[row];
  return child instanceof HTMLElement ? child : null;
}

/**
 * Brings the one thing a link named into view, marks it current and gives it keyboard focus, once per link. It waits
 * for the page to have the data, and for the element to exist, so a link that arrives before the list loads still lands.
 */
export function useReveal(key: string | null, ready: boolean, find: () => HTMLElement | null): void {
  const done = useRef<string | null>(null);
  const marked = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (key === null || !ready || done.current === key) return;
    const element = find();
    if (element === null) return;
    done.current = key;
    marked.current?.removeAttribute("aria-current");
    marked.current = element;
    element.setAttribute("aria-current", "true");
    element.tabIndex = -1;
    element.scrollIntoView({ block: "center" });
    element.focus({ preventScroll: true });
  });
}
