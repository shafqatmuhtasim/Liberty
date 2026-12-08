import { Button, Card, Field, Meter, Tile, cn, toast } from "@liberty/ds";
import type { AnyOp, Instant, Item, ItemId, SubskillId } from "@liberty/domain";
import { claimSlot, create, deriveMastery, edit, isSkillGraph, parseSkillGraph } from "@liberty/domain";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { SectionHead, Tally } from "../shell/parts";
import { valueWords } from "../shell/words";

type Track = Item<"skill_track">;
type Slots = Item<"learn_slots">;
type Attempt = Item<"attempt">;
export type SlotName = "first" | "second";

const SLOTS: readonly { readonly name: SlotName; readonly label: string }[] = [
  { name: "first", label: "Slot 1" },
  { name: "second", label: "Slot 2" },
];

/** Average level across a track's subskills, 0 to 5. */
export function averageLevel(track: Track, attempts: readonly Attempt[], now: Instant): number {
  const graph = track.fields.graph;
  if (graph.subskills.length === 0) return 0;
  const mastery = deriveMastery(graph, attempts.filter((a) => a.fields.track === track.id), now);
  return graph.subskills.reduce((sum, s) => sum + (mastery.get(s.id)?.level ?? 0), 0) / graph.subskills.length;
}

/** The op that puts `track` into `slot`, making the singleton if there is none yet. */
function intoSlot(slots: Slots | undefined, track: ItemId<"skill_track">, slot: SlotName): AnyOp {
  if (!slots) return create("learn_slots", null, slot === "first" ? { first: track, second: null } : { first: null, second: track });
  const other = slot === "first" ? slots.fields.second : slots.fields.first;
  // Moving a track between slots frees the one it came from, so it is never in both.
  const clear = other === track ? (slot === "first" ? { second: null } : { first: null }) : {};
  return edit(slots, slot === "first" ? { first: track, ...clear } : { second: track, ...clear });
}

const BLANK = ["", "", "", ""] as const;
const ROLES = ["First foundation", "Second foundation", "The core skill", "Applying it for real"] as const;

/**
 * A new track from four subskills: two foundations that both feed a core skill, which feeds applying it. Parsed by
 * the domain's own skill-graph parser, so what lands is a real acyclic graph; it takes a free slot if there is one.
 */
function NewTrack({ slots, onDone }: { slots: Slots | undefined; onDone: (id: ItemId<"skill_track">) => void }) {
  const commit = useCommit();
  const [goal, setGoal] = useState("");
  const [names, setNames] = useState<readonly string[]>(BLANK);
  const ready = goal.trim() !== "" && names.every((name) => name.trim() !== "");

  const make = () => {
    const ids = names.map((_, index) => `s${String(index + 1)}` as SubskillId);
    const [a, b, c, d] = ids;
    const graph = parseSkillGraph({
      subskills: ids.map((id, index) => ({ id, name: names[index]?.trim() ?? id })),
      edges: [
        { from: a, to: c, encompass: 0.6 },
        { from: b, to: c, encompass: 0.5 },
        { from: c, to: d, encompass: 0.8 },
      ],
    });
    if (!isSkillGraph(graph)) {
      toast(graph[0]);
      return;
    }
    const track = create("skill_track", null, { goal: goal.trim(), graph, phase: "diagnosing" });
    const free: SlotName | null = !slots || slots.fields.first === null ? "first" : slots.fields.second === null ? "second" : null;
    const ops: [AnyOp, ...AnyOp[]] = free ? [track, intoSlot(slots, track.id, free)] : [track];
    void commit(`New track: ${goal.trim()}`, ...ops);
    onDone(track.id);
  };

  return (
    <div className="arrive">
    <Card padding="none">
      <form
        className="flex flex-col gap-3 p-4.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) make();
        }}
      >
        <Field
          label="What do you want to be able to do?"
          placeholder="What do you want to be able to do?"
          autoComplete="off"
          value={goal}
          onChange={(event) => {
            setGoal(event.target.value);
          }}
          className="w-full"
        />
        <div className="grid grid-cols-2 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
          {ROLES.map((role, index) => (
            <Field
              key={role}
              label={role}
              placeholder={role}
              autoComplete="off"
              value={names[index] ?? ""}
              onChange={(event) => {
                setNames(names.map((name, at) => (at === index ? event.target.value : name)));
              }}
            />
          ))}
        </div>
        <p className="text-caption text-ink-3">Both foundations feed the core skill, and the core feeds applying it. Liber can reshape the graph later.</p>
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={!ready}>
            Make the track
          </Button>
        </div>
      </form>
    </Card>
    </div>
  );
}

export interface SlotBayProps {
  readonly tracks: readonly Track[];
  readonly slots: Slots | undefined;
  readonly attempts: readonly Attempt[];
  readonly now: Instant;
  readonly focused: ItemId<"skill_track"> | null;
  onFocus(id: ItemId<"skill_track">): void;
}

/** The two slots, as hardware: at most two tracks run at once. Parked tracks wait below, one press from a slot. */
export function SlotBay({ tracks, slots, attempts, now, focused, onFocus }: SlotBayProps) {
  const commit = useCommit();
  const [making, setMaking] = useState(false);
  const slotted = new Set([slots?.fields.first, slots?.fields.second].filter((id) => id !== null && id !== undefined));
  const parked = tracks.filter((track) => !slotted.has(track.id));
  const trackOf = (id: ItemId<"skill_track"> | null | undefined) => tracks.find((track) => track.id === id);

  const slot = (track: Track) => {
    if (!slots) {
      void commit(`Slotted ${track.fields.goal}`, intoSlot(undefined, track.id, "first"));
      return;
    }
    const op = claimSlot(slots, track.id);
    if (op === "full") toast("Both slots are taken. Swap it into one, or free a slot first.");
    else void commit(`Slotted ${track.fields.goal}`, op);
  };

  return (
    <section aria-label="Active slots" className="flex flex-col gap-3">
      <SectionHead title="Slots">
        <div className="flex items-center gap-3">
          <Tally>{slotted.size} of 2 running</Tally>
          <Button
            variant="secondary"
            size="xs"
            icon={<PlusIcon />}
            aria-expanded={making}
            onClick={() => {
              setMaking(!making);
            }}
          >
            New track
          </Button>
        </div>
      </SectionHead>

      {making ? (
        <NewTrack
          slots={slots}
          onDone={(id) => {
            setMaking(false);
            onFocus(id);
          }}
        />
      ) : null}

      <Card variant="well" padding="sm">
        <div className="grid grid-cols-2 gap-1.5 @max-room-narrow/horizon:grid-cols-1">
          {SLOTS.map(({ name, label }) => {
            const track = trackOf(name === "first" ? slots?.fields.first : slots?.fields.second);
            if (!track) {
              return (
                <div key={name} className="flex min-h-27 flex-col justify-center rounded-lg px-4 py-3.5 text-label text-ink-3">
                  <span className="font-medium text-ink-2">{label}</span>
                  <span className="mt-1">Open. Slot a parked track, or make a new one.</span>
                </div>
              );
            }
            const average = averageLevel(track, attempts, now);
            return (
              <Tile key={name} aria-pressed={focused === track.id} onClick={() => onFocus(track.id)} className="min-h-27">
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-[inherit] shadow-chosen transition-opacity duration-hover ease-out",
                    focused === track.id ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className="flex items-center justify-between gap-2 text-caption text-ink-3">
                  <span>{label}</span>
                  <span className="tabular-nums">{valueWords(track.fields.phase)}</span>
                </span>
                <span className="mt-1.5 block truncate text-body font-medium text-ink">{track.fields.goal}</span>
                <Meter
                  label={`${track.fields.goal}: average level`}
                  value={(average / 5) * 100}
                  segments={20}
                  size="sm"
                  valueText={`Average level ${average.toFixed(1)} of 5`}
                  className="mt-3"
                />
              </Tile>
            );
          })}
        </div>
      </Card>

      {parked.length > 0 ? (
        <ul aria-label="Parked tracks" className="flex flex-col">
          {parked.map((track) => (
            <li key={track.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-2.5 ps-1 first:border-t-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label font-medium text-ink-2">{track.fields.goal}</span>
                <span className="text-caption text-ink-3 tabular-nums">
                  Parked · level {averageLevel(track, attempts, now).toFixed(1)} of 5
                </span>
              </span>
              {slotted.size < 2 ? (
                <Button variant="secondary" size="xs" onClick={() => slot(track)}>
                  Slot it
                </Button>
              ) : (
                SLOTS.map(({ name, label }) => (
                  <Button key={name} variant="ghost" size="xs" onClick={() => void commit(`Swapped into ${label}`, intoSlot(slots, track.id, name))}>
                    Into {label}
                  </Button>
                ))
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Frees the slot a track is in. */
export function freeSlotOp(slots: Slots, track: ItemId<"skill_track">): AnyOp | null {
  if (slots.fields.first === track) return edit(slots, { first: null });
  if (slots.fields.second === track) return edit(slots, { second: null });
  return null;
}
