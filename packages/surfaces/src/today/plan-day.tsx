import { useItems } from "@liberty/client";
import { Button, Dot, NavItem, Popover, Segmented } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { create, edit } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { localDay } from "../shell/time";

export type Energy = Item<"check_in">["fields"]["energy"];

export const ENERGY: readonly { readonly value: Energy; readonly label: string; readonly short: string }[] = [
  { value: "low_battery", label: "Low battery", short: "Low" },
  { value: "normal", label: "Normal", short: "Normal" },
  { value: "full_send", label: "Full send", short: "Full send" },
];

export const isEnergy = (value: string): value is Energy => ENERGY.some((option) => option.value === value);

const PLAN_DAY =
  "Plan my day with me: read my energy check-in, today's three, my open tasks and the time blocks already on my schedule, then propose a realistic schedule of blocks I can accept.";

/**
 * Today's energy, as the check-in it writes. A choice made here is today's check-in: it makes one, or changes the one
 * there is. Opening the popover puts focus on the group, which on its own must not choose anything, so a change is
 * only taken once the popover has settled.
 */
function EnergyChoice() {
  const commit = useCommit();
  const checkIn = useItems("check_in").find((item) => item.fields.on === localDay());
  const energy = checkIn?.fields.energy;
  const settled = useRef(false);
  useEffect(() => {
    const handle = window.setTimeout(() => {
      settled.current = true;
    }, 200);
    return () => {
      window.clearTimeout(handle);
    };
  }, []);

  const choose = (value: string) => {
    if (!settled.current || !isEnergy(value) || value === energy) return;
    const label = ENERGY.find((option) => option.value === value)?.label ?? value;
    void commit(`Energy: ${label}`, checkIn ? edit(checkIn, { energy: value }) : create("check_in", null, { on: localDay(), energy: value, mood: null }));
  };

  return (
    <Segmented
      label="Energy today"
      value={energy ?? ""}
      options={ENERGY.map((option) => ({ value: option.value, label: option.short, ariaLabel: option.label }))}
      onValueChange={choose}
      block
    />
  );
}

export interface PlanDayProps {
  /** Today's check-in is done, so its row carries no marker. */
  readonly checkedIn: boolean;
  /** Open the check-in view. */
  readonly onCheckIn: () => void;
}

/**
 * Plan day, the room's one button. It opens a small panel: how your energy is, a way into the check-in, and the
 * single primary action, asking Liber to plan the day.
 */
export function PlanDay({ checkedIn, onCheckIn }: PlanDayProps) {
  const { ask } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <Popover
      label="Plan day"
      size="sm"
      side="bottom"
      align="end"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="raised" size="md">
          Plan day
        </Button>
      }
    >
      <Popover.Header title="How’s your energy?" />
      <div className="px-1 pb-2">
        <EnergyChoice />
      </div>
      <NavItem
        label="Check in"
        trailing={checkedIn ? "Done today" : <Dot variant="attention" label="Not checked in yet" />}
        onClick={() => {
          setOpen(false);
          onCheckIn();
        }}
      />
      <div className="px-1 pt-2 pb-1">
        <Button
          variant="primary"
          size="md"
          className="w-full"
          onClick={() => {
            setOpen(false);
            ask(PLAN_DAY);
          }}
        >
          Plan my day with Liber
        </Button>
      </div>
    </Popover>
  );
}
