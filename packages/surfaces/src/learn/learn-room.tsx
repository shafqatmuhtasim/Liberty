import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, IconButton, Monogram, NavItem, Popover } from "@liberty/ds";
import type { ItemId, SubskillId } from "@liberty/domain";
import { instantFromMs, instantMs } from "@liberty/domain";
import { CaretUpDownIcon, ChatCircleDotsIcon, GraduationCapIcon, SealCheckIcon, StudentIcon, TargetIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useShell } from "../shell/context";
import { useNow } from "../shell/time";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Attempt, Slots, Track } from "./model";
import { PHASE_WORDS, SLOTS, buildTrackModel } from "./model";
import { NewTrack } from "./new-track";
import { ModeSwitch, PhoneModes } from "./parts";
import { PracticeTab } from "./practice-tab";
import { ProofTab } from "./proof-tab";
import { SlotStrip } from "./slots";
import { TreeTab } from "./tree-tab";

const ROOM_TITLE = "Learn";

type LearnMode = "practice" | "tree" | "proof";

const MODES: readonly { readonly value: LearnMode; readonly label: string }[] = [
  { value: "practice", label: "Practice" },
  { value: "tree", label: "Skill tree" },
  { value: "proof", label: "Proof" },
];

const modeLabel = (mode: LearnMode) => MODES.find((each) => each.value === mode)?.label ?? "Practice";

function RoomMark() {
  return (
    <Monogram size="md" current>
      <GraduationCapIcon size={20} />
    </Monogram>
  );
}

function AskLiber() {
  const { openLiber } = useShell();
  return (
    <Button
      variant="primary"
      size="sm"
      icon={<ChatCircleDotsIcon />}
      onClick={() => {
        openLiber();
      }}
    >
      Ask Liber
    </Button>
  );
}

const STEPS: readonly { readonly icon: ReactNode; readonly title: string; readonly line: string }[] = [
  {
    icon: <TreeStructureIcon size={20} />,
    title: "Map it",
    line: "Break your goal into linked subskills.",
  },
  {
    icon: <StudentIcon size={20} />,
    title: "Drill it",
    line: "Build mastery through recall and spaced review.",
  },
  {
    icon: <SealCheckIcon size={20} />,
    title: "Prove it",
    line: "Pass the assessment gate and ship a capstone.",
  },
];

/** No tracks yet: what the academy does, and the one form that starts a track. */
function EmptyAcademy({ slots, onCreated }: { slots: Slots | undefined; onCreated: (id: ItemId<"skill_track">) => void }) {
  const { setViewContext } = useShell();
  useEffect(() => {
    setViewContext({ tab: "Practice", trackId: null, trackGoal: null, subskillId: null, subskillName: null, spaceId: null, spaceName: null, itemTitle: null });
  }, [setViewContext]);

  return (
    <Workbench>
      <WorkbenchHeader
        title={ROOM_TITLE}
        leading={<RoomMark />}
        subtitle="Two tracks at a time. Active recall, spaced review, proof."
        actions={<AskLiber />}
      />
      <WorkbenchBody>
        <div className="arrive flex flex-col gap-6">
          <Card padding="none">
            <div className="flex flex-col items-start gap-5 p-8 max-sheet:p-5">
              <span aria-hidden="true" className="inline-grid size-11 place-items-center rounded-md bg-accent-soft text-accent-text shadow-hairline">
                <TargetIcon size={22} weight="bold" />
              </span>
              <div className="max-w-150">
                <h2 className="text-heading font-medium text-ink">Start your first track</h2>
                <p className="mt-2 text-body text-pretty text-ink-2">
                  Pick a goal and four starter subskills, or have Liber map the full graph for you.
                </p>
              </div>
              <NewTrack slots={slots} variant="primary" onCreated={onCreated} />
            </div>
            <ol className="grid grid-cols-3 border-t border-line @max-split/horizon:grid-cols-1">
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="flex flex-col gap-2 border-line p-6 not-last:border-e @max-split/horizon:not-last:border-e-0 @max-split/horizon:not-last:border-b"
                >
                  <span className="flex items-center gap-2.5 text-ink-2">
                    <span aria-hidden="true" className="inline-grid">
                      {step.icon}
                    </span>
                    <span className="text-caption font-medium text-ink-3 tabular-nums">Step {index + 1}</span>
                  </span>
                  <h3 className="text-body font-medium text-ink">{step.title}</h3>
                  <p className="text-label text-pretty text-ink-2">{step.line}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </WorkbenchBody>
    </Workbench>
  );
}

/** Switch tracks from beside the title: a quiet caret that opens the list, so the goal itself keeps the whole row. */
function TrackSwitch({ track, tracks, onTrack }: { track: Track; tracks: readonly Track[]; onTrack: (id: ItemId<"skill_track">) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      label="Switch track"
      size="sm"
      align="start"
      open={open}
      onOpenChange={setOpen}
      trigger={<IconButton label="Switch track" pressed={open} icon={<CaretUpDownIcon />} className="-my-1" />}
    >
      <Popover.Header title="Tracks" meta={String(tracks.length)} />
      <div className="flex flex-col gap-0.5 px-1.5 pb-1.5">
        {tracks.map((each) => (
          <NavItem
            key={each.id}
            label={each.fields.goal}
            current={each.id === track.id}
            onClick={() => {
              setOpen(false);
              if (each.id !== track.id) onTrack(each.id);
            }}
          />
        ))}
      </div>
    </Popover>
  );
}

interface AcademyProps {
  readonly track: Track;
  readonly tracks: readonly Track[];
  readonly slots: Slots | undefined;
  readonly attempts: readonly Attempt[];
  readonly mode: LearnMode;
  onMode(mode: LearnMode): void;
  onTrack(id: ItemId<"skill_track">): void;
}

/** One track open as a workbench with three modes. Keyed by track, so a switch starts clean on the new graph. */
function Academy({ track, tracks, slots, attempts, mode, onMode, onTrack }: AcademyProps) {
  const store = useLiberty();
  const { setViewContext, ask } = useShell();
  const tick = useNow(60_000);
  // A rep logged since the last tick still counts: never fold attempts against a clock older than they are.
  const latest = attempts.reduce((most, a) => Math.max(most, instantMs(a.fields.at)), 0);
  const model = buildTrackModel(store, track, attempts, slots, instantFromMs(Math.max(tick, latest)));
  const has = (id: SubskillId | null): id is SubskillId => id !== null && model.graph.subskills.some((s) => s.id === id);

  const [picked, setPicked] = useState<SubskillId | null>(null);
  const chosen = has(picked) ? picked : null;
  const nextRep = model.next?.target ?? null;
  const studying = chosen ?? (has(nextRep) ? nextRep : null) ?? model.queue[0]?.id ?? model.graph.subskills[0]?.id ?? null;
  // The tree opens on the next best rep (else the first frontier node, else the first node), so its inspector is never blank.
  const treeFocus = chosen ?? (has(nextRep) ? nextRep : null) ?? model.graph.subskills.find((s) => model.frontier.has(s.id))?.id ?? model.graph.subskills[0]?.id ?? null;
  const subject = mode === "practice" ? studying : mode === "tree" ? treeFocus : chosen;
  const subjectName = subject ? model.nameOf(subject) : null;
  const label = modeLabel(mode);

  useEffect(() => {
    setViewContext({
      tab: label,
      trackId: track.id,
      trackGoal: track.fields.goal,
      subskillId: subject,
      subskillName: subjectName,
      spaceId: null,
      spaceName: null,
      itemTitle: null,
    });
  }, [setViewContext, label, track.id, track.fields.goal, subject, subjectName]);

  const study = (id: SubskillId) => {
    setPicked(id);
    onMode("practice");
  };
  const grill = (id: SubskillId) => {
    ask(
      `Grill me on ${model.nameOf(id)} for my "${track.fields.goal}" track. Ask one hard question at a time, make me explain from first principles, and push on the edge cases until I either hold it or you find the gap.`,
    );
  };

  const slotLabel = model.slot ? (SLOTS.find((each) => each.name === model.slot)?.label ?? "Slot") : "Parked";
  const phase = track.fields.phase === "assessing" || track.fields.phase === "complete" ? PHASE_WORDS[track.fields.phase] : null;
  const subtitle = [slotLabel, phase, `${String(model.overall)}% mastered`, `${String(model.frontier.size)} ready`, `${String(model.due)} due`].filter(Boolean).join(" · ");
  const switcher = <ModeSwitch label={`${track.fields.goal} modes`} modes={MODES} value={mode} onChange={onMode} />;
  const flush = mode === "tree";

  return (
    <Workbench flush={flush}>
      <WorkbenchHeader
        title={track.fields.goal}
        leading={<RoomMark />}
        meta={tracks.length > 1 ? <TrackSwitch track={track} tracks={tracks} onTrack={onTrack} /> : undefined}
        subtitle={<span className="tabular-nums">{subtitle}</span>}
        actions={
          <>
            {switcher}
            <NewTrack slots={slots} variant="ghost" onCreated={onTrack} />
            <AskLiber />
          </>
        }
      />
      <PhoneModes>{switcher}</PhoneModes>
      {flush ? (
        <WorkbenchBody flush>
          <TreeTab model={model} selected={treeFocus} onSelect={setPicked} onStudy={study} onGrill={grill} />
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <div key={mode} className="arrive">
            {mode === "practice" ? (
              <div className="flex flex-col gap-8">
                <SlotStrip model={model} tracks={tracks} slots={slots} attempts={attempts} onFocus={onTrack} />
                <PracticeTab model={model} subskill={studying} onSelect={setPicked} />
              </div>
            ) : (
              <ProofTab model={model} />
            )}
          </div>
        </WorkbenchBody>
      )}
    </Workbench>
  );
}

/** Learn: the mastery academy. One track at a time on screen, two at most in the slots, and every number folded from your reps. */
export function LearnRoom() {
  const slots = useItems("learn_slots")[0];
  const tracks = useItems("skill_track");
  const attempts = useItems("attempt");
  const [trackId, setTrackId] = useState<ItemId<"skill_track"> | null>(null);
  const [mode, setMode] = useState<LearnMode>("practice");

  const find = (id: ItemId<"skill_track"> | null | undefined) => (id ? tracks.find((each) => each.id === id) : undefined);
  const track = find(trackId) ?? find(slots?.fields.first) ?? find(slots?.fields.second) ?? tracks[0];

  const open = (id: ItemId<"skill_track">) => {
    setTrackId(id);
    setMode("practice");
  };

  if (!track) return <EmptyAcademy slots={slots} onCreated={open} />;
  return <Academy key={track.id} track={track} tracks={tracks} slots={slots} attempts={attempts} mode={mode} onMode={setMode} onTrack={setTrackId} />;
}
