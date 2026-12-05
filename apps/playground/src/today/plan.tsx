import { Timeline, TimelineItem } from "@liberty/ds";
import { NOW, PLAN, TIMELINE } from "./data";
import { PlanRow } from "./plan-row";
import type { PlanDensity } from "./plan-row";
import { SectionHead } from "./parts";
import { SpaceMonogram } from "./space-glyph";
import { useToday } from "./today-context";

/** Today's plan, in the order of the energy you chose. */
export function PlanList({ density = "roomy", showStart = true }: { density?: PlanDensity; showStart?: boolean }) {
  const { state } = useToday();
  return (
    <ul aria-label="Today’s plan" className="flex flex-col gap-2">
      {PLAN[state.energy].map((id) => (
        <PlanRow key={id} id={id} density={density} showStart={showStart} />
      ))}
    </ul>
  );
}

export function PlanSection() {
  const { state } = useToday();
  const total = PLAN[state.energy].length;
  const finished = PLAN[state.energy].filter((id) => state.done.includes(id)).length;
  return (
    <>
      <SectionHead title="Today’s plan">
        <span className="text-body-sm text-ink-3">
          {finished} of {total} done
        </span>
      </SectionHead>
      <PlanList />
    </>
  );
}

/** The day, hour by hour, with a blue row for now. Gym moves with the plan. */
export function DaySection() {
  const { state } = useToday();
  const rows = TIMELINE.map((item) => (item.gym ? { ...item, at: state.gymLater ? 18 : 17, time: state.gymLater ? "18:00" : "17:00" } : item));
  return (
    <>
      <SectionHead title="The day" className="mt-7" />
      <Timeline label="The day">
        {rows.flatMap((item, index) => {
          const row = (
            <TimelineItem
              key={item.time}
              time={item.time}
              title={item.title}
              state={item.at < NOW.at ? "past" : "future"}
              {...(item.note ? { note: item.note } : {})}
              {...(item.space ? { leading: <SpaceMonogram space={item.space} size="xs" /> } : {})}
            />
          );
          return index === 0 ? [row, <TimelineItem key="now" time={NOW.time} title="Now" state="now" />] : [row];
        })}
      </Timeline>
    </>
  );
}
