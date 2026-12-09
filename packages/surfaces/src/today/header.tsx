import { useItems } from "@liberty/client";
import { SceneryTitle, Segmented } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { create, edit } from "@liberty/domain";
import { BatteryFullIcon, BatteryLowIcon, BatteryMediumIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { RoomHeader } from "../scenery/room-header";
import { sceneryById } from "../scenery/images";
import { useCommit } from "../shell/actions";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { dateLine, greeting, hhmm, localDay, useNow } from "../shell/time";

export type Energy = Item<"check_in">["fields"]["energy"];

export const ENERGY: readonly { readonly value: Energy; readonly label: string; readonly short: string; readonly icon: ReactNode }[] = [
  { value: "low_battery", label: "Low battery", short: "Low", icon: <BatteryLowIcon size={16} /> },
  { value: "normal", label: "Normal", short: "Normal", icon: <BatteryMediumIcon size={16} /> },
  { value: "full_send", label: "Full send", short: "Full send", icon: <BatteryFullIcon size={16} /> },
];

const ENERGY_LINE: Readonly<Record<Energy | "unset", string>> = {
  unset: "Set your energy for today.",
  low_battery: "Low energy. Keep it light.",
  normal: "Steady pace. Three priorities.",
  full_send: "High energy. Start with the hardest task.",
};

export const isEnergy = (value: string): value is Energy => ENERGY.some((option) => option.value === value);

/**
 * The day, the greeting and the energy you have, over the picture, with the room's few actions at the end of the
 * head. Choosing energy writes today's check-in.
 */
export function TodayHeader({ actions }: { actions?: ReactNode }) {
  const { sceneryFor } = useShell();
  const commit = useCommit();
  const now = useNow(30_000);
  const today = localDay(now);
  const checkIn = useItems("check_in").find((item) => item.fields.on === today);
  const energy = checkIn?.fields.energy;
  const light = sceneryById(sceneryFor("today")).ink === "light";

  const choose = (value: string) => {
    if (!isEnergy(value) || value === energy) return;
    const label = ENERGY.find((option) => option.value === value)?.label ?? value;
    void commit(`Energy: ${label}`, checkIn ? edit(checkIn, { energy: value }) : create("check_in", null, { on: today, energy: value, mood: null }));
  };

  const switcher = (short: boolean, className: string) => (
    <Segmented
      label="Energy today"
      variant={light ? "glass" : "sunken"}
      value={energy ?? ""}
      options={ENERGY.map((option) => ({
        value: option.value,
        label: (
          <span className="inline-flex items-center justify-center gap-1.5">
            {option.icon}
            {short ? option.short : option.label}
          </span>
        ),
      }))}
      onValueChange={choose}
      className={className}
    />
  );

  return (
    <RoomHeader
      scenery={sceneryFor("today")}
      top={<TopBar room="today" />}
      head={
        <>
          <div className="min-w-0 flex-1">
            <p className="mb-2.5 flex items-center gap-2 text-label text-ink-art group-data-[ink=light]/scenery:text-ink-inverse group-data-[ink=light]/scenery:glow-subtitle">
              <span>{dateLine(now)}</span>
              <span aria-hidden="true" className="size-0.75 rounded-full bg-current opacity-70" />
              <time className="tabular-nums">{hhmm(now)}</time>
            </p>
            <SceneryTitle title={greeting(now)} subtitle={ENERGY_LINE[energy ?? "unset"]} />
            {switcher(false, "mt-5 @max-scenery-narrow:hidden")}
            {switcher(true, "mt-4 w-full @min-scenery-narrow:hidden")}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2 pb-1">{actions}</div> : null}
        </>
      }
    />
  );
}
