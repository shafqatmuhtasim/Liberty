import { AgentCard } from "./agent-card";
import { PlanSection } from "./plan";
import { SignalCard } from "./signal-card";
import { useToday } from "./today-context";

/** The plan is the page: three things, then what Claude Code is doing and what the outside world wants. */
export function TodayRoom() {
  const { state } = useToday();
  const [first, second] = state.signals.filter((signal) => signal.urgent);
  return (
    <div className="flex flex-col gap-5.5">
      <PlanSection />
      <div className="grid grid-cols-[1.08fr_1fr] items-start gap-3.5 @max-room-narrow/horizon:grid-cols-1">
        <AgentCard />
        {first ? (
          <SignalCard signal={first} next={second} />
        ) : (
          <p className="rounded-lg bg-sunken p-4 text-label text-ink-3 shadow-hairline">Nothing from outside needs you right now.</p>
        )}
      </div>
    </div>
  );
}
