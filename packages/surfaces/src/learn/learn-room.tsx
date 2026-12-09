import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, Monogram, Select, TabPanel } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import type { ItemId, SubskillId } from "@liberty/domain";
import { instantFromMs, instantMs } from "@liberty/domain";
import {
  CardsIcon,
  ChatCircleDotsIcon,
  GaugeIcon,
  GraduationCapIcon,
  NotebookIcon,
  SealCheckIcon,
  StudentIcon,
  TargetIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useShell } from "../shell/context";
import { Tag } from "../shell/parts";
import { useNow } from "../shell/time";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import type { Attempt, Slots, Track } from "./model";
import { PHASE_WORDS, SLOTS, buildTrackModel, plural } from "./model";
import { NewTrack } from "./new-track";
import { NotesTab } from "./notes-tab";
import { OverviewTab } from "./overview-tab";
import { ProofTab } from "./proof-tab";
import { ReviewTab } from "./review-tab";
import { StudioTab } from "./studio-tab";
import { TreeTab } from "./tree-tab";

const TABS_ID = "learn";
const ROOM_TITLE = "Learn Mastery Academy";

type LearnTab = "overview" | "tree" | "studio" | "review" | "projects" | "notes";

const TAB_LABELS: Readonly<Record<LearnTab, string>> = {
  overview: "Overview",
  tree: "Skill Tree",
  studio: "Study & Socratic",
  review: "Review Queue",
  projects: "Projects & Proof",
  notes: "Notes & Resources",
};

const isLearnTab = (id: string): id is LearnTab => Object.hasOwn(TAB_LABELS, id);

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
    line: "A goal becomes a graph of subskills, each wired to what it builds on and how much of it a rep exercises.",
  },
  {
    icon: <StudentIcon size={20} />,
    title: "Drill it",
    line: "Teach-backs, applied problems and spaced reviews. Mastery is folded from your reps, never from reading.",
  },
  {
    icon: <SealCheckIcon size={20} />,
    title: "Prove it",
    line: "The gate opens only when every subskill holds. Then defend it in a capstone and ship something real.",
  },
];

/** No tracks yet: what the academy does, and the one form that starts a track. */
function EmptyAcademy({ slots, onCreated }: { slots: Slots | undefined; onCreated: (id: ItemId<"skill_track">) => void }) {
  const { setViewContext } = useShell();
  useEffect(() => {
    setViewContext({ tab: TAB_LABELS.overview, trackId: null, trackGoal: null, subskillId: null, subskillName: null, spaceId: null, spaceName: null, itemTitle: null });
  }, [setViewContext]);

  return (
    <Workbench>
      <WorkbenchHeader
        title={ROOM_TITLE}
        leading={<RoomMark />}
        subtitle="Two tracks at a time, mastery you earn rep by rep, and proof you can show."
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
                  Name what you want to master and the four subskills it rests on. You can start with a small graph and let Liber architect the rest, or have Liber map the
                  whole thing from your goal.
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

interface AcademyProps {
  readonly track: Track;
  readonly tracks: readonly Track[];
  readonly slots: Slots | undefined;
  readonly attempts: readonly Attempt[];
  readonly tab: LearnTab;
  onTab(tab: LearnTab): void;
  onTrack(id: ItemId<"skill_track">): void;
}

/** One track open as a six-tab workbench. Keyed by track, so a switch starts clean on the new graph. */
function Academy({ track, tracks, slots, attempts, tab, onTab, onTrack }: AcademyProps) {
  const store = useLiberty();
  const { setViewContext, ask } = useShell();
  const tick = useNow(60_000);
  // A rep logged since the last tick still counts: never fold attempts against a clock older than they are.
  const latest = attempts.reduce((most, a) => Math.max(most, instantMs(a.fields.at)), 0);
  const model = buildTrackModel(store, track, attempts, slots, instantFromMs(Math.max(tick, latest)));
  const has = (id: SubskillId | null): id is SubskillId => id !== null && model.graph.subskills.some((s) => s.id === id);

  const [picked, setPicked] = useState<SubskillId | null>(null);
  const [notesFor, setNotesFor] = useState<SubskillId | null>(null);
  const chosen = has(picked) ? picked : null;
  const studying = chosen ?? model.next?.target ?? model.queue[0]?.id ?? model.graph.subskills[0]?.id ?? null;
  const noteOpen = has(notesFor) ? notesFor : null;
  // The tree opens on the next best rep (else the first frontier node, else the first node), so its inspector is never blank.
  const nextRep = model.next?.target ?? null;
  const treeFocus = chosen ?? (has(nextRep) ? nextRep : null) ?? model.graph.subskills.find((s) => model.frontier.has(s.id))?.id ?? model.graph.subskills[0]?.id ?? null;
  const subject = tab === "studio" ? studying : tab === "notes" ? noteOpen : tab === "tree" ? treeFocus : chosen;
  const subjectName = subject ? model.nameOf(subject) : null;

  useEffect(() => {
    setViewContext({
      tab: TAB_LABELS[tab],
      trackId: track.id,
      trackGoal: track.fields.goal,
      subskillId: subject,
      subskillName: subjectName,
      spaceId: null,
      spaceName: null,
      itemTitle: null,
    });
  }, [setViewContext, tab, track.id, track.fields.goal, subject, subjectName]);

  const study = (id: SubskillId) => {
    setPicked(id);
    onTab("studio");
  };
  const feynman = (id: SubskillId) => {
    setNotesFor(id);
    onTab("notes");
  };
  const grill = (id: SubskillId) => {
    const name = model.nameOf(id);
    ask(
      `Grill me on ${name} for my "${track.fields.goal}" track. Ask one hard question at a time, make me explain from first principles, and push on the edge cases until I either hold it or you find the gap.`,
    );
  };

  const items: TabItem[] = [
    { id: "overview", label: TAB_LABELS.overview, icon: <GaugeIcon /> },
    { id: "tree", label: TAB_LABELS.tree, icon: <TreeStructureIcon />, count: model.graph.subskills.length },
    { id: "studio", label: TAB_LABELS.studio, icon: <StudentIcon /> },
    { id: "review", label: TAB_LABELS.review, icon: <CardsIcon />, count: model.due, dot: model.due > 0, dotLabel: `${plural(model.due, "rep")} due` },
    { id: "projects", label: TAB_LABELS.projects, icon: <SealCheckIcon />, dot: model.gate.ready, dotLabel: "The mastery gate is open" },
    { id: "notes", label: TAB_LABELS.notes, icon: <NotebookIcon /> },
  ];

  const slotLabel = model.slot ? (SLOTS.find((each) => each.name === model.slot)?.label ?? "Slot") : "Library";
  const options = tracks.map((each) => ({ value: each.id, label: each.fields.goal }));

  let content: ReactNode;
  switch (tab) {
    case "overview":
      content = (
        <OverviewTab
          model={model}
          tracks={tracks}
          slots={slots}
          attempts={attempts}
          onFocus={onTrack}
          onStudy={study}
          onTree={(id) => {
            setPicked(id);
            onTab("tree");
          }}
        />
      );
      break;
    case "studio":
      content = studying ? <StudioTab model={model} subskill={studying} onSelect={setPicked} /> : null;
      break;
    case "review":
      content = <ReviewTab model={model} selected={chosen} onSelect={setPicked} onFeynman={feynman} />;
      break;
    case "projects":
      content = <ProofTab model={model} />;
      break;
    case "notes":
      content = <NotesTab model={model} open={noteOpen} onOpen={setNotesFor} />;
      break;
    case "tree":
      content = null;
  }

  const flush = tab === "tree";

  return (
    <Workbench flush={flush}>
      <WorkbenchHeader
        title={track.fields.goal}
        leading={<RoomMark />}
        meta={
          <>
            <Tag tone={track.fields.phase === "complete" ? "accent" : "plain"}>{PHASE_WORDS[track.fields.phase]}</Tag>
            <Tag tone={model.slot ? "accent" : "plain"}>{slotLabel}</Tag>
            <Tag>
              <span className="tabular-nums">{model.overall}% mastered</span>
            </Tag>
          </>
        }
        subtitle={`${plural(model.graph.subskills.length, "subskill")} · ${String(model.frontier.size)} on the frontier · ${plural(model.due, "rep")} due · ${plural(model.attempts.length, "rep")} logged`}
        actions={
          <>
            {tracks.length > 1 ? (
              <Select
                label="Track"
                size="sm"
                value={track.id}
                options={options}
                onValueChange={(value) => {
                  const next = tracks.find((each) => each.id === value);
                  if (next) onTrack(next.id);
                }}
                className="w-56 max-sheet:w-full"
              />
            ) : null}
            <NewTrack slots={slots} onCreated={onTrack} />
            <AskLiber />
          </>
        }
        tabs={{
          id: TABS_ID,
          label: `${track.fields.goal} sections`,
          items,
          value: tab,
          onValueChange: (id) => {
            if (isLearnTab(id)) onTab(id);
          },
        }}
      />
      {flush ? (
        <WorkbenchBody flush>
          <TabPanel tabs={TABS_ID} value="tree" className="flex min-h-0 w-full flex-1">
            <TreeTab model={model} selected={treeFocus} onSelect={setPicked} onStudy={study} onFeynman={feynman} onGrill={grill} />
          </TabPanel>
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <TabPanel tabs={TABS_ID} value={tab}>
            <div key={tab} className="arrive">
              {content}
            </div>
          </TabPanel>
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
  const [tab, setTab] = useState<LearnTab>("overview");

  const find = (id: ItemId<"skill_track"> | null | undefined) => (id ? tracks.find((each) => each.id === id) : undefined);
  const track = find(trackId) ?? find(slots?.fields.first) ?? find(slots?.fields.second) ?? tracks[0];

  const open = (id: ItemId<"skill_track">) => {
    setTrackId(id);
    setTab("overview");
  };

  if (!track) return <EmptyAcademy slots={slots} onCreated={open} />;
  return (
    <Academy
      key={track.id}
      track={track}
      tracks={tracks}
      slots={slots}
      attempts={attempts}
      tab={tab}
      onTab={setTab}
      onTrack={setTrackId}
    />
  );
}
