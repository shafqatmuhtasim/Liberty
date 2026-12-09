import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Select, SpaceOrb, cn } from "@liberty/ds";
import { archive, create, edit, instantFromMs } from "@liberty/domain";
import { LockSimpleIcon, LockSimpleOpenIcon, PlusIcon, WarningIcon, XIcon } from "@phosphor-icons/react";
import { Fragment, useState } from "react";
import { useCommit } from "../shell/actions";
import { SectionHead, Tally } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { hhmm, useNow } from "../shell/time";
import type { Block } from "./day";
import { blocksOn, dayStartMs, endOf, minutesWords, nextFreeSlot, nextQuarter, overlaps, parseClock, startOf } from "./day";

const LENGTHS = [
  { value: "30", label: "30m" },
  { value: "45", label: "45m" },
  { value: "60", label: "1h" },
  { value: "90", label: "1h 30m" },
  { value: "120", label: "2h" },
] as const;

/** A new block in one line: what, when and how long. It lands movable; the lock on its row fixes it. */
function AddBlock({ blocks, now, onDone }: { blocks: readonly Block[]; now: number; onDone: () => void }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(() => hhmm(nextFreeSlot(blocks, 60, now) ?? nextQuarter(now)));
  const [length, setLength] = useState("60");

  const minutes = Number(length);
  const startMinute = parseClock(start);
  const from = startMinute === null ? null : dayStartMs(now) + startMinute * 60_000;
  const to = from === null ? null : from + minutes * 60_000;
  const clash = from !== null && to !== null ? blocks.find((block) => overlaps(from, to, block)) : undefined;
  const ready = title.trim().length > 0 && from !== null;

  return (
    <form
      aria-label="Add a time block"
      className="arrive flex flex-col gap-2.5 border-b border-line bg-wash px-4 pt-3.5 pb-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || from === null) return;
        const name = title.trim();
        void commit(`Blocked ${hhmm(from)} · ${name}`, create("event", null, { title: name, start: instantFromMs(from), minutes, flex: "movable" }, ""));
        setTitle("");
        setStart(hhmm(to ?? from));
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onDone();
      }}
    >
      <Field
        label="Block title"
        placeholder="What's the block for?"
        autoComplete="off"
        autoFocus
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="w-full"
      />
      <div className="flex items-center gap-2">
        <Field
          label="Start time"
          placeholder="14:00"
          inputMode="numeric"
          autoComplete="off"
          value={start}
          onChange={(event) => {
            setStart(event.target.value.slice(0, 5));
          }}
          className="w-20"
        />
        <Select label="Length" value={length} options={LENGTHS} onValueChange={setLength} className="w-28" />
        <Button type="submit" variant="primary" icon={<PlusIcon />} disabled={!ready} className="ms-auto">
          Add
        </Button>
      </div>
      <p className="min-h-4.5 text-caption tabular-nums">
        {from === null ? (
          <span className="text-attention-text">Use a time like 14:00.</span>
        ) : clash ? (
          <span className="inline-flex items-center gap-1.5 text-attention-text">
            <WarningIcon size={12} aria-hidden="true" />
            Overlaps “{clash.fields.title}” at {hhmm(startOf(clash))}
          </span>
        ) : (
          <span className="text-ink-3">
            {hhmm(from)}–{hhmm(to ?? from)}
          </span>
        )}
      </p>
    </form>
  );
}

/** The terracotta line for now, between the block that ended and the one to come. */
function NowLine({ now }: { now: number }) {
  return (
    <li aria-hidden="true" className="relative z-10 -my-px flex h-0 items-center ps-3 pe-4">
      <span className="rounded-full bg-accent px-1.5 text-micro font-medium text-white tabular-nums">{hhmm(now)}</span>
      <span className="h-px flex-1 bg-accent" />
    </li>
  );
}

/** One block: its start, a bar that is dark when fixed, its name and length, a lock to fix or free it, and a way off the day. */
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
    <li
      aria-current={current ? "time" : undefined}
      className={cn("flex min-h-13 items-center gap-3 border-t border-line py-2 ps-4.5 pe-2 first:border-t-0 max-sheet:ps-3.5", current && "bg-accent-soft")}
    >
      <span className={cn("w-10 shrink-0 text-label font-medium tabular-nums", past ? "text-ink-3" : "text-ink")}>{hhmm(start)}</span>
      <span aria-hidden="true" className={cn("h-7 w-0.75 shrink-0 rounded-full", current ? "bg-accent" : fixed ? "bg-ink" : "bg-line-2")} />
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-body-sm font-medium", past ? "text-ink-3" : "text-ink")}>{title}</p>
        <p className="flex min-w-0 items-center gap-1.5 text-caption text-ink-3 tabular-nums">
          <span>
            {hhmm(end)} · {minutesWords(block.fields.minutes)}
          </span>
          {space ? (
            <>
              <SpaceOrb space={orbOf(space)} size="xs" />
              <span className="truncate">{space.fields.name}</span>
            </>
          ) : null}
        </p>
      </div>
      <IconButton
        label={fixed ? `Let “${title}” move` : `Fix “${title}” in place`}
        pressed={fixed}
        icon={fixed ? <LockSimpleIcon weight="fill" /> : <LockSimpleOpenIcon />}
        onClick={() => {
          void commit(fixed ? `“${title}” can move` : `“${title}” is fixed`, edit(block, { flex: fixed ? "movable" : "fixed" }));
        }}
      />
      <IconButton
        label={`Take “${title}” off the day`}
        icon={<XIcon />}
        onClick={() => {
          void commit(`Removed “${title}”`, archive(block));
        }}
      />
    </li>
  );
}

/** Today's blocks as a short list beside the day's work, with now marked in place and a one-line form to add one. */
export function Schedule() {
  const now = useNow(30_000);
  const blocks = blocksOn(useItems("event"), now);
  const [adding, setAdding] = useState(false);
  const scheduled = blocks.reduce((sum, block) => sum + block.fields.minutes, 0);
  const anyCurrent = blocks.some((block) => startOf(block) <= now && now < endOf(block));
  const nextIndex = anyCurrent ? -1 : blocks.findIndex((block) => startOf(block) > now);

  return (
    <section aria-label="Schedule">
      <SectionHead title="Schedule">
        <span className="flex items-center gap-2">
          {blocks.length > 0 ? <Tally>{minutesWords(scheduled)}</Tally> : null}
          <Button
            variant="ghost"
            size="xs"
            icon={<PlusIcon />}
            aria-expanded={adding}
            onClick={() => {
              setAdding((last) => !last);
            }}
          >
            {adding ? "Done" : "Add block"}
          </Button>
        </span>
      </SectionHead>
      <Card padding="none" clip>
        {adding ? (
          <AddBlock
            blocks={blocks}
            now={now}
            onDone={() => {
              setAdding(false);
            }}
          />
        ) : null}
        {blocks.length > 0 ? (
          <ol aria-label="Today’s blocks" className="flex flex-col">
            {blocks.map((block, index) => (
              <Fragment key={block.id}>
                {index > 0 && index === nextIndex ? <NowLine now={now} /> : null}
                <BlockRow block={block} now={now} />
              </Fragment>
            ))}
          </ol>
        ) : (
          <p className="px-4.5 py-4 text-label text-ink-3 max-sheet:px-3.5">Nothing blocked yet.</p>
        )}
      </Card>
    </section>
  );
}

