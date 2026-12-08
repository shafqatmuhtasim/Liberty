import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, SceneryTitle, toast } from "@liberty/ds";
import type { Item, ItemId, SubskillId } from "@liberty/domain";
import { assessmentGate, deriveMastery, frontier, instantFromMs, nextDrill } from "@liberty/domain";
import { GraduationCapIcon, LightningIcon, SealCheckIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { RoomHeader } from "../scenery/room-header";
import { useCommit } from "../shell/actions";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Empty, RoomBody, SectionHead, Sep, Tag } from "../shell/parts";
import { useNow } from "../shell/time";
import { valueWords } from "../shell/words";
import { DrillStudio } from "./drill-studio";
import { SkillGraphView } from "./skill-graph-view";
import { SlotBay, freeSlotOp } from "./slot-bay";

type Track = Item<"skill_track">;
type Attempt = Item<"attempt">;

interface Pick {
  readonly track: ItemId<"skill_track">;
  readonly subskill: SubskillId;
}

/** One track on the bench: its graph, its gate, and the drill open beside it. */
function TrackBench({ track, attempts, pick, onPick }: { track: Track; attempts: readonly Attempt[]; pick: SubskillId | null; onPick: (id: SubskillId | null) => void }) {
  const commit = useCommit();
  const slots = useItems("learn_slots")[0];
  const now = instantFromMs(useNow(60_000));
  const studio = useRef<HTMLDivElement>(null);
  const graph = track.fields.graph;
  const mine = attempts.filter((a) => a.fields.track === track.id);
  const mastery = deriveMastery(graph, mine, now);
  const edge = new Set(frontier(graph, mastery));
  const gate = assessmentGate(graph, mastery, mine);
  const freeOp = slots ? freeSlotOp(slots, track.id) : null;

  useEffect(() => {
    if (pick) studio.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [pick]);

  return (
    <section aria-label={track.fields.goal} className="flex flex-col gap-3">
      <SectionHead title={track.fields.goal}>
        <div className="flex items-center gap-2">
          {freeOp ? (
            <Button variant="ghost" size="xs" onClick={() => void commit("Parked the track", freeOp)}>
              Park it
            </Button>
          ) : null}
        </div>
      </SectionHead>
      <p className="-mt-1 mx-0.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-label text-ink-2">
        <span>{valueWords(track.fields.phase)}</span>
        <Sep />
        <span className="tabular-nums">{mine.length} reps</span>
        <Sep />
        <span className="tabular-nums">{edge.size} on the frontier</span>
        <span className="flex-1" />
        {gate.ready ? (
          <Tag tone="accent" icon={<SealCheckIcon size={12} weight="fill" />}>
            Ready for assessment
          </Tag>
        ) : (
          <span className="text-caption text-ink-3">
            Gate: {gate.missing[0]}
            {gate.missing.length > 1 ? <span className="tabular-nums"> and {gate.missing.length - 1} more</span> : null}
          </span>
        )}
      </p>
      <Card padding="lg">
        <SkillGraphView graph={graph} mastery={mastery} frontier={edge} selected={pick} onSelect={(id) => onPick(pick === id ? null : id)} />
        <p className="mt-5 text-caption text-ink-3">Pick a subskill to drill it. Ember paths show which prerequisites an unaided pass refreshes, and by how much.</p>
      </Card>
      {pick ? (
        <div ref={studio}>
          <DrillStudio key={pick} track={track} subskill={pick} mastery={mastery} frontier={edge} attempts={mine} onClose={() => onPick(null)} />
        </div>
      ) : null}
    </section>
  );
}

/** Learn: two slots, a live skill graph folded from your reps, and a drill studio. Reading counts for nothing. */
export function LearnRoom() {
  const { sceneryFor, openLiber } = useShell();
  const store = useLiberty();
  const slots = useItems("learn_slots")[0];
  const tracks = useItems("skill_track");
  const attempts = useItems("attempt");
  const now = instantFromMs(useNow(60_000));
  const [focus, setFocus] = useState<ItemId<"skill_track"> | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);

  const fallback = slots?.fields.first ?? slots?.fields.second ?? tracks[0]?.id ?? null;
  const focused = tracks.find((track) => track.id === (focus ?? fallback)) ?? null;

  const recommend = () => {
    const plan = nextDrill(store, now);
    if (!plan) {
      toast("Nothing due. Slot a track to get a drill.");
      return;
    }
    setFocus(plan.track);
    setPick({ track: plan.track, subskill: plan.target });
  };

  return (
    <>
      <RoomHeader
        scenery={sceneryFor("learn")}
        top={<TopBar room="learn" />}
        head={
          <>
            <SceneryTitle title="Learn" subtitle="Two tracks at a time. Reading counts for nothing; recall counts for everything." />
            {tracks.length > 0 ? (
              <Button variant="primary" size="md" icon={<LightningIcon weight="fill" />} onClick={recommend}>
                Start recommended drill
              </Button>
            ) : null}
          </>
        }
      />
      <RoomBody>
        <div className="flex flex-col gap-8">
          <SlotBay
            tracks={tracks}
            slots={slots}
            attempts={attempts}
            now={now}
            focused={focused?.id ?? null}
            onFocus={(id) => {
              setFocus(id);
              setPick(null);
            }}
          />
          {focused ? (
            <TrackBench
              key={focused.id}
              track={focused}
              attempts={attempts}
              pick={pick?.track === focused.id ? pick.subskill : null}
              onPick={(subskill) => {
                setPick(subskill ? { track: focused.id, subskill } : null);
              }}
            />
          ) : (
            <Empty icon={<GraduationCapIcon />} title="No tracks yet" line="Make one above, or tell Liber what you want to learn and it maps the subskills for you.">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  openLiber();
                }}
              >
                Ask Liber
              </Button>
            </Empty>
          )}
        </div>
      </RoomBody>
    </>
  );
}
