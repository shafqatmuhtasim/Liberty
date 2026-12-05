import { Card, Check, Counter, Dot, cn } from "@liberty/ds";
import { clock, useNow } from "./clock";
import { MICRO } from "./data";
import { useToday } from "./today-context";

/** While the agents work: what they are on, and a few small things you can do in the gaps. */
export function MicroQueue() {
  const { state, dispatch } = useToday();
  const now = useNow();
  return (
    <Card padding="none">
      <div className="p-1.5">
        <div className="flex items-center gap-2.5 rounded-sm bg-sunken px-2.75 py-2.5 text-label text-ink-2">
          <Dot variant="live" />
          <p className="min-w-0 flex-1">
            <strong className="font-strong text-ink">Claude Code</strong> is tracing the sign save path
          </p>
          <Counter label="Claude Code has been working for" value={clock((now - state.agentStart) / 1000)} />
        </div>
        <ul aria-label="While you wait" className="px-2 py-1">
          {MICRO.map((item) => {
            const done = state.micro.includes(item.id);
            return (
              <li key={item.id} className="flex items-center gap-3.25 py-2.25 text-body-sm">
                <Check
                  label={item.title}
                  checked={done}
                  onCheckedChange={() => {
                    dispatch({ type: "micro", id: item.id });
                  }}
                />
                <span className={cn("min-w-0 flex-1", done && "text-ink-3 line-through")}>{item.title}</span>
                <span className="text-caption text-ink-3 tabular-nums">{item.time}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
