import { useLockdownStatus } from "@liberty/client";
import { Dot, Pill } from "@liberty/ds";
import { LockSimpleIcon, PlugsIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { SyncPill } from "../shell/chrome";
import { Sep } from "../shell/parts";
import { useNow } from "../shell/time";
import { ArmingConsole } from "./arming-console";
import { FocusCurtain } from "./focus-curtain";
import { GauntletPreview } from "./gauntlet-preview";
import { Lamp } from "./instrument";

/**
 * Lockdown: the same room after dark, always on the night ridge. Open, it is an arming console with a breaker;
 * thrown, it is a curtain with one clock on it.
 */
export function LockdownRoom() {
  const status = useLockdownStatus();
  const now = useNow(1000);
  const offline = status === "pc_offline";
  const lock = offline ? null : status.lock;
  const locked = lock?.state === "locked" ? lock : null;

  return (
    <section aria-label="Lockdown" className="relative mx-auto flex min-h-full w-full max-w-room flex-col px-12 pb-9 @max-room-narrow/horizon:px-5 max-sheet:pb-56">
      <div className="flex h-14 items-center gap-2.5">
        <Pill variant="glass" leading={<LockSimpleIcon size={15} weight={locked ? "fill" : "regular"} />}>
          <h1 className="font-medium text-ink">Lockdown</h1>
        </Pill>
        <span className="flex-1" />
        {offline ? (
          <Pill variant="glass" leading={<PlugsIcon size={14} />}>
            <span className="text-ink-2">PC offline</span>
          </Pill>
        ) : null}
        <SyncPill variant="glass" />
      </div>

      {locked ? (
        <FocusCurtain lock={locked} now={now} gauntlet={offline ? null : status.gauntlet} />
      ) : (
        <>
          <p className="mt-9 flex items-center gap-2 text-body-sm font-medium text-ink">
            <Lamp on={false} />
            Open
            <Sep />
            <span className="text-ink-2">{offline ? "Your PC is offline" : "Nothing is locked"}</span>
          </p>
          <ArmingConsole now={now} offline={offline} />
          <div className="mt-6">
            <GauntletPreview />
          </div>
        </>
      )}

      {offline ? null : (
        <footer className="mt-8 flex flex-wrap items-center gap-2">
          {status.enforcers.map((enforcer) => (
            <Pill key={enforcer.name} variant="glass" leading={<Dot variant={enforcer.healthy ? "positive" : "attention"} />}>
              <span className="text-ink-2">
                {enforcer.name} {enforcer.healthy ? "holding" : "needs a look"}
              </span>
            </Pill>
          ))}
          {status.integrity === "recovered" ? (
            <span className="flex items-center gap-1.5 text-caption text-ink-3">
              <ShieldCheckIcon size={13} aria-hidden="true" />
              The guard recovered its state after a restart. Nothing was loosened.
            </span>
          ) : null}
        </footer>
      )}
    </section>
  );
}
