import { useEffect, useState } from "react";

/**
 * Keeps something mounted for `exitMs` after `present` turns false, so its exit transition can
 * run. Turn `present` back on in that time and it stays: the transition reverses from where it
 * got to, because nothing was ever torn down.
 */
export function usePresence(present: boolean, exitMs: number): boolean {
  const [mounted, setMounted] = useState(present);
  if (present && !mounted) setMounted(true);
  useEffect(() => {
    if (present || !mounted) return;
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, exitMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [present, mounted, exitMs]);
  return mounted || present;
}
