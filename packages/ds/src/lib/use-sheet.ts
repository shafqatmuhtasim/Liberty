import { useSyncExternalStore } from "react";
import { SHEET_QUERY } from "./timing";

function subscribe(onChange: () => void): () => void {
  const list = matchMedia(SHEET_QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return matchMedia(SHEET_QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

/** Live "the window is a phone": 640px and below, where the drawer is a sheet and the rail a bottom bar. */
export function useSheet(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
