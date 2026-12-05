import { Button, Card } from "@liberty/ds";
import { MicroQueue } from "./micro";
import { SectionHead } from "./parts";
import { DaySection, PlanSection } from "./plan";
import { SignalCard } from "./signal-card";
import { SleepChart } from "./sleep-chart";
import { useToday } from "./today-context";

/** The plan is the page: today on the left, what is waiting and what is wearing you down on the right. */
export function TodayRoom() {
  const { state, api } = useToday();
  const urgent = state.signals.filter((signal) => signal.urgent);
  return (
    <div className="grid grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)] items-start gap-8 @max-room-narrow/horizon:grid-cols-1">
      <section aria-label="Plan" className="stagger [--i:1]">
        <PlanSection />
        <DaySection />
      </section>
      <section aria-label="Waiting" className="stagger [--i:3]">
        <SectionHead title="While you wait" />
        <MicroQueue />
        <SectionHead title="Wants you" className="mt-7">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              api.go("inbox");
            }}
          >
            Open inbox
          </Button>
        </SectionHead>
        <div className="flex flex-col gap-2">
          {urgent.length > 0 ? urgent.map((signal) => <SignalCard key={signal.id} signal={signal} />) : <p className="text-ink-3">Nothing urgent. Nice.</p>}
        </div>
        <SectionHead title="Sleep" className="mt-7" />
        <Card>
          <SleepChart />
        </Card>
      </section>
    </div>
  );
}
