import { Card } from "@liberty/ds";
import { PLAN } from "./data";
import { PlanRow } from "./plan-row";
import { SectionHead, Tally } from "./parts";
import { useToday } from "./today-context";

const WORDS = ["Nothing", "One thing", "Two small things", "Three things", "Four things"] as const;

/** Today's plan, in the order of the energy you chose, as one card of rows. */
export function PlanList({ showStart = true }: { showStart?: boolean }) {
  const { state } = useToday();
  return (
    <ul aria-label="Today’s plan" className="flex flex-col">
      {PLAN[state.energy].map((id) => (
        <PlanRow key={id} id={id} showStart={showStart} />
      ))}
    </ul>
  );
}

export function PlanSection() {
  const { state } = useToday();
  const total = PLAN[state.energy].length;
  const finished = PLAN[state.energy].filter((id) => state.done.includes(id)).length;
  return (
    <section aria-label="Plan">
      <SectionHead title={WORDS[total] ?? "Today"}>
        <Tally>
          {finished} of {total}
        </Tally>
      </SectionHead>
      <Card padding="none" clip>
        <PlanList />
      </Card>
    </section>
  );
}
