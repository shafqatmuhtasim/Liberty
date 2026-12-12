import { useItems } from "@liberty/client";
import { useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomBody } from "../shell/parts";
import { localDay } from "../shell/time";
import { CleanStart } from "./clean-start";
import { CommandCenter } from "./command-center";
import { TodayHeader } from "./header";
import { PlanDay } from "./plan-day";
import { ReviewView } from "./review";

type TodayView = "today" | "review";

/**
 * Today: the picture with the greeting and one button, Plan day, whose panel holds your energy, the check-in and the
 * ask to Liber. Under it, one plain canvas: priorities and tasks beside habits and the hours. The check-in swaps the
 * canvas for today's check-in and the week, with a way straight back.
 */
export function TodayRoom() {
  const { setViewContext } = useShell();
  const [view, setView] = useState<TodayView>("today");
  const today = localDay();
  const checkedIn = useItems("check_in").some((item) => item.fields.on === today);
  // A workspace with no Space and no task yet gets the first-day canvas instead of empty sections.
  const spaces = useItems("space");
  const tasks = useItems("task");
  const fresh = spaces.length === 0 && tasks.length === 0;

  useEffect(() => {
    setViewContext({ tab: view === "review" ? "Check-in" : null });
  }, [setViewContext, view]);

  return (
    <>
      <TodayHeader
        actions={
          fresh ? null : (
            <PlanDay
              checkedIn={checkedIn}
              onCheckIn={() => {
                setView("review");
              }}
            />
          )
        }
      />
      <RoomBody>
        <div key={view} className="arrive">
          {fresh ? (
            <CleanStart />
          ) : view === "today" ? (
            <CommandCenter />
          ) : (
            <ReviewView
              onBack={() => {
                setView("today");
              }}
            />
          )}
        </div>
      </RoomBody>
    </>
  );
}
