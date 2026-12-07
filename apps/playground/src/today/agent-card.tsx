import { Card, Check, Counter, Dot, DotMatrix, cn } from "@liberty/ds";
import { TerminalIcon } from "@phosphor-icons/react";
import { clock, useNow } from "./clock";
import { MICRO } from "./data";
import { useToday } from "./today-context";

/** How long Claude Code has been at it. It is the only part of the card that ticks, so it is the only part that renders each second. */
function AgentTime() {
  const { state } = useToday();
  const now = useNow();
  return <Counter label="Claude Code has been working for" value={clock((now - state.agentStart) / 1000)} />;
}

/** While Claude Code works: what it is on, how busy it is, and a few small things you can do in the gaps. */
export function AgentCard() {
  const { state, dispatch } = useToday();
  return (
    <Card aria-label="While Claude Code works" role="group">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="material-tile grid size-8 shrink-0 place-items-center rounded-xs text-ink">
          <TerminalIcon size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-body-sm font-medium">While Claude Code works</h2>
          <p className="truncate text-label text-ink-2">Tracing the sign save path in VaultShop</p>
        </div>
        <AgentTime />
      </div>
      <DotMatrix label="Claude Code activity, last two minutes" className="mt-3.5 mb-1.5" />
      <p className="flex items-center gap-1.5 text-caption text-ink-3">
        <span>
          <b className="font-medium text-ink-2 tabular-nums">14</b> files read
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <b className="font-medium text-ink-2 tabular-nums">3</b> edits
        </span>
        <span className="flex-1" />
        <span>live</span>
        <Dot variant="live" />
      </p>
      <ul aria-label="While you wait" className="mt-2">
        {MICRO.slice(0, 2).map((item) => {
          const done = state.micro.includes(item.id);
          return (
            <li key={item.id} className="flex h-9 items-center gap-2.5 text-label">
              <Check
                label={item.title}
                checked={done}
                onCheckedChange={() => {
                  dispatch({ type: "micro", id: item.id });
                }}
              />
              <span className={cn("min-w-0 flex-1 text-body-sm", done && "text-ink-3")}>{item.title}</span>
              <span className="text-label text-ink-3 tabular-nums">{item.time}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
