import { Button, Check, IconButton, cn } from "@liberty/ds";
import { PlayIcon, ScissorsIcon } from "@phosphor-icons/react";
import { PLAN, PRIORITIES, ROOMS } from "./data";
import { SpaceMonogram } from "./space-glyph";
import { useToday } from "./today-context";

export type PlanDensity = "roomy" | "compact";

/** One thing on today's plan: a check, what it is, where it lives, a way to shrink it and, for the first open one, Start. */
export function PlanRow({
  id,
  density = "roomy",
  showStart = true,
  className,
}: {
  id: string;
  density?: PlanDensity;
  showStart?: boolean;
  className?: string;
}) {
  const { state, api, dispatch } = useToday();
  const priority = PRIORITIES[id];
  if (!priority) return null;
  const room = ROOMS[priority.space];
  const done = state.done.includes(id);
  const shrunk = state.shrunk.includes(id);
  const start = showStart && PLAN[state.energy].find((each) => !state.done.includes(each)) === id;
  const meta =
    id === "gym" ? `${state.gymLater ? "18:00" : "17:00"}, ${state.gymLater ? "moved after your short night" : "your usual slot"}` : priority.meta;
  return (
    <li
      data-done={done}
      className={cn(
        "arrive grid items-start gap-x-3.5 rounded-xl py-3.75 ps-4 pe-3.5",
        start ? "grid-cols-[auto_minmax(0,1fr)_auto_auto] max-sheet:grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]",
        density === "roomy" ? "bg-raised shadow-raised" : "bg-surface",
        className,
      )}
    >
      <Check
        label={`Mark done: ${priority.title}`}
        checked={done}
        onCheckedChange={() => {
          api.toggleDone(id);
        }}
        className="mt-px"
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-body-lg leading-snug font-medium transition-[color] duration-hover ease-out",
            done && "text-ink-3 line-through decoration-1",
          )}
        >
          {priority.title}
        </p>
        <p className="mt-1.25 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-label text-ink-3">
          <SpaceMonogram space={priority.space} size="xs" />
          <span>{room.name}</span>
          {density === "roomy" ? <span className="ms-1.5">{meta}</span> : null}
        </p>
        {shrunk ? (
          <p className="arrive mt-2.5 rounded-sm bg-sunken px-2.75 py-2.25 text-label text-ink-2">
            <strong className="block text-caption font-strong text-ink">First five minutes</strong> {priority.first}
          </p>
        ) : null}
      </div>
      {done ? null : (
        <IconButton
          label="Make it smaller"
          icon={<ScissorsIcon size={17} />}
          pressed={shrunk}
          className="-my-1.25"
          onClick={() => {
            dispatch({ type: "shrink", id });
          }}
        />
      )}
      {start ? (
        <Button
          variant="primary"
          size="sm"
          icon={<PlayIcon size={12} weight="fill" />}
          className="-my-1.25 -ms-2 max-sheet:col-start-2 max-sheet:row-start-2 max-sheet:my-0 max-sheet:ms-0 max-sheet:mt-3 max-sheet:justify-self-start"
          onClick={() => {
            api.startTimer(priority.title);
          }}
        >
          Start
        </Button>
      ) : null}
    </li>
  );
}
