import { Button, Check, SpaceOrb, cn } from "@liberty/ds";
import { ArrowCounterClockwiseIcon, PlayIcon } from "@phosphor-icons/react";
import { PLAN, PRIORITIES, ROOMS } from "./data";
import { Sep, Tag } from "./parts";
import { useToday } from "./today-context";

/** One thing on today's plan: a check, what it is, where it lives and how long, and on the right what you can do next. */
export function PlanRow({ id, showStart = true }: { id: string; showStart?: boolean }) {
  const { state, api } = useToday();
  const priority = PRIORITIES[id];
  if (!priority) return null;
  const done = state.done.includes(id);
  const shrunk = state.shrunk.includes(id);
  const start = showStart && PLAN[state.energy].find((each) => !state.done.includes(each)) === id;
  const when = id === "gym" ? (state.gymLater ? "18:00" : "17:00") : undefined;
  return (
    <li
      data-done={done}
      className="arrive flex min-h-17 items-center gap-3.5 py-3.75 ps-4.5 pe-4 shadow-[inset_0_1px_0_var(--color-line)] first:shadow-none max-sheet:min-h-15 max-sheet:gap-3 max-sheet:py-3.25 max-sheet:ps-3.5 max-sheet:pe-3.5"
    >
      <Check
        label={`Mark done: ${priority.title}`}
        checked={done}
        onCheckedChange={() => {
          api.toggleDone(id);
        }}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-body font-medium transition-[color] duration-hover ease-out", done && "text-ink-3")}>{priority.title}</p>
        <p className="mt-0.75 flex flex-wrap items-center gap-x-1.75 gap-y-0.5 text-label text-ink-2">
          <SpaceOrb space={priority.space} size="sm" />
          <span>{ROOMS[priority.space].name}</span>
          {when ? null : priority.length ? <Sep /> : null}
          {when ? null : priority.length ? <span className="tabular-nums">{priority.length}</span> : null}
          {priority.tag && !done ? (
            <span className="ms-1 max-sheet:hidden">
              <Tag icon={<ArrowCounterClockwiseIcon size={12} />}>{priority.tag}</Tag>
            </span>
          ) : null}
        </p>
        {shrunk && !done ? (
          <p className="arrive mt-2.5 rounded-sm bg-sunken px-2.75 py-2.25 text-label text-ink-2">
            <strong className="block text-caption font-strong text-ink">First five minutes</strong> {priority.first}
          </p>
        ) : null}
      </div>
      {done ? null : start ? (
        <Button
          variant="primary"
          size="sm"
          icon={<PlayIcon size={13} weight="fill" />}
          onClick={() => {
            api.startTimer(priority.title);
          }}
        >
          Start
        </Button>
      ) : id === "reply" ? (
        <Button
          variant="secondary"
          size="xs"
          className="max-sheet:hidden"
          onClick={() => {
            api.go("zitemaker");
          }}
        >
          Open draft
        </Button>
      ) : when ? (
        <span className="text-label text-ink-2 tabular-nums">{when}</span>
      ) : null}
    </li>
  );
}
