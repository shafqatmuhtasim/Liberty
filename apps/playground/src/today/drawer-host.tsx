import { SHEET_QUERY } from "@liberty/ds";
import { useState } from "react";
import type { ReactNode } from "react";
import { DrawerContext, SetDrawerContext } from "./today-context";

/**
 * Owns whether Liber's drawer is open, above everything else. Toggling it re-renders this component and the few
 * that read it; the children are the same elements as before, so React does not render the rest of the screen at all.
 * On a phone the drawer is a sheet over the page, so it starts closed there.
 */
export function DrawerHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(() => !matchMedia(SHEET_QUERY).matches);
  return (
    <SetDrawerContext value={setOpen}>
      <DrawerContext value={{ open }}>{children}</DrawerContext>
    </SetDrawerContext>
  );
}
