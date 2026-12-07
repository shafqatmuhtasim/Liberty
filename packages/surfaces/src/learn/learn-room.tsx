import { useItems } from "@liberty/client";
import { Button, Card, Meter, SceneryTitle, Segmented, cn, toast } from "@liberty/ds";
import type { DrillId, Instant, Item, SubskillId } from "@liberty/domain";
import { claimSlot, create, deriveMastery, edit, frontier, instantFromMs } from "@liberty/domain";
import { GraduationCapIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { RoomHeader } from "../scenery/room-header";
import { useCommit } from "../shell/actions";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Empty, RoomBody, SectionHead, Tag, Tally } from "../shell/parts";
import { useNow } from "../shell/time";
import { valueWords } from "../shell/words";

type Track = Item<"skill_track">;
type Slots = Item<"learn_slots">;
type Attempt = Item<"attempt">;
type AttemptFields = Attempt["fields"];

const GRADES: readonly { readonly value: AttemptFields["grade"]; readonly label: string }[] = [
  { value: "again", label: "Missed" },
  { value: "hard", label: "Hard" },
  { value: "good", label: "Good" },
  { value: "easy", label: "Easy" },
];
const HELP: readonly { readonly value: AttemptFields["help"]; readonly label: string }[] = [
  { value: "unaided", label: "On my own" },
  { value: "hinted", label: "With a hint" },
  { value: "after_reveal", label: "After the answer" },
];
const MODES: readonly { readonly value: AttemptFields["mode"]; readonly label: string }[] = [
  { value: "applied", label: "Applied" },
  { value: "diagnostic", label: "Diagnostic" },
  { value: "teach_back_text", label: "Teach back" },
  { value: "real_world_rep", label: "Real rep" },
];

const pick = <T extends string>(options: readonly { readonly value: T }[], value: string): T | undefined => options.find((option) => option.value === value)?.value;

/** One practice rep, logged as an append-only attempt. Mastery is never stored: it is folded from these. */
function DrillForm({ track, subskill, name, onClose }: { track: Track; subskill: SubskillId; name: string; onClose: () => void }) {
  const commit = useCommit();
  const [grade, setGrade] = useState<AttemptFields["grade"]>("good");
  const [help, setHelp] = useState<AttemptFields["help"]>("unaided");
  const [mode, setMode] = useState<AttemptFields["mode"]>("applied");
  const log = () => {
    const at: Instant = instantFromMs(Date.now());
    const drill = `quick-${subskill}-${String(Date.now())}` as DrillId;
    void commit(`Logged a rep on ${name}`, create("attempt", track.spaceId, { track: track.id, subskill, drill, mode, grade, help, edgeCase: false, at }));
    onClose();
  };
  return (
    <div className="arrive mt-3 flex flex-col gap-3 rounded-md bg-sunken p-3.5 shadow-hairline">
      <p className="text-label font-medium">How did that rep on {name} go?</p>
      <Segmented
        label="How it went"
        value={grade}
        options={GRADES}
        onValueChange={(value) => {
          setGrade(pick(GRADES, value) ?? grade);
        }}
      />
      <Segmented
        label="How much help"
        value={help}
        options={HELP}
        onValueChange={(value) => {
          setHelp(pick(HELP, value) ?? help);
        }}
      />
      <Segmented
        label="What kind of rep"
        value={mode}
        options={MODES}
        onValueChange={(value) => {
          setMode(pick(MODES, value) ?? mode);
        }}
      />
      <div className="flex items-center gap-2">
        <Button variant="primary" size="sm" onClick={log}>
          Log the rep
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function TrackCard({ track, slots, attempts, now }: { track: Track; slots: Slots | undefined; attempts: readonly Attempt[]; now: Instant }) {
  const commit = useCommit();
  const [drilling, setDrilling] = useState<SubskillId | null>(null);
  const graph = track.fields.graph;
  const mine = attempts.filter((attempt) => attempt.fields.track === track.id);
  const mastery = deriveMastery(graph, mine, now);
  const next = new Set(frontier(graph, mastery));
  const slot = slots?.fields.first === track.id ? "first" : slots?.fields.second === track.id ? "second" : null;
  const average = graph.subskills.length > 0 ? graph.subskills.reduce((sum, s) => sum + (mastery.get(s.id)?.level ?? 0), 0) / graph.subskills.length : 0;

  const claim = () => {
    if (!slots) {
      void commit(`Slotted “${track.fields.goal}”`, create("learn_slots", null, { first: track.id, second: null }));
      return;
    }
    const op = claimSlot(slots, track.id);
    if (op === "full") toast("Both slots are full. Free one first: two tracks at a time is the shape.");
    else void commit(`Slotted “${track.fields.goal}”`, op);
  };
  const free = () => {
    if (slots && slot) void commit(`Freed a slot`, edit(slots, slot === "first" ? { first: null } : { second: null }));
  };

  return (
    <Card padding="none" clip>
      <div className="flex flex-wrap items-start gap-3 px-4.5 pt-4 pb-3.5">
        <div className="min-w-0 flex-1">
          <h3 className="text-body-lg font-medium wrap-break-word">{track.fields.goal}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-label text-ink-2">
            <Tag tone={slot ? "accent" : "plain"}>{slot ? "In a slot" : "Parked"}</Tag>
            <span>{valueWords(track.fields.phase)}</span>
            <span className="tabular-nums">· {mine.length} reps</span>
          </p>
        </div>
        <Meter label={`${track.fields.goal} overall`} value={(average / 5) * 100} segments={20} size="sm" valueText={`Average level ${average.toFixed(1)} of 5`} className="w-36" />
        {slot ? (
          <Button variant="ghost" size="xs" onClick={free}>
            Free the slot
          </Button>
        ) : (
          <Button variant="secondary" size="xs" onClick={claim}>
            Slot it
          </Button>
        )}
      </div>
      <ul className="flex flex-col">
        {graph.subskills.map((subskill) => {
          const m = mastery.get(subskill.id);
          const level = m?.level ?? 0;
          const recall = m?.retrievability;
          return (
            <li key={subskill.id} className="border-t border-line px-4.5 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className={cn("text-body-sm font-medium", level >= 3 ? "text-ink" : "text-ink-2")}>{subskill.name}</p>
                  <p className="mt-0.5 flex items-center gap-2 text-caption text-ink-3 tabular-nums">
                    <span>Level {level} of 5</span>
                    {recall === null || recall === undefined ? null : <span>· Recall {Math.round(recall * 100)}%</span>}
                  </p>
                </div>
                {next.has(subskill.id) ? <Tag tone="accent">Next up</Tag> : null}
                <Meter label={`${subskill.name} mastery`} value={level * 20} segments={5} size="sm" valueText={`Level ${String(level)} of 5`} className="w-28" />
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setDrilling(drilling === subskill.id ? null : subskill.id);
                  }}
                >
                  Practise
                </Button>
              </div>
              {drilling === subskill.id ? (
                <DrillForm
                  track={track}
                  subskill={subskill.id}
                  name={subskill.name}
                  onClose={() => {
                    setDrilling(null);
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Learn: at most two tracks in their slots, each subskill's mastery folded live from your reps. */
export function LearnRoom() {
  const { sceneryFor, openLiber } = useShell();
  const now = instantFromMs(useNow(60_000));
  const slots = useItems("learn_slots")[0];
  const tracks = useItems("skill_track");
  const attempts = useItems("attempt");
  const slotted = [slots?.fields.first, slots?.fields.second];
  const ordered = tracks.toSorted((a, b) => Number(slotted.includes(b.id)) - Number(slotted.includes(a.id)));
  const goalOf = (id: Item<"skill_track">["id"] | null | undefined) => tracks.find((track) => track.id === id)?.fields.goal ?? null;

  return (
    <>
      <RoomHeader scenery={sceneryFor("learn")} top={<TopBar room="learn" />} head={<SceneryTitle title="Learn" subtitle="Two tracks at a time. Reading counts for nothing; reps count for everything." />} />
      <RoomBody>
        <div className="flex flex-col gap-7">
          <section aria-label="Slots">
            <SectionHead title="Active slots">
              <Tally>{slotted.filter(Boolean).length} of 2</Tally>
            </SectionHead>
            <div className="grid grid-cols-2 gap-3 @max-room-narrow/horizon:grid-cols-1">
              {(["first", "second"] as const).map((which, index) => {
                const goal = goalOf(slotted[index]);
                return (
                  <Card key={which} variant={goal ? "raised" : "inset"} padding="md">
                    <p className="text-caption text-ink-3">Slot {index + 1}</p>
                    <p className={cn("mt-1 text-body font-medium", goal ? "text-ink" : "text-ink-3")}>{goal ?? "Open"}</p>
                  </Card>
                );
              })}
            </div>
          </section>
          <section aria-label="Tracks" className="flex flex-col gap-3">
            <SectionHead title="Tracks">
              <Tally>{tracks.length}</Tally>
            </SectionHead>
            {ordered.length > 0 ? (
              ordered.map((track) => <TrackCard key={track.id} track={track} slots={slots} attempts={attempts} now={now} />)
            ) : (
              <Empty icon={<GraduationCapIcon />} title="No tracks yet" line="Tell Liber what you want to learn. It maps the subskills and drills you on the frontier.">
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
          </section>
        </div>
      </RoomBody>
    </>
  );
}
