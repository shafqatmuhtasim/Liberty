import { Button, Card, Ring, ToneTag, toast } from "@liberty/ds";
import type { Instant, ItemId } from "@liberty/domain";
import { claimSlot, deriveMastery } from "@liberty/domain";
import { useCommit } from "../shell/actions";
import type { Attempt, Slots, Track, TrackModel } from "./model";
import { PHASE_WORDS, SLOTS, freeSlotOp, intoSlot } from "./model";

function averagePercent(track: Track, attempts: readonly Attempt[], now: Instant): number {
  const graph = track.fields.graph;
  if (graph.subskills.length === 0) return 0;
  const mastery = deriveMastery(
    graph,
    attempts.filter((a) => a.fields.track === track.id),
    now,
  );
  return Math.round((graph.subskills.reduce((sum, s) => sum + (mastery.get(s.id)?.level ?? 0), 0) / (graph.subskills.length * 5)) * 100);
}

export interface SlotStripProps {
  readonly model: TrackModel;
  readonly tracks: readonly Track[];
  readonly slots: Slots | undefined;
  readonly attempts: readonly Attempt[];
  onFocus(id: ItemId<"skill_track">): void;
}

/** The two slots as one slim instrument: at most two tracks run at once. The track on screen can take a free slot or swap in. */
export function SlotStrip({ model, tracks, slots, attempts, onFocus }: SlotStripProps) {
  const commit = useCommit();
  const active = model.track;

  const activate = () => {
    if (!slots) {
      void commit(`Activated ${active.fields.goal}`, intoSlot(undefined, active.id, "first"));
      return;
    }
    const op = claimSlot(slots, active.id);
    if (op === "full") toast("Both slots are full. Park or swap a track first.");
    else void commit(`Activated ${active.fields.goal}`, op);
  };

  return (
    <section aria-label="Active slots">
      <Card variant="inset" padding="sm">
        <div className="grid grid-cols-2 gap-1.5 @max-room-narrow/horizon:grid-cols-1">
          {SLOTS.map(({ name, label }) => {
            const id = name === "first" ? slots?.fields.first : slots?.fields.second;
            const track = tracks.find((each) => each.id === id);
            if (!track) {
              return (
                <div key={name} className="flex min-h-13 items-center gap-3 rounded-xs px-3.5">
                  <ToneTag size="xs">{label}</ToneTag>
                  <span className="min-w-0 flex-1 truncate text-label text-ink-3">Open</span>
                  {model.slot === null ? (
                    <Button variant="secondary" size="xs" onClick={activate}>
                      Activate track
                    </Button>
                  ) : null}
                </div>
              );
            }
            const here = track.id === active.id;
            const pct = averagePercent(track, attempts, model.now);
            return (
              <Card key={name} padding="none">
                <div className="flex min-h-13 flex-wrap items-center gap-3 px-3.5 py-2">
                  <Ring value={pct} size="md" label={`${track.fields.goal}: ${String(pct)}% mastered`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm text-ink">{track.fields.goal}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-caption text-ink-3 tabular-nums">
                      <ToneTag tone={track.fields.phase === "complete" ? "emerald" : "violet"} size="xs">
                        {label}
                      </ToneTag>
                      <span className="truncate">
                        {pct}% · {PHASE_WORDS[track.fields.phase]}
                      </span>
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-0.5">
                    {here ? null : (
                      <Button variant="ghost" size="xs" onClick={() => onFocus(track.id)}>
                        Open
                      </Button>
                    )}
                    {model.slot === null && !here ? (
                      <Button variant="ghost" size="xs" onClick={() => void commit(`Swapped ${active.fields.goal} into ${label}`, intoSlot(slots, active.id, name))}>
                        Swap in
                      </Button>
                    ) : null}
                    {slots ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          const op = freeSlotOp(slots, track.id);
                          if (op) void commit(`Parked ${track.fields.goal}`, op);
                        }}
                      >
                        Park
                      </Button>
                    ) : null}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
