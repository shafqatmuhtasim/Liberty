import { useItems, useLiberty } from "@liberty/client";
import { Button, ChevronsUpDownIcon, IconButton, JewelTile, LearnIcon, NavItem, PlayIcon, Popover, SparkIcon, ToneTag } from "@liberty/ds";
import type { ItemId, SubskillId } from "@liberty/domain";
import { instantFromMs, instantMs } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import { useShell } from "../shell/context";
import { LiberStart, StartAside, StartGrid } from "../shell/liber-start";
import type { Starter } from "../shell/liber-start";
import { useNow } from "../shell/time";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Attempt, Slots, Track } from "./model";
import { PHASE_WORDS, SLOTS, buildTrackModel } from "./model";
import { NewTrack } from "./new-track";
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


function AskLiber() {
  const { openLiber } = useShell();
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<SparkIcon />}
      onClick={() => {
        openLiber();
      }}
    >
      Ask Liber
    </Button>
  );
}

const BUILD_TRACK = "Help me pick something to learn next, then architect a full skill graph for it with subskills and weighted prerequisites, create the track, slot it, and start a diagnostic drill.";

const STARTERS: readonly Starter[] = [
  { label: "Help me pick what to learn next", ask: BUILD_TRACK },
  {
    label: "Turn a book or course into a track",
    ask: "I want to turn a book or course I'm working through into a skill track. Ask me which one, then map its ideas into subskills with weighted prerequisites, create the track and slot it.",
  },
  {
    label: "Prepare for an exam or interview",
    ask: "I have an exam or interview coming up. Ask me what it covers and when, then build a skill track for it, slot it, and start a diagnostic drill to find my gaps.",
  },
];

const masterPrompt = (goal: string) =>
  `I want to master "${goal}". Architect a full skill graph for it: 6 to 12 subskills, every prerequisite wired with an encompass weight. Create the track, put it in a free learn slot, then start a diagnostic drill with one sharp question at a time.`;

/** No tracks yet: Liber architects one from a goal on the start column, and the hand-made starter graph on the end. */
function EmptyAcademy({ slots, onCreated }: { slots: Slots | undefined; onCreated: (id: ItemId<"skill_track">) => void }) {
  const { setViewContext } = useShell();
  useEffect(() => {
    setViewContext({ tab: "Practice", trackId: null, trackGoal: null, subskillId: null, subskillName: null, spaceId: null, spaceName: null, itemTitle: null });
  }, [setViewContext]);

  return (
    <Workbench>
      <WorkbenchHeader
        title={ROOM_TITLE}
        icon={<LearnIcon />}
      />
      <WorkbenchBody>
        <StartGrid>
          <LiberStart
            title="What do you want to master?"
            line="Name a skill. Liber maps its subskills, activates the track, and starts a diagnostic drill."
            label="What you want to master"
            placeholder="Rust lifetimes, music theory, negotiation…"
            frame={masterPrompt}
            starters={STARTERS}
          />
          <StartAside label="Start by hand">
            <div className="flex flex-col items-start gap-3 border-t border-line pt-4">
              <h3 className="text-subhead text-ink">Create a track</h3>
              <NewTrack slots={slots} variant="secondary" align="start" onCreated={onCreated} />
            </div>
          </StartAside>
        </StartGrid>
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
      trigger={<IconButton label="Switch track" pressed={open} icon={<ChevronsUpDownIcon />} className="-my-1" />}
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
  const meta = (
    <span className="inline-flex items-center gap-2">
      <ToneTag tone="violet" size="xs">
        {slotLabel}
      </ToneTag>
      <span className="text-caption text-ink-3 tabular-nums">
        {phase ? `${phase} · ` : ""}
        {model.overall}% mastered
      </span>
    </span>
  );

  // Continue: back to the next best rep, with the caret already in the answer.
  const studio = useRef<HTMLDivElement>(null);
  const [resumed, setResumed] = useState(0);
  const resume = () => {
    setPicked(null);
    onMode("practice");
    setResumed((n) => n + 1);
  };
  useEffect(() => {
    if (resumed > 0) studio.current?.querySelector("textarea")?.focus();
  }, [resumed]);
  const modes = MODES.map((each) => ({ id: each.value, label: each.label, ...(each.value === "practice" && model.due > 0 ? { count: model.due } : {}) }));
  const flush = mode === "tree";

  const renderActions = (align: "start" | "end") => (
    <>
      <NewTrack slots={slots} variant="ghost" align={align} onCreated={onTrack} />
      <AskLiber />
      {model.graph.subskills.length > 0 ? (
        <Button variant="primary" size="sm" icon={<PlayIcon filled />} onClick={resume}>
          Continue
        </Button>
      ) : null}
    </>
  );

  return (
    <Workbench flush={flush}>
      <WorkbenchHeader
        title={track.fields.goal}
        mark={
          <JewelTile tone="violet" size="sm">
            <LearnIcon filled />
          </JewelTile>
        }
        {...(tracks.length > 1 ? { menu: <TrackSwitch track={track} tracks={tracks} onTrack={onTrack} /> } : {})}
        meta={meta}
        tabs={{
          label: `${track.fields.goal} modes`,
          items: modes,
          value: mode,
          onValueChange: (id) => {
            const found = MODES.find((each) => each.value === id);
            if (found) onMode(found.value);
          },
        }}
        actions={renderActions("end")}
      />
      {flush ? (
        <WorkbenchBody flush>
          <TreeTab model={model} selected={treeFocus} onSelect={setPicked} onStudy={study} onGrill={grill} />
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <div className="hidden flex-wrap items-center justify-between gap-2 pb-5 max-sheet:flex">{renderActions("start")}</div>
          <div key={mode} className="arrive">
            {mode === "practice" ? (
              <div ref={studio} className="flex flex-col gap-8">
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
  const { trackId, openTrack } = useShell();
  const slots = useItems("learn_slots")[0];
  const tracks = useItems("skill_track");
  const attempts = useItems("attempt");
  const [mode, setMode] = useState<LearnMode>("practice");
  // A track opened from elsewhere (a card in Liber's chat) starts on its practice.
  const [shown, setShown] = useState(trackId);
  if (shown !== trackId) {
    setShown(trackId);
    setMode("practice");
  }

  const find = (id: ItemId<"skill_track"> | null | undefined) => (id ? tracks.find((each) => each.id === id) : undefined);
  const track = find(trackId) ?? find(slots?.fields.first) ?? find(slots?.fields.second) ?? tracks[0];

  if (!track) return <EmptyAcademy slots={slots} onCreated={openTrack} />;
  return <Academy key={track.id} track={track} tracks={tracks} slots={slots} attempts={attempts} mode={mode} onMode={setMode} onTrack={openTrack} />;
}
