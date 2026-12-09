import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Segmented, Select, SpaceOrb, cn, toast } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { archive, create, instantFromMs } from "@liberty/domain";
import { CalendarPlusIcon, ClockIcon, PushPinIcon, TrashIcon, WarningIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { Tag, Tally } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { isOpen } from "../shell/tasks";
import type { Task } from "../shell/tasks";
import { dateLine, hhmm, useNow } from "../shell/time";
import { WorkbenchSection } from "../shell/workbench";
import type { Block } from "./day";
import { blocksOn, dayStartMs, endOf, minutesWords, nextFreeSlot, nextQuarter, overlaps, parseClock, placeBlocks, startOf } from "./day";
import { usePlan } from "./plan";

/** One hour of the canvas, in rem. A half-hour block is two lines tall. */
const HOUR_REM = 4.5;
const MIN_BLOCK_REM = 2.25;
const QUICK_MINUTES = 60;

const LENGTHS = [
  { value: "30", label: "30m", ariaLabel: "30 minutes" },
  { value: "45", label: "45m", ariaLabel: "45 minutes" },
  { value: "60", label: "60m", ariaLabel: "60 minutes" },
  { value: "90", label: "90m", ariaLabel: "90 minutes" },
  { value: "120", label: "120m", ariaLabel: "120 minutes" },
] as const;

const FLEX = [
  { value: "fixed", label: "Fixed" },
  { value: "movable", label: "Movable" },
] as const;

type Flex = (typeof FLEX)[number]["value"];

const hourLabel = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

function SpaceDot({ spaceId }: { spaceId: SpaceId }) {
  const space = useItems("space").find((each) => each.id === spaceId);
  if (!space) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.25">
      <SpaceOrb space={orbOf(space)} size="xs" />
      <span className="truncate">{space.fields.name}</span>
    </span>
  );
}

/** One block on the canvas: a bar for fixed or movable, its words, its times and a way to take it off the day. */
function BlockCard({ block, now, style }: { block: Block; now: number; style: CSSProperties }) {
  const commit = useCommit();
  const start = startOf(block);
  const end = endOf(block);
  const past = end <= now;
  const current = start <= now && now < end;
  const fixed = block.fields.flex === "fixed";
  const roomy = block.fields.minutes >= 45;
  const notes = block.body.trim();
  const times = `${hhmm(start)}–${hhmm(end)}`;
  return (
    <li
      aria-label={`${block.fields.title}, ${hhmm(start)} to ${hhmm(end)}, ${fixed ? "fixed" : "movable"}`}
      aria-current={current ? "time" : undefined}
      style={style}
      className={cn(
        "group/block absolute flex overflow-hidden rounded-md bg-raised shadow-raised transition-[opacity,box-shadow] duration-hover ease-out hover-fine:shadow-lifted",
        past && "opacity-55 hover-fine:opacity-100",
        current && "shadow-selected",
      )}
    >
      <span aria-hidden="true" className={cn("w-1 shrink-0", fixed ? "bg-ink" : "bg-line-2")} />
      <div className={cn("flex min-w-0 flex-1 gap-2 ps-3 pe-1", roomy ? "flex-col justify-start py-2" : "items-center")}>
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-body-sm font-medium text-ink">{block.fields.title}</p>
            {roomy ? (
              <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-3">
                <span className="tabular-nums">{times}</span>
                <span className="rounded-full bg-sunken px-1.75 py-px font-medium text-ink-2 shadow-hairline tabular-nums">{minutesWords(block.fields.minutes)}</span>
                <span>{fixed ? "Fixed" : "Movable"}</span>
                {block.spaceId ? <SpaceDot spaceId={block.spaceId} /> : null}
              </p>
            ) : null}
          </div>
          {roomy ? null : <span className="shrink-0 pt-px text-caption text-ink-3 tabular-nums">{times}</span>}
          <IconButton
            label={`Take “${block.fields.title}” off the day`}
            icon={<TrashIcon />}
            onClick={() => {
              void commit(`Removed “${block.fields.title}”`, archive(block));
            }}
          />
        </div>
        {roomy && notes && block.fields.minutes >= 75 ? <p className="line-clamp-2 pe-2 text-caption text-ink-2">{notes}</p> : null}
      </div>
    </li>
  );
}

/**
 * The day as a canvas: quiet hour guides down the side, every block where it falls and as long as it runs (side by
 * side where they overlap), and a terracotta line for now.
 */
function DayCanvas({ blocks, now }: { blocks: readonly Block[]; now: number }) {
  const midnight = dayStartMs(now);
  const minuteOf = (ms: number) => (ms - midnight) / 60_000;
  const nowHour = Math.floor(minuteOf(now) / 60);
  const first = Math.max(0, Math.min(7, nowHour, ...blocks.map((block) => Math.floor(minuteOf(startOf(block)) / 60))));
  const last = Math.min(24, Math.max(22, nowHour + 1, ...blocks.map((block) => Math.ceil(minuteOf(endOf(block)) / 60))));
  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const remAt = (minute: number) => ((minute - first * 60) / 60) * HOUR_REM;
  const scheduled = blocks.reduce((sum, block) => sum + block.fields.minutes, 0);
  const left = Math.max(0, 24 * 60 - minuteOf(now) - blocks.filter((block) => endOf(block) > now).reduce((sum, block) => sum + (endOf(block) - Math.max(now, startOf(block))) / 60_000, 0));
  const fixed = blocks.filter((block) => block.fields.flex === "fixed").length;

  return (
    <Card padding="none" clip>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-line px-5 py-4 max-sheet:px-3.5">
        <div className="min-w-0 flex-1">
          <p className="text-body-lg font-medium tracking-tight text-ink">{dateLine(now)}</p>
          <p className="mt-0.5 text-label text-ink-3 tabular-nums">
            {blocks.length === 0
              ? "Nothing blocked yet. Add a block, or let Liber shape the day."
              : `${String(blocks.length)} ${blocks.length === 1 ? "block" : "blocks"} · ${minutesWords(scheduled)} scheduled · ${minutesWords(left)} open before midnight`}
          </p>
        </div>
        <div className="flex items-center gap-4 text-caption text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-1 rounded-full bg-ink" />
            Fixed <span className="tabular-nums">{fixed}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-1 rounded-full bg-line-2" />
            Movable <span className="tabular-nums">{blocks.length - fixed}</span>
          </span>
        </div>
      </div>
      <div className="px-3 py-5 max-sheet:px-1.5">
        <div className="relative" style={{ height: `${String((last - first) * HOUR_REM)}rem` }}>
          {hours.map((hour) => (
            <div key={hour} aria-hidden="true" className="pointer-events-none absolute inset-x-0" style={{ top: `${String((hour - first) * HOUR_REM)}rem` }}>
              <span className="absolute start-0 w-14 -translate-y-1/2 pe-3 text-end text-caption text-ink-3 tabular-nums">{hourLabel(hour)}</span>
              <span className={cn("absolute start-16 end-0 h-px", hour < nowHour ? "bg-line" : "bg-line-2")} />
            </div>
          ))}
          {hours.slice(0, -1).map((hour) => (
            <span
              key={`half-${String(hour)}`}
              aria-hidden="true"
              className="pointer-events-none absolute start-16 end-0 h-px bg-wash"
              style={{ top: `${String((hour - first + 0.5) * HOUR_REM)}rem` }}
            />
          ))}

          <ol aria-label="Today’s blocks" className="absolute inset-y-0 start-17 end-1">
            {placeBlocks(blocks).map(({ block, lane, lanes }) => {
              const top = remAt(minuteOf(startOf(block)));
              const height = Math.max(MIN_BLOCK_REM, (block.fields.minutes / 60) * HOUR_REM - 0.15);
              return (
                <BlockCard
                  key={block.id}
                  block={block}
                  now={now}
                  style={{
                    top: `${String(top + 0.075)}rem`,
                    height: `${String(height)}rem`,
                    left: `calc(${String((lane / lanes) * 100)}% + 0.125rem)`,
                    width: `calc(${String(100 / lanes)}% - 0.25rem)`,
                  }}
                />
              );
            })}
          </ol>

          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-10" style={{ top: `${String(remAt(minuteOf(now)))}rem` }}>
            <span className="absolute start-0 flex w-15.5 -translate-y-1/2 justify-end pe-1.5">
              <span className="rounded-full bg-accent px-1.75 py-px text-micro font-medium text-white tabular-nums">{hhmm(now)}</span>
            </span>
            <span className="absolute start-16 end-0 h-0.5 -translate-y-1/2 rounded-full bg-accent" />
            <span className="absolute start-16 size-2.5 -translate-1/2 rounded-full bg-accent shadow-halo" />
          </div>
        </div>
      </div>
    </Card>
  );
}

function Labelled({ id, label, children, className }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-caption font-medium text-ink-3">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A real time block in a few fields: what, when, how long, where and whether it can move. */
function AddBlock({ blocks, now }: { blocks: readonly Block[]; now: number }) {
  const commit = useCommit();
  const spaces = useItems("space");
  const id = useId();
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(() => hhmm(nextFreeSlot(blocks, 60, now) ?? nextQuarter(now)));
  const [length, setLength] = useState<string>("60");
  const [spaceId, setSpaceId] = useState("");
  const [flex, setFlex] = useState<Flex>("movable");
  const [notes, setNotes] = useState("");

  const minutes = Number(length);
  const startMinute = parseClock(start);
  const from = startMinute === null ? null : dayStartMs(now) + startMinute * 60_000;
  const to = from === null ? null : from + minutes * 60_000;
  const clash = from !== null && to !== null ? blocks.find((block) => overlaps(from, to, block)) : undefined;
  const ready = title.trim().length > 0 && from !== null;

  const submit = () => {
    if (!ready || from === null) return;
    const name = title.trim();
    const space = spaces.find((each) => each.id === spaceId);
    void commit(`Blocked ${hhmm(from)} · ${name}`, create("event", space ? space.id : null, { title: name, start: instantFromMs(from), minutes, flex }, notes.trim()));
    setTitle("");
    setNotes("");
    setStart(hhmm(to ?? from));
  };

  return (
    <Card padding="none">
      <form
        aria-label="Add a time block"
        className="flex flex-col gap-4 px-5 pt-4.5 pb-5 max-sheet:px-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Labelled id={`${id}-title`} label="What">
          <Field id={`${id}-title`} label="Block title" placeholder="Deep work: checkout flow" autoComplete="off" value={title} onChange={(event) => {
              setTitle(event.target.value);
            }}
            className="w-full"
          />
        </Labelled>
        <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-3">
          <Labelled id={`${id}-start`} label="Starts">
            <Field
              id={`${id}-start`}
              label="Start time"
              placeholder="14:00"
              inputMode="numeric"
              autoComplete="off"
              value={start}
              onChange={(event) => {
                setStart(event.target.value.slice(0, 5));
              }}
              className="w-full"
            />
          </Labelled>
          <Labelled id={`${id}-space`} label="Space">
            <Select
              id={`${id}-space`}
              label="Space"
              value={spaceId}
              onValueChange={setSpaceId}
              options={[{ value: "", label: "No Space" }, ...spaces.map((space) => ({ value: space.id, label: space.fields.name }))]}
              className="w-full"
            />
          </Labelled>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-3">How long</span>
          <Segmented label="Block length" value={length} options={LENGTHS} onValueChange={setLength} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Fixed or movable" value={flex} options={FLEX} onValueChange={(value) => {
              setFlex(value === "fixed" ? "fixed" : "movable");
            }}
          />
          <span className="text-caption text-ink-3">{flex === "fixed" ? "Fixed holds its time." : "Liber may move it to fit the day."}</span>
        </div>
        <Labelled id={`${id}-notes`} label="Notes">
          <Field id={`${id}-notes`} label="Notes" placeholder="Optional" autoComplete="off" maxLength={240} value={notes} onChange={(event) => {
              setNotes(event.target.value);
            }}
            className="w-full"
          />
        </Labelled>

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <p className="min-w-0 flex-1 text-label tabular-nums">
            {from === null ? (
              <span className="text-attention-text">Write the start as 14:00.</span>
            ) : clash ? (
              <span className="inline-flex items-center gap-1.5 text-attention-text">
                <WarningIcon size={14} aria-hidden="true" />
                Overlaps “{clash.fields.title}” at {hhmm(startOf(clash))}
              </span>
            ) : (
              <span className="text-ink-2">
                {hhmm(from)} → {hhmm(to ?? from)} <span className="text-ink-3">· {minutesWords(minutes)}</span>
              </span>
            )}
          </p>
          <Button type="submit" variant="primary" size="sm" icon={<CalendarPlusIcon />} disabled={!ready}>
            Add block
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Today's pinned and open tasks, each one press from an hour on the canvas, in the next free gap. */
function QuickBlock({ blocks, now }: { blocks: readonly Block[]; now: number }) {
  const commit = useCommit();
  const { pinned } = usePlan();
  const tasks = useItems("task").filter(isOpen);
  const ordered = [...pinned.map((id) => tasks.find((task) => task.id === id)).filter((task): task is Task => task !== undefined), ...tasks.filter((task) => !pinned.includes(task.id))].slice(0, 7);
  const placed = (task: Task) => blocks.find((block) => block.fields.title === task.fields.title);

  const block = (task: Task) => {
    const at = nextFreeSlot(blocks, QUICK_MINUTES, now);
    if (at === null) {
      toast("No free hour left today. Tomorrow is a fresh canvas.");
      return;
    }
    void commit(
      `Blocked ${hhmm(at)} · ${task.fields.title}`,
      create("event", task.spaceId, { title: task.fields.title, start: instantFromMs(at), minutes: QUICK_MINUTES, flex: "movable" }, "Blocked from the task queue."),
    );
  };

  return (
    <Card padding="none" clip>
      {ordered.length > 0 ? (
        <ul aria-label="Tasks to block" className="flex flex-col">
          {ordered.map((task) => {
            const there = placed(task);
            const isPinned = pinned.includes(task.id);
            return (
              <li key={task.id} className="flex min-h-14 items-center gap-3 border-t border-line py-2.5 ps-4.5 pe-3 first:border-t-0 max-sheet:ps-3.5">
                <span aria-hidden="true" className={cn("inline-grid shrink-0", isPinned ? "text-ink" : "text-ink-4")}>
                  <PushPinIcon size={14} weight={isPinned ? "fill" : "regular"} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-medium text-ink">{task.fields.title}</p>
                  <p className="mt-0.5 flex items-center gap-2 text-caption text-ink-3">
                    {isPinned ? <span>Pinned today</span> : <span>Open</span>}
                    {task.spaceId ? <SpaceDot spaceId={task.spaceId} /> : null}
                  </p>
                </div>
                {there ? (
                  <Tag icon={<ClockIcon size={12} />}>
                    <span className="tabular-nums">{hhmm(startOf(there))}</span>
                  </Tag>
                ) : (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      block(task);
                    }}
                  >
                    Block 60m
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4.5 py-5 text-label text-ink-3">No open tasks to block. Add some on the Today tab.</p>
      )}
    </Card>
  );
}

/** The day's shape on the left; on the right, a console that adds real blocks and turns tasks into time. */
export function TimelineTab() {
  const now = useNow(30_000);
  const blocks = blocksOn(useItems("event"), now);
  const free = nextFreeSlot(blocks, QUICK_MINUTES, now);
  return (
    <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
      <WorkbenchSection title="Day schedule" description="Fixed blocks hold their time. Movable ones are where Liber has room to shuffle.">
        <DayCanvas blocks={blocks} now={now} />
      </WorkbenchSection>
      <div className="flex min-w-0 flex-col gap-9">
        <WorkbenchSection title="Add a time block" description="Commits a real block to the day.">
          <AddBlock blocks={blocks} now={now} />
        </WorkbenchSection>
        <WorkbenchSection
          title="Quick-block tasks"
          description="One press puts a task in the next free hour."
          actions={<Tally>{free === null ? "Day full" : `Next free ${hhmm(free)}`}</Tally>}
        >
          <QuickBlock blocks={blocks} now={now} />
        </WorkbenchSection>
      </div>
    </div>
  );
}
