import { useSyncExternalStore } from "react";

export interface Route {
  /** The path after the hash, without a trailing slash: "/", "/colors", "/component/button". */
  path: string;
  /** The hash as typed, for pages that say what was not found. */
  hash: string;
}

/** Hash routes: #/ (Introduction), #/colors, #/component/<name>, #/today and so on. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").replace(/\/+$/, "") || "/";
  return { path: path.startsWith("/") ? path : `/${path}`, hash };
}

/** The address of a page, from its path. */
export function hrefOf(path: string): string {
  return `#${path}`;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function getHash(): string {
  return window.location.hash;
}

function getServerHash(): string {
  return "";
}

/** The hash as a string, so a consumer re-renders on every navigation. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, getHash, getServerHash);
}

/** The current route, updated on every hashchange. */
export function useRoute(): Route {
  return parseRoute(useHash());
}
