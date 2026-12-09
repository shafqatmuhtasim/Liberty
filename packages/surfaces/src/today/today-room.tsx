import { useItems } from "@liberty/client";
import { Button, TabPanel, Tabs } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import { CalendarDotsIcon, HeartbeatIcon, SparkleIcon, SunHorizonIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomBody } from "../shell/parts";
import { isOpen } from "../shell/tasks";
import { localDay } from "../shell/time";
import { CommandCenter } from "./command-center";
import { blocksOn } from "./day";
import { TodayHeader } from "./header";
import { ReviewTab } from "./review-tab";
import { TimelineTab } from "./timeline-tab";

type TodayTab = "today" | "timeline" | "review";

const TABS_ID = "today";
const TAB_KEY = "liberty.today.tab";
const TAB_NAME: Readonly<Record<TodayTab, string>> = { today: "Today", timeline: "Timeline", review: "Daily Review & Pulse" };
const isTodayTab = (id: string | null): id is TodayTab => id === "today" || id === "timeline" || id === "review";

const PLAN_DAY =
  "Plan my day with me: read my energy check-in, today's three, my open tasks and the time blocks already on my timeline, then propose a realistic schedule of blocks I can accept.";

/** The tab you were on, kept on this device between visits. */
function useTodayTab(): [TodayTab, (tab: TodayTab) => void] {
  const [tab, setTab] = useState<TodayTab>(() => {
    try {
      const saved = window.localStorage.getItem(TAB_KEY);
      return isTodayTab(saved) ? saved : "today";
    } catch {
      return "today";
    }
  });
  const choose = (next: TodayTab) => {
    setTab(next);
    try {
      window.localStorage.setItem(TAB_KEY, next);
    } catch {
      // A remembered tab is a convenience; the room works without it.
    }
  };
  return [tab, choose];
}

/**
 * Today: the picture, the greeting and your energy across the top, then a hairline row of three tabs on the wide
 * canvas. Today is the command center, Timeline blocks out the hours, and Daily Review & Pulse checks in and reads
 * the week.
 */
export function TodayRoom() {
  const { setViewContext, ask } = useShell();
  const [tab, setTab] = useTodayTab();
  const today = localDay();
  const open = useItems("task").filter(isOpen).length;
  const blocks = blocksOn(useItems("event")).length;
  const checkedIn = useItems("check_in").some((item) => item.fields.on === today);

  useEffect(() => {
    setViewContext({ tab: TAB_NAME[tab] });
  }, [setViewContext, tab]);

  const items: TabItem[] = [
    { id: "today", label: TAB_NAME.today, icon: <SunHorizonIcon />, count: open },
    { id: "timeline", label: TAB_NAME.timeline, icon: <CalendarDotsIcon />, count: blocks },
    { id: "review", label: TAB_NAME.review, icon: <HeartbeatIcon />, dot: !checkedIn, dotLabel: "Not checked in yet" },
  ];

  return (
    <>
      <TodayHeader />
      <div className="sticky top-0 z-10 bg-glass shadow-rule-bottom backdrop-blur-glass">
        <div className="mx-auto w-full max-w-room px-9 @max-room-narrow/horizon:px-4">
          <Tabs
            id={TABS_ID}
            label="Today sections"
            items={items}
            value={tab}
            rule={false}
            onValueChange={(id) => {
              if (isTodayTab(id)) setTab(id);
            }}
            className="-ms-2.5"
            trailing={
              <Button
                variant="secondary"
                size="sm"
                icon={<SparkleIcon />}
                onClick={() => {
                  ask(PLAN_DAY);
                }}
                className="@max-room-narrow/horizon:hidden"
              >
                Plan day with Liber
              </Button>
            }
          />
        </div>
      </div>
      <RoomBody>
        <TabPanel tabs={TABS_ID} value={tab}>
          <div key={tab} className="arrive pt-3.5">
            {tab === "today" ? <CommandCenter /> : tab === "timeline" ? <TimelineTab /> : <ReviewTab />}
          </div>
        </TabPanel>
      </RoomBody>
    </>
  );
}
