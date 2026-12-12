import { useItems } from "@liberty/client";
import { AddRow, Button, Field, IconButton, PinIcon, Popover, ROW_EXTRA, Row, Rows, Select, XIcon, cn } from "@liberty/ds";
import { archive, create, edit, instantFromMs } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { hhmm, useNow } from "../shell/time";
import type { Block } from "./day";
import { blocksOn, dayStartMs, endOf, minutesWords, nextFreeSlot, nextQuarter, overlaps, parseClock, startOf } from "./day";
import { Heading } from "./heading";

const LENGTHS = [
  { value: "30", label: "30m" },
  { value: "45", label: "45m" },
  { value: "60", label: "1h" },
  { value: "90", label: "1h 30m" },
  { value: "120", label: "2h" },
] as const;

/**
 * "Add a block" as the last row of the schedule. The row takes the name; the start and the length sit at its end as one
 * quiet range (14:00–15:00) that opens a small panel. A block lands movable, and the lock on its row fixes it.
 */
function AddBlock({ blocks, now }: { blocks: readonly Block[]; now: number }) {
  const commit = useCommit();
  const [start, setStart] = useState<string | null>(null);
  const [length, setLength] = useState("60");
  const [picking, setPicking] = useState(false);

  const shownStart = start ?? hhmm(nextFreeSlot(blocks, 60, now) ?? nextQuarter(now));
  const minutes = Number(length);
  const startMinute = parseClock(shownStart);
  const from = startMinute === null ? null : dayStartMs(now) + startMinute * 60_000;
  const to = from === null ? null : from + minutes * 60_000;
  const clash = from !== null && to !== null ? blocks.find((block) => overlaps(from, to, block)) : undefined;

  return (
    <AddRow
      label="Add a block"
      inputLabel="Block title"
      holding={picking}
      onAdd={(name) => {
        if (from === null) return false;
        void commit(`Blocked ${hhmm(from)} · ${name}`, create("event", null, { title: name, start: instantFromMs(from), minutes, flex: "movable" }, ""));
        setStart(hhmm(to ?? from));
      }}
      extra={
        <Popover
          label="Start and length"
          size="sm"
          align="end"
          open={picking}
          onOpenChange={setPicking}
          trigger={
            <Button variant="text" size="xs" aria-label="Start and length" className="-me-2.5">
              <span className="tabular-nums">{from === null || to === null ? shownStart : `${hhmm(from)}–${hhmm(to)}`}</span>
            </Button>
          }
        >
          <Popover.Header title="When" />
          <div className="flex flex-col gap-2.5 px-2.5 pb-2.5">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="w-14 text-label text-ink-3">
                Starts
              </span>
              <Field
                label="Start time"
                placeholder="14:00"
                inputMode="numeric"
                autoComplete="off"
                value={shownStart}
                onChange={(event) => {
                  setStart(event.target.value.slice(0, 5));
                }}
                className="w-24"
              />
            </div>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="w-14 text-label text-ink-3">
                Length
              </span>
              <Select label="Length" value={length} options={LENGTHS} onValueChange={setLength} className="w-28" />
            </div>
          </div>
        </Popover>
      }
      note={
        from === null ? (
          <span className="text-attention-text">Use a time like 14:00.</span>
        ) : clash ? (
          <span className="text-attention-text tabular-nums">
            Overlaps “{clash.fields.title}” at {hhmm(startOf(clash))}
          </span>
        ) : null
      }
    />
  );
}

/** One block: its start, its name, and at the end its Space and length. Fix it in place, or take it off the day, from the hover actions. */
function BlockRow({ block, now }: { block: Block; now: number }) {
  const commit = useCommit();
  const space = useItems("space").find((each) => each.id === block.spaceId);
  const start = startOf(block);
  const end = endOf(block);
  const past = end <= now;
  const current = start <= now && now < end;
  const fixed = block.fields.flex === "fixed";
  const title = block.fields.title;
  return (
    <Row
      aria-current={current ? "time" : undefined}
      arrive
      dimmed={past}
      leading={
        <time className={cn("w-11 shrink-0 tabular-nums", current ? "text-accent-text" : "text-ink-3")}>
          {hhmm(start)}
        </time>
      }
      title={title}
      meta={
        <>
          {current ? <span className="text-accent-text">Now</span> : null}
          {fixed ? <span className={ROW_EXTRA}>Fixed</span> : null}
          {space ? <span className={cn("truncate", ROW_EXTRA)}>{space.fields.name}</span> : null}
          <span>{minutesWords(block.fields.minutes)}</span>
        </>
      }
      actionsLabel={`More for “${title}”`}
      actions={
        <>
          <IconButton
            label={fixed ? `Let “${title}” move` : `Fix “${title}” in place`}
            pressed={fixed}
            size="xs"
            shape="square"
            icon={<PinIcon filled={fixed} />}
            onClick={() => {
              void commit(fixed ? `“${title}” can move` : `“${title}” is fixed`, edit(block, { flex: fixed ? "movable" : "fixed" }));
            }}
          />
          <IconButton
            label={`Remove “${title}”`}
            size="xs"
            shape="square"
            icon={<XIcon />}
            onClick={() => {
              void commit(`Removed “${title}”`, archive(block));
            }}
          />
        </>
      }
    />
  );
}

/** Today's blocks as plain rows: time, name, and a quiet end. The current block is marked in its time, and "Add a block" ends the list. */
export function Schedule() {
  const now = useNow(30_000);
  const blocks = blocksOn(useItems("event"), now);
  return (
    <section aria-label="Schedule">
      <Heading title="Schedule" />
      <Rows label="Today’s blocks">
        {blocks.map((block) => (
          <BlockRow key={block.id} block={block} now={now} />
        ))}
        <AddBlock blocks={blocks} now={now} />
      </Rows>
    </section>
  );
}
