import { Segmented, SceneryTitle } from "@liberty/ds";
import { BatteryFullIcon, BatteryLowIcon, BatteryMediumIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { startTransition, useOptimistic } from "react";
import { ENERGY, ENERGY_LINE, NOW } from "./data";
import { RoomHeader } from "./room-header";
import { SleepCard, SleepStrip } from "./sleep-card";
import { useToday } from "./today-context";
import type { Energy } from "./types";
import { sceneryById } from "../scenery/images";

const BATTERY: Readonly<Record<Energy, ReactNode>> = {
  low: <BatteryLowIcon size={16} />,
  normal: <BatteryMediumIcon size={16} />,
  full: <BatteryFullIcon size={16} />,
};

const SHORT: Readonly<Record<Energy, string>> = { low: "Low", normal: "Normal", full: "Full send" };

/** The greeting, the day and the energy you have, over the picture. A narrow room puts the sleep and the energy under it. */
export function TodayHeader() {
  const { state, dispatch } = useToday();
  const [energy, setEnergy] = useOptimistic(state.energy);
  const light = sceneryById(state.scenes.today ?? "").ink === "light";
  const choose = (value: string) => {
    startTransition(() => {
      setEnergy(value as Energy);
      dispatch({ type: "energy", value: value as Energy });
    });
  };
  const switcher = (short: boolean, className: string, label: string) => (
    <Segmented
      label={label}
      variant={light ? "glass" : "sunken"}
      value={energy}
      options={ENERGY.map((option) => ({
        value: option.value,
        label: (
          <span className="inline-flex items-center justify-center gap-1.5">
            {BATTERY[option.value]}
            {short ? SHORT[option.value] : option.label}
          </span>
        ),
      }))}
      onValueChange={choose}
      className={className}
    />
  );
  return (
    <RoomHeader
      head={
        <>
          <div className="min-w-0 flex-1">
            <p className="mb-2.5 flex items-center gap-2 text-label text-ink-art group-data-[ink=light]/scenery:text-ink-inverse group-data-[ink=light]/scenery:glow-subtitle">
              <span>{NOW.date}</span>
              <span aria-hidden="true" className="size-0.75 rounded-full bg-current opacity-70" />
              <time className="tabular-nums">{NOW.time}</time>
            </p>
            <SceneryTitle title="Good morning." subtitle={ENERGY_LINE[state.energy]} />
            {switcher(false, "mt-5 @max-scenery-narrow:hidden", "Energy today")}
          </div>
          <SleepCard />
          <div className="flex basis-full flex-col gap-3 @min-scenery-narrow:hidden">
            <SleepStrip />
            {switcher(true, "w-full!", "Energy today")}
          </div>
        </>
      }
    />
  );
}
