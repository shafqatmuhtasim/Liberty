import { useItems } from "@liberty/client";
import { CheckCircleIcon, Dot, Pill, SparkIcon } from "@liberty/ds";
import { useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomBody } from "../shell/parts";
import { localDay } from "../shell/time";
import { CleanStart } from "./clean-start";
import { CommandCenter } from "./command-center";
import { TodayHeader } from "./header";
import { ReviewView } from "./review";

type TodayView = "today" | "review";

const PLAN_DAY =
  "Plan my day with me: read my energy check-in, today's three, my open tasks and the time blocks already on my schedule, then propose a realistic schedule of blocks I can accept.";

/**
 * Today: the picture, the greeting and your energy across the top, with Plan day and Check-in at the end of the
 * head. Under it, one canvas: priorities and tasks beside the hours, habits and anything Liber is waiting on.
 * Check-in swaps the canvas for today's check-in and the week, with a way straight back.
 */
export function TodayRoom() {
  const { setViewContext, ask } = useShell();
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
          <>
            <Pill
              as="button"
              variant="glass"
              leading={<SparkIcon size={15} />}
              onClick={() => {
                ask(PLAN_DAY);
              }}
            >
              <span className="text-ink">Plan day</span>
            </Pill>
            <Pill
              as="button"
              variant="glass"
              aria-pressed={view === "review"}
              leading={<CheckCircleIcon size={15} filled={view === "review"} />}
              onClick={() => {
                setView((last) => (last === "review" ? "today" : "review"));
              }}
            >
              <span className="inline-flex items-center gap-2 text-ink">
                Check-in
                {checkedIn ? null : <Dot variant="accent" label="Not checked in yet" />}
              </span>
            </Pill>
          </>
          )
        }
      />
      <RoomBody>
        <div key={view} className="arrive pt-2">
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
