import { Counter, Dot, Meter, Pill, Segmented, SlideSwitch, SpaceOrb, cn, toast } from "@liberty/ds";
import { HandPalmIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { clock, hhmm, useNow } from "./clock";
import { Gauntlet } from "./gauntlet";
import { HELD, PRESETS } from "./data";
import { useToday } from "./today-context";
import type { Preset } from "./types";

/** The clock, with its seconds a shade quieter: the hours and minutes are what you are waiting for. */
function BigClock({ value, label, muted = false }: { value: string; label: string; muted?: boolean }) {
  const head = value.slice(0, -3);
  const tail = value.slice(-3);
  return (
    <div className={cn("mt-4.5 flex", muted ? "text-ink-3" : "text-ink")}>
      <Counter size="xl" label={label} value={head} />
      <Counter size="xl" tone="quiet" value={tail} aria-hidden="true" />
    </div>
  );
}

/** Claude Code had been tracing the sign bug for seven minutes when the switch was thrown. */
const TRACED_BEFORE = 428;

/** Minutes you can ask for in each preset, for the clock before the switch is thrown. */
function presetSeconds(preset: Preset, now: number): number {
  if (preset === "45") return 45 * 60;
  const target = new Date(now);
  target.setHours(preset === "noon" ? 12 : 23, 30, 0, 0);
  if (target.getTime() <= now) target.setDate(target.getDate() + 1);
  return Math.round((target.getTime() - now) / 1000);
}

/** Lockdown: the same room after dark, built around one physical switch. */
export function LockdownRoom() {
  const { state, api, dispatch } = useToday();
  const now = useNow();
  const lock = state.lock;
  const locked = lock !== null;
  const since = lock?.since ?? now;
  const until = lock?.until ?? now + presetSeconds(state.preset, now) * 1000;
  const total = until - since;
  const share = locked ? Math.min(100, Math.max(0, ((now - since) / total) * 100)) : 0;
  const minutesIn = Math.max(0, Math.floor((now - since) / 60_000));
  const left = locked ? (until - now) / 1000 : presetSeconds(state.preset, now);

  return (
    <section aria-label="Lockdown" className="relative flex min-h-full flex-col px-12 pb-7.5 @max-room-narrow/horizon:px-5 max-sheet:pb-5">
      <div className="flex h-14 items-center gap-2.5 text-label">
        <h1 className="flex items-center gap-2 font-medium text-ink">
          <LockSimpleIcon size={16} aria-hidden="true" />
          Lockdown
        </h1>
        <span className="flex-1" />
        <Pill variant="glass" leading={<Dot variant="live" />}>
          <span className="font-medium text-ink">Claude Code</span>
          <span className="text-ink-2 max-sheet:hidden">still tracing</span>
          <Counter label="Claude Code has been working for" value={clock((now - since) / 1000 + TRACED_BEFORE)} />
        </Pill>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
        <SlideSwitch
          label="Lockdown breaker"
          checked={locked}
          onCheckedChange={(next) => {
            if (next) api.engage();
            else toast("It doesn’t lift. That’s the point.");
          }}
        >
          <b className="text-body-sm font-semibold tracking-tight">{locked ? "Locked in" : "Ready to lock in"}</b>
          <small className="flex items-center gap-1.5 text-label text-ink-2">
            {locked ? (
              <>
                <SpaceOrb space="minecraft" size="xs" />
                Minecraft · VaultShop sign fix
              </>
            ) : (
              "Throw the switch"
            )}
          </small>
        </SlideSwitch>
        {locked ? null : (
          <Segmented
            label="How long"
            value={state.preset}
            options={PRESETS.map((preset) => ({ value: preset.value, label: preset.label }))}
            onValueChange={(value) => {
              dispatch({ type: "preset", value: value as Preset });
            }}
          />
        )}
      </div>

      <BigClock value={clock(left)} label={locked ? "Time left locked in" : "How long the lock will last"} muted={!locked} />
      <p className="mt-3.5 text-body text-ink-2">
        {locked ? (
          <>
            Opens by itself at <b className="font-medium text-ink tabular-nums">{hhmm(until)}</b>. You threw the switch at{" "}
            <span className="tabular-nums">{hhmm(since)}</span>, <span className="tabular-nums">{minutesIn}</span> minutes ago.
          </>
        ) : (
          <>
            Throw the switch to lock in until <b className="font-medium text-ink tabular-nums">{hhmm(until)}</b>. Everything noisy goes dark, and Claude Code’s updates still come through.
          </>
        )}
      </p>

      <Meter
        label={locked ? "Time into the lock" : "The lock, not started"}
        value={share}
        segments={56}
        {...(locked ? { now: share } : {})}
        valueText={locked ? `${String(minutesIn)} minutes of ${String(Math.round(total / 60_000))}` : "Not started"}
        labels={{ start: hhmm(since), ...(locked ? { now: `Now ${hhmm(now)}` } : {}), end: hhmm(until) }}
        className="mt-6.5"
      />

      <ul
        aria-label={locked ? `Held until ${hhmm(until)}` : "What goes dark"}
        className="mt-6 grid grid-cols-[auto_repeat(4,1fr)] items-stretch overflow-hidden rounded-md bg-glass shadow-hairline backdrop-blur-glass max-sheet:grid-cols-2"
      >
        <li className="flex min-h-14 items-center gap-2 ps-3.5 pe-4 text-label text-ink-2 max-sheet:col-span-2 max-sheet:min-h-10 max-sheet:shadow-[inset_0_-1px_0_var(--color-line)]">
          <HandPalmIcon size={16} aria-hidden="true" />
          {locked ? "Held" : "Goes dark"}
        </li>
        {HELD.map((item) => (
          <li key={item.name} className="flex min-h-14 flex-col justify-center gap-px px-3.5 py-2.5 shadow-[inset_1px_0_0_var(--color-line)]">
            <b className="text-label font-medium">{item.name}</b>
            <small className={cn("text-caption", item.hot && locked ? "text-attention-text" : "text-ink-3")}>{locked ? item.note : "Ready"}</small>
          </li>
        ))}
      </ul>

      {lock ? (
        <Gauntlet lock={lock} />
      ) : (
        <p className="mt-auto pt-6 text-caption text-ink-3">Leaving early is slow and a little humiliating, on purpose. It goes in your weekly review.</p>
      )}
    </section>
  );
}
