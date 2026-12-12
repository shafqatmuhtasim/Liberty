import { useEffect, useRef } from "react";
import { shellLinkOf } from "./links";
import type { ShellLink } from "./links";

const plain = (event: MouseEvent): boolean => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** The link a click on one of the app's own anchors asked for, or null when the browser should follow it as usual. */
function ownLinkOf(event: MouseEvent): ShellLink | null {
  if (event.defaultPrevented || !plain(event) || !(event.target instanceof Element)) return null;
  const anchor = event.target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement) || (anchor.target !== "" && anchor.target !== "_self") || anchor.hasAttribute("download")) return null;
  return shellLinkOf(anchor.href, window.location.origin);
}

/**
 * The two ways a link reaches an open page without reloading it: a click on one of the app's own anchors (a result, a
 * review item, a message that points back), and the service worker handing over the notification that was tapped. The
 * worker waits for the reply: a page that answers has moved in place, one that stays silent is navigated instead.
 */
export function useLinkListeners(open: (link: ShellLink) => void): void {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = ownLinkOf(event);
      if (link === null) return;
      event.preventDefault();
      latest.current(link);
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      const sent = event.data;
      if (typeof sent !== "object" || sent === null || !("type" in sent) || sent.type !== "liberty:open" || !("url" in sent) || typeof sent.url !== "string") return;
      const link = shellLinkOf(sent.url, window.location.origin);
      if (link !== null) latest.current(link);
      event.ports[0]?.postMessage({ ok: link !== null });
    };
    document.addEventListener("click", onClick);
    const worker = "serviceWorker" in navigator ? navigator.serviceWorker : null;
    worker?.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("click", onClick);
      worker?.removeEventListener("message", onMessage);
    };
  }, []);
}
