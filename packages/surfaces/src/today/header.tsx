import type { ReactNode } from "react";
import { RoomHeader } from "../scenery/room-header";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { dateLine, greeting, useNow } from "../shell/time";

/**
 * The picture, 176px of it, with the greeting as the one big line and the day under it, and at the end one button:
 * Plan day. Nothing else sits on the photo but the sync state when it applies (and, on a phone, the pills that
 * stand in for the sidebar).
 */
export function TodayHeader({ actions }: { actions?: ReactNode }) {
  const { sceneryFor } = useShell();
  const now = useNow(30_000);
  return (
    <div className="[--scenery-max:--spacing(44)] [--scenery-min:--spacing(44)] [--scenery-narrow:--spacing(44)]">
      <RoomHeader
        scenery={sceneryFor("today")}
        top={<TopBar />}
        head={
          <>
            <div className="min-w-0 flex-1">
              <h1 className="text-title-md text-ink @max-scenery-narrow:text-title group-data-[ink=light]/scenery:text-ink-photo group-data-[ink=light]/scenery:glow-title">
                {greeting(now)}
              </h1>
              <p className="text-body-sm text-ink-art group-data-[ink=light]/scenery:text-ink-photo/92 group-data-[ink=light]/scenery:glow-subtitle">{dateLine(now)}</p>
            </div>
            {actions}
          </>
        }
      />
    </div>
  );
}
