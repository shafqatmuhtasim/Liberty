import { cn } from "@liberty/ds";
import { useNow } from "./clock";
import { useToday } from "./today-context";

type Day = "kept" | "fold" | "open" | "now";

/** How the week has gone: four kept, one folded, today in progress. */
const WEEK: readonly { day: string; state: Day }[] = [
  { day: "Tue", state: "kept" },
  { day: "Wed", state: "kept" },
  { day: "Thu", state: "fold" },
  { day: "Fri", state: "kept" },
  { day: "Sat", state: "kept" },
  { day: "Sun", state: "open" },
  { day: "Mon", state: "now" },
];

const CELL: Readonly<Record<Day, string>> = {
  kept: "bg-obsidian-300 shadow-tile",
  fold: "bg-sunken shadow-[inset_0_0_0_1.5px_var(--color-accent-text)]",
  open: "bg-sunken shadow-well",
  now: "meter-cell",
};

/** Liber's weekly review, in Lockdown's drawer: the days you held the line and the one you folded. */
export function WeekCard() {
  const { state } = useToday();
  const now = useNow();
  const minutes = state.lock ? Math.max(0, Math.floor((now - state.lock.since) / 60_000)) : 0;
  return (
    <section aria-label="Locks this week" className="mx-3.5 mb-2 rounded-md bg-wash p-3.5 shadow-hairline">
      <div className="flex items-baseline justify-between text-caption text-ink-2">
        <h2 className="text-label font-medium text-ink">This week</h2>
        <span>
          <span className="tabular-nums">4</span> kept, <span className="tabular-nums">1</span> folded
        </span>
      </div>
      <ul className="mt-3 grid grid-cols-7 gap-1">
        {WEEK.map(({ day, state }) => (
          <li key={day} className={cn("flex flex-col items-center gap-1.5 text-micro text-ink-3", state === "now" && "text-ink")}>
            <i
              aria-hidden="true"
              {...(state === "now" ? { "data-on": "" } : {})}
              className={cn("block h-6.5 w-full rounded-2xs", CELL[state])}
            />
            {day}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-caption text-ink-3">
        Thursday you folded 22 minutes in. Today you’re at <span className="tabular-nums">{minutes}</span>.
      </p>
    </section>
  );
}
