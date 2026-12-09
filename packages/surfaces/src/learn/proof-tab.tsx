import { useItems } from "@liberty/client";
import { Button, Field, IconButton, Segmented, Select, Switch, cn } from "@liberty/ds";
import type { DrillId, Item, ItemId, SubskillId } from "@liberty/domain";
import { archive, create, edit, encompassCredit, instantFromMs } from "@liberty/domain";
import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  ChatCircleDotsIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleDashedIcon,
  CircleHalfIcon,
  FlagCheckeredIcon,
  GavelIcon,
  PlayIcon,
  TrophyIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { CSSProperties } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { GradeBar } from "./grade-bar";
import type { GateCondition, Grade, Help, TrackModel } from "./model";
import { GRADE_WORDS, HELP_WORDS, plural, proofPrefix } from "./model";
import { Panel, PanelEmpty } from "./parts";
import { Resources } from "./resources";

type Task = Item<"task">;
type DefenseMode = "integrative_final" | "real_world_rep";

const DEFENSE_MODES = [
  { value: "integrative_final", label: "Integrative final" },
  { value: "real_world_rep", label: "Real-world rep" },
] as const;

function Condition({ condition }: { condition: GateCondition }) {
  const met = condition.have >= condition.need;
  const share = condition.need === 0 ? 0 : Math.min(100, Math.round((condition.have / condition.need) * 100));
  const fill = { width: `${String(share)}%` } as CSSProperties;
  return (
    <li className="flex items-center gap-3.5 border-t border-line py-3 ps-4.5 pe-5 first:border-t-0">
      {met ? (
        <CheckCircleIcon size={18} weight="fill" aria-hidden="true" className="shrink-0 text-positive" />
      ) : (
        <CircleDashedIcon size={18} aria-hidden="true" className="shrink-0 text-ink-4" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-body-sm font-medium text-ink">{condition.label}</p>
        <p className="text-caption text-pretty text-ink-3">{condition.line}</p>
      </div>
      <span aria-hidden="true" className="block h-1 w-24 shrink-0 overflow-hidden rounded-full bg-track @max-room-narrow/horizon:hidden">
        <span style={fill} className={cn("block h-full rounded-full transition-[width] duration-ring ease-out", met ? "bg-positive" : "bg-accent")} />
      </span>
      <span className="w-12 shrink-0 text-end text-label font-medium text-ink tabular-nums">
        {condition.have}
        <span className="text-ink-3">/{condition.need}</span>
      </span>
      <span className="sr-only">{met ? "Met" : `${String(condition.have)} of ${String(condition.need)}`}</span>
    </li>
  );
}

/** The gate as a checklist: what assessment needs and how close you are, the honours beyond it, and the move once it opens. */
function Gate({ model }: { model: TrackModel }) {
  const commit = useCommit();
  const required = model.conditions.filter((c) => c.required);
  const honours = model.conditions.filter((c) => !c.required);
  const { track, gate } = model;
  const phase = track.fields.phase;
  return (
    <Panel
      title="Assessment gate"
      note={gate.ready ? "Open" : `${plural(gate.missing.length, "requirement")} left`}
      actions={
        gate.ready && phase !== "assessing" && phase !== "complete" ? (
          <Button variant="primary" size="xs" icon={<GavelIcon />} onClick={() => void commit(`${track.fields.goal} is ready for assessment`, edit(track, { phase: "assessing" }))}>
            Start assessment
          </Button>
        ) : gate.ready && phase === "assessing" ? (
          <Button variant="primary" size="xs" icon={<TrophyIcon />} onClick={() => void commit(`${track.fields.goal} complete`, edit(track, { phase: "complete" }))}>
            Complete track
          </Button>
        ) : null
      }
    >
      <ul aria-label="Required" className="flex flex-col">
        {required.map((condition) => (
          <Condition key={condition.id} condition={condition} />
        ))}
      </ul>
      <p className="border-t border-line bg-sunken px-4.5 py-2 text-caption font-medium text-ink-3">Honours · optional</p>
      <ul aria-label="Honours" className="flex flex-col border-t border-line">
        {honours.map((condition) => (
          <Condition key={condition.id} condition={condition} />
        ))}
      </ul>
    </Panel>
  );
}

/** The subskill a defense lands on by default: the deepest one nothing else builds on. */
function capstoneOf(model: TrackModel): SubskillId | null {
  const sinks = model.graph.subskills.filter((s) => !model.graph.edges.some((e) => e.from === s.id));
  const deepest = sinks.toSorted((a, b) => encompassCredit(model.graph, b.id).size - encompassCredit(model.graph, a.id).size)[0];
  return deepest?.id ?? model.graph.subskills[0]?.id ?? null;
}

/** Log a formal defense: an integrative final or a real-world rep, graded like any other attempt. */
function DefenseLogger({ model, challenge, onDone }: { model: TrackModel; challenge: Task | null; onDone: () => void }) {
  const commit = useCommit();
  const [mode, setMode] = useState<DefenseMode>("integrative_final");
  const [subskill, setSubskill] = useState<SubskillId | null>(() => capstoneOf(model));
  const [help, setHelp] = useState<Help>("unaided");
  const [edgeCase, setEdgeCase] = useState(false);
  const target = subskill ?? capstoneOf(model);

  const grade = (value: Grade) => {
    if (!target) return;
    void commit(
      `${GRADE_WORDS[value]} on the ${mode === "integrative_final" ? "integrative final" : "real-world rep"}`,
      create("attempt", model.track.spaceId, {
        track: model.track.id,
        subskill: target,
        drill: `proof-${challenge?.id ?? "track"}-${Date.now().toString(36)}` as DrillId,
        mode,
        grade: value,
        help,
        edgeCase,
        at: instantFromMs(Date.now()),
      }),
    );
    onDone();
  };

  return (
    <div className="arrive flex flex-col gap-4 rounded-lg bg-sunken p-4.5 shadow-hairline">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-medium text-ink">Log a defense{challenge ? `: ${challenge.fields.title.slice(proofPrefix(model.track.fields.goal).length)}` : ""}</p>
          <p className="mt-0.5 text-caption text-ink-3">An unaided pass on the final opens the gate.</p>
        </div>
        <IconButton label="Close" icon={<XIcon />} onClick={onDone} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Kind of defense"
          value={mode}
          options={DEFENSE_MODES}
          onValueChange={(value) => {
            setMode(value === "real_world_rep" ? "real_world_rep" : "integrative_final");
          }}
        />
        <Select
          label="Subskill"
          size="sm"
          value={target ?? ""}
          options={model.graph.subskills.map((s) => ({ value: s.id, label: s.name }))}
          onValueChange={(value) => {
            const found = model.graph.subskills.find((s) => s.id === value);
            if (found) setSubskill(found.id);
          }}
          className="min-w-56 flex-1"
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Segmented
          label="How much help you had"
          value={help}
          options={(["unaided", "hinted"] as const).map((value) => ({ value, label: HELP_WORDS[value] }))}
          onValueChange={(value) => {
            setHelp(value === "hinted" ? "hinted" : "unaided");
          }}
        />
        <label className="flex items-center gap-2.5 text-label font-medium text-ink-2">
          <Switch label="Edge case" size="sm" checked={edgeCase} onCheckedChange={setEdgeCase} />
          Edge case
        </label>
      </div>
      <GradeBar onGrade={grade} disabled={!target} />
    </div>
  );
}

const STATE_ICON = {
  todo: <CircleDashedIcon size={16} aria-hidden="true" className="text-ink-3" />,
  doing: <CircleHalfIcon size={16} weight="fill" aria-hidden="true" className="text-accent" />,
  done: <CheckCircleIcon size={16} weight="fill" aria-hidden="true" className="text-positive" />,
  dropped: <CircleDashedIcon size={16} aria-hidden="true" className="text-ink-4" />,
} as const;

function ChallengeRow({ model, task, defending, onDefend }: { model: TrackModel; task: Task; defending: boolean; onDefend: (open: boolean) => void }) {
  const commit = useCommit();
  const { ask } = useShell();
  const prefix = proofPrefix(model.track.fields.goal);
  const title = task.fields.title.startsWith(prefix) ? task.fields.title.slice(prefix.length) : task.fields.title;
  const { state } = task.fields;
  return (
    <li className="arrive flex flex-col gap-3 border-t border-line px-4.5 py-4 first:border-t-0">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-grid shrink-0">{STATE_ICON[state]}</span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-body font-medium text-pretty", state === "done" ? "text-ink-3 line-through decoration-line-2" : "text-ink")}>{title}</p>
          {task.body ? <p className="mt-1 text-label text-pretty whitespace-pre-line text-ink-2">{task.body}</p> : null}
        </div>
        <IconButton label={`Archive ${title}`} icon={<ArchiveIcon />} onClick={() => void commit(`Archived ${title}`, archive(task))} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 ps-7">
        {state === "todo" ? (
          <Button variant="secondary" size="xs" icon={<PlayIcon weight="fill" />} onClick={() => void commit(`Started ${title}`, edit(task, { state: "doing" }))}>
            Start
          </Button>
        ) : state === "doing" ? (
          <Button variant="secondary" size="xs" icon={<CheckIcon />} onClick={() => void commit(`Shipped ${title}`, edit(task, { state: "done" }))}>
            Mark shipped
          </Button>
        ) : (
          <Button variant="ghost" size="xs" icon={<ArrowCounterClockwiseIcon />} onClick={() => void commit(`Reopened ${title}`, edit(task, { state: "todo" }))}>
            Reopen
          </Button>
        )}
        <Button variant={defending ? "secondary" : "ghost"} size="xs" icon={<FlagCheckeredIcon />} aria-expanded={defending} onClick={() => onDefend(!defending)}>
          Log defense
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={<ChatCircleDotsIcon />}
          onClick={() => {
            ask(
              `Conduct a rigorous mastery defense of my capstone “${title}” for the ${model.track.fields.goal} track. Ask one hard, integrative question at a time across ${model.graph.subskills.map((s) => s.name).join(", ")}. Make me justify trade-offs and edge cases, never give me the answers, and at the end grade the defense Again, Hard, Good or Easy with reasons.`,
            );
          }}
        >
          Defend with Liber
        </Button>
      </div>
      {defending ? <DefenseLogger model={model} challenge={task} onDone={() => onDefend(false)} /> : null}
    </li>
  );
}

function AddChallenge({ model }: { model: TrackModel }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  return (
    <form
      aria-label="Add a capstone"
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-2 border-t border-line px-3.5 py-3 @max-room-narrow/horizon:grid-cols-1"
      onSubmit={(event) => {
        event.preventDefault();
        const called = title.trim();
        if (!called) return;
        setTitle("");
        setBrief("");
        void commit(
          `Capstone: ${called}`,
          create("task", null, { title: `${proofPrefix(model.track.fields.goal)}${called}`, state: "todo", size: "normal", due: null, parent: null }, brief.trim()),
        );
      }}
    >
      <Field
        label="Capstone"
        placeholder="Add a capstone"
        autoComplete="off"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <Field
        label="What shipping it proves"
        placeholder="What it proves (optional)"
        autoComplete="off"
        value={brief}
        onChange={(event) => {
          setBrief(event.target.value);
        }}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!title.trim()}>
        Add
      </Button>
    </form>
  );
}

/** Proof: the assessment gate, the capstones that test it with their defenses, and the resources you study from. */
export function ProofTab({ model }: { model: TrackModel }) {
  const { ask } = useShell();
  const tasks = useItems("task");
  const prefix = proofPrefix(model.track.fields.goal);
  const challenges = tasks.filter((task) => task.fields.title.startsWith(prefix) && task.fields.state !== "dropped");
  const [defending, setDefending] = useState<ItemId<"task"> | "track" | null>(null);
  const finals = model.attempts.filter((a) => a.fields.mode === "integrative_final" || a.fields.mode === "real_world_rep").length;
  const shipped = challenges.filter((task) => task.fields.state === "done").length;

  return (
    <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start gap-10 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-10">
        <Gate model={model} />
        <Panel
          title="Capstones"
          count={challenges.length}
          note={`${String(shipped)} shipped · ${plural(finals, "defense")}`}
          actions={
            <>
              <Button
                variant={defending === "track" ? "secondary" : "ghost"}
                size="xs"
                icon={<FlagCheckeredIcon />}
                aria-expanded={defending === "track"}
                onClick={() => {
                  setDefending(defending === "track" ? null : "track");
                }}
              >
                Log defense
              </Button>
              <Button
                variant="ghost"
                size="xs"
                icon={<GavelIcon />}
                onClick={() => {
                  ask(
                    `Conduct an oral and written mastery defense of my whole ${model.track.fields.goal} track. Ask one hard integrative question at a time that forces me to combine ${model.graph.subskills.map((s) => s.name).join(", ")}. Never give me the answers. At the end, grade the defense Again, Hard, Good or Easy and tell me exactly what to drill next.`,
                  );
                }}
              >
                Defend with Liber
              </Button>
            </>
          }
        >
          {defending === "track" ? (
            <div className="border-b border-line p-4">
              <DefenseLogger model={model} challenge={null} onDone={() => setDefending(null)} />
            </div>
          ) : null}
          {challenges.length > 0 ? (
            <ul aria-label="Capstone challenges" className="flex flex-col">
              {challenges.map((task) => (
                <ChallengeRow
                  key={task.id}
                  model={model}
                  task={task}
                  defending={defending === task.id}
                  onDefend={(open) => {
                    setDefending(open ? task.id : null);
                  }}
                />
              ))}
            </ul>
          ) : (
            <PanelEmpty>No capstones yet. Add a project that proves {model.track.fields.goal}.</PanelEmpty>
          )}
          <AddChallenge model={model} />
        </Panel>
      </div>
      <Resources model={model} />
    </div>
  );
}
