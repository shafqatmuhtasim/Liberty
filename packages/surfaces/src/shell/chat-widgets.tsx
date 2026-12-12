import { useItem, useLockdownStatus } from "@liberty/client";
import { Button, Card, CheckCircleIcon, CheckIcon, ChipButton, CopyIcon, LockdownIcon, ReplyArrowIcon, Segmented, Textarea, cn, toast } from "@liberty/ds";
import type { CoreBlock, CoreBlockName, Item } from "@liberty/domain";
import { create, edit, instantMs } from "@liberty/domain";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "./actions";
import { useShell } from "./context";
import { MAX_PRIORITIES } from "./day-plan";
import { PRESETS, durationWords, presetName, startEdits, untilFrom, useTighten } from "./lock-presets";
import { StatusMark, Tag } from "./parts";
import type { StatusState } from "./parts";
import { parseSpaceBody } from "./space-tabs";
import { dueLabel, hhmm, localDay } from "./time";
import { valueWords } from "./words";
import { ComparisonTableWidget } from "./widgets/comparison-table";
import { DayTimelineWidget } from "./widgets/day-timeline";
import { HabitStatWidget } from "./widgets/habit-stat";
import { BLOCK_NAME, byFocus, excerpt, isOpenTask, ofKind, plural, useHydratedBlock } from "./widgets/hydration";
import type { BlockOf } from "./widgets/hydration";
import { MetricStatWidget } from "./widgets/metric-stat";
import { RecallTableWidget } from "./widgets/recall-table";
import { PriorityStackWidget, TaskBoardWidget, TaskLines, TaskListWidget } from "./widgets/task-collection";
import { Jump, Quiet, WidgetCard } from "./widgets/widget-grid";

/*
 * Liber's blocks, drawn as live instruments in the chat. Bound blocks read the replica on every render, so a card in
 * an old message still shows today's truth, and every control on them commits a real change at once. The larger
 * instruments live in widgets/; this file holds the rest and picks one for each block.
 */

/* ------------------------------------------------------------------------------------------------------------------ */
/* Spaces and tasks                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

function SpaceOverview({ block }: { block: BlockOf<"space_overview"> }) {
  const { openSpace } = useShell();
  const items = useHydratedBlock(block);
  const space = ofKind(items, "space")[0];
  if (!space) {
    return (
      <WidgetCard title={BLOCK_NAME.space_overview}>
        <Quiet>This Space is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const tasks = ofKind(items, "task");
  const open = tasks.filter(isOpenTask).toSorted(byFocus);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const decisions = ofKind(items, "decision").filter((each) => each.fields.state === "open").length;
  const brief = excerpt(parseSpaceBody(space.body).brief, 140);
  const tally = [plural(open.length, "open task"), doing > 0 ? `${String(doing)} in progress` : null, decisions > 0 ? plural(decisions, "open decision") : null].filter(Boolean).join(" · ");
  return (
    <WidgetCard
      title={space.fields.name}
      meta={tally}
      action={
        <Jump
          label="Space"
          onClick={() => {
            openSpace(space.id);
          }}
        />
      }
    >
      {brief ? <p className="text-label text-pretty text-ink-2">{brief}</p> : null}
      <TaskLines tasks={open.slice(0, 5)} showSpace={false} label={`Open tasks in ${space.fields.name}`} spaceId={space.id} add={`Add to ${space.fields.name}`} />
      {open.length > 5 ? <p className="text-caption text-ink-3 tabular-nums">{plural(open.length - 5, "more open task")}</p> : null}
    </WidgetCard>
  );
}

const STATUS_OF: Readonly<Record<Item<"task">["fields"]["state"], StatusState>> = { done: "done", doing: "doing", todo: "todo", dropped: "off" };

function Roadmap({ block }: { block: BlockOf<"roadmap"> }) {
  const tasks = ofKind(useHydratedBlock(block), "task");
  const depth = new Map<string, number>();
  for (const task of tasks) depth.set(task.id, task.fields.parent ? (depth.get(task.fields.parent) ?? 0) + 1 : 0);
  const [root, ...rest] = tasks;
  const done = rest.filter((task) => task.fields.state === "done").length;
  return (
    <WidgetCard title={root?.fields.title ?? BLOCK_NAME.roadmap} meta={rest.length > 0 ? `${String(done)} of ${String(rest.length)} steps done` : null}>
      {rest.length > 0 ? (
        <ul aria-label="Steps" className="flex flex-col gap-2">
          {rest.slice(0, 12).map((task) => (
            <li key={task.id} className={cn("flex items-start gap-2.5 text-label", (depth.get(task.id) ?? 1) > 1 && "ps-6.5")}>
              <span className="pt-0.5">
                <StatusMark state={STATUS_OF[task.fields.state]} />
              </span>
              <span className={cn("min-w-0 flex-1 text-pretty", task.fields.state === "done" ? "text-ink-3" : "text-ink")}>{task.fields.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>No steps under this yet.</Quiet>
      )}
    </WidgetCard>
  );
}

const DECISION_STATE: Readonly<Record<Item<"decision">["fields"]["state"], { readonly label: string; readonly tone: "plain" | "accent" }>> = {
  open: { label: "Open", tone: "accent" },
  decided: { label: "Decided", tone: "plain" },
  reversed: { label: "Reversed", tone: "plain" },
};

function Decision({ block }: { block: BlockOf<"decision"> }) {
  const { openSpace } = useShell();
  const decision = ofKind(useHydratedBlock(block), "decision")[0];
  if (!decision) {
    return (
      <WidgetCard title={BLOCK_NAME.decision}>
        <Quiet>This decision is archived or gone.</Quiet>
      </WidgetCard>
    );
  }
  const { title, state, choice, rejected } = decision.fields;
  const why = excerpt(decision.body, 180);
  const look = DECISION_STATE[state];
  const spaceId = decision.spaceId;
  return (
    <WidgetCard
      title={title}
      meta={<Tag tone={look.tone}>{look.label}</Tag>}
      action={
        spaceId ? (
          <Jump
            label="Space"
            onClick={() => {
              openSpace(spaceId);
            }}
          />
        ) : null
      }
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-label">
        {choice ? (
          <>
            <dt className="text-ink-3">Chose</dt>
            <dd className="text-pretty text-ink">{choice}</dd>
          </>
        ) : null}
        {rejected.length > 0 ? (
          <>
            <dt className="text-ink-3">Ruled out</dt>
            <dd className="text-pretty text-ink-2">{rejected.join(", ")}</dd>
          </>
        ) : null}
      </dl>
      {why ? <p className="text-label text-pretty text-ink-2">{why}</p> : null}
    </WidgetCard>
  );
}

function PeopleNotes({ block }: { block: BlockOf<"people_notes"> }) {
  const items = useHydratedBlock(block);
  const people = ofKind(items, "person");
  const notes = ofKind(items, "note");
  return (
    <WidgetCard title={BLOCK_NAME.people_notes} meta={`${plural(people.length, "person")} · ${plural(notes.length, "note")}`}>
      {people.length === 0 && notes.length === 0 ? <Quiet>No people or notes in this Space yet.</Quiet> : null}
      {people.length > 0 ? (
        <ul aria-label="People" className="flex flex-col gap-1.5">
          {people.slice(0, 6).map((person) => (
            <li key={person.id} className="flex items-baseline gap-2 text-label">
              <span className="text-ink">{person.fields.name}</span>
              {person.fields.role ? <span className="truncate text-caption text-ink-3">{person.fields.role}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {notes.length > 0 ? (
        <ul aria-label="Notes" className="flex flex-col gap-1.5">
          {notes.slice(0, 6).map((note) => (
            <li key={note.id} className="text-label text-pretty text-ink-2">
              {note.fields.title}
            </li>
          ))}
        </ul>
      ) : null}
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Today                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------ */

const ENERGY: readonly { readonly value: Item<"check_in">["fields"]["energy"]; readonly label: string }[] = [
  { value: "low_battery", label: "Low battery" },
  { value: "normal", label: "Normal" },
  { value: "full_send", label: "Full send" },
];
const isEnergy = (value: string): value is Item<"check_in">["fields"]["energy"] => ENERGY.some((each) => each.value === value);
const MOODS = [1, 2, 3, 4, 5] as const;
const ROOM_WORD = { today: "Today", learn: "Learn", lockdown: "Lockdown" } as const;

function DayBrief({ block }: { block: BlockOf<"day_brief"> }) {
  const { go } = useShell();
  const items = useHydratedBlock(block);
  const plan = ofKind(items, "day_plan")[0];
  const checkIn = ofKind(items, "check_in")[0];
  const tasks = ofKind(items, "task");
  const habits = ofKind(items, "habit");
  const logs = ofKind(items, "habit_log");
  const tracks = ofKind(items, "skill_track").filter((track) => track.fields.phase !== "parked" && track.fields.phase !== "complete");
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const priorities = (plan?.fields.priorities ?? []).flatMap((id) => {
    const task = byId.get(id);
    return task ? [task] : [];
  });
  const prioritiesDone = priorities.filter((task) => task.fields.state === "done").length;
  const openTasks = tasks.filter(isOpenTask).length;
  const habitsDone = new Set(logs.filter((log) => log.fields.result === "done").map((log) => log.fields.habit)).size;
  const energy = ENERGY.find((each) => each.value === checkIn?.fields.energy)?.label;
  return (
    <WidgetCard title={block.params.on === localDay() ? BLOCK_NAME.day_brief : `At a glance: ${dueLabel(block.params.on).words}`} meta={energy ? `Energy: ${energy}` : "No check-in yet"}>
      <p className="flex items-baseline gap-2">
        <span className="text-heading text-ink tabular-nums">{`${String(prioritiesDone)}/${String(priorities.length || MAX_PRIORITIES)}`}</span>
        <span className="text-label text-ink-3">priorities done</span>
      </p>
      <dl className="flex flex-col text-label">
        {[
          { term: "Open tasks", value: String(openTasks) },
          { term: "Habits", value: `${String(habitsDone)}/${String(habits.length)}` },
          { term: "Tracks", value: String(tracks.length) },
        ].map((row) => (
          <div key={row.term} className="flex items-center justify-between gap-3 border-t border-line py-2.5">
            <dt className="text-ink-3">{row.term}</dt>
            <dd className="text-ink tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      {priorities.length > 0 ? <TaskLines tasks={priorities} showSpace label="Today’s priorities" /> : <Quiet>No priorities pinned yet. Pin up to three.</Quiet>}
      <div className="flex flex-wrap gap-2">
        {(["today", "learn", "lockdown"] as const).map((room) => (
          <ChipButton
            key={room}
            variant="line"
            onClick={() => {
              go(room);
            }}
          >
            {ROOM_WORD[room]}
          </ChipButton>
        ))}
      </div>
    </WidgetCard>
  );
}

function CheckInCard({ block }: { block: BlockOf<"check_in_card"> }) {
  const commit = useCommit();
  const checkIn = ofKind(useHydratedBlock(block), "check_in")[0];
  const on = block.params.on;
  const energy = checkIn?.fields.energy;
  const mood = checkIn?.fields.mood ?? null;
  const setEnergy = (value: string) => {
    if (!isEnergy(value) || value === energy) return;
    const label = ENERGY.find((each) => each.value === value)?.label ?? value;
    void commit(`Energy: ${label}`, checkIn ? edit(checkIn, { energy: value }) : create("check_in", null, { on, energy: value, mood: null }));
  };
  const setMood = (value: number) => {
    if (value === mood) return;
    void commit(`Mood: ${String(value)} of 5`, checkIn ? edit(checkIn, { mood: value }) : create("check_in", null, { on, energy: "normal", mood: value }));
  };
  return (
    <WidgetCard title={on === localDay() ? "How are you today?" : `Check-in for ${dueLabel(on).words}`} meta={checkIn ? "Saved. Change it any time today." : "Two taps. Liber plans around it."}>
      <div className="flex flex-col gap-1.5">
        <p className="text-caption text-ink-3">Energy</p>
        <Segmented label="Energy" value={energy ?? ""} options={ENERGY} onValueChange={setEnergy} className="w-full" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-caption text-ink-3">Mood</p>
        <div role="group" aria-label="Mood, 1 to 5" className="flex flex-wrap gap-1.5">
          {MOODS.map((value) => (
            <ChipButton
              key={value}
              aria-pressed={mood === value}
              aria-label={`Mood ${String(value)} of 5`}
              onClick={() => {
                setMood(value);
              }}
              className="min-w-11 justify-center"
            >
              <span className="tabular-nums">{value}</span>
            </ChipButton>
          ))}
        </div>
      </div>
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Learn                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------ */

function SocraticDrill({ block }: { block: BlockOf<"socratic_drill"> }) {
  const { ask } = useShell();
  const items = useHydratedBlock(block);
  const track = ofKind(items, "skill_track")[0];
  const attempts = ofKind(items, "attempt").length;
  const [answer, setAnswer] = useState("");
  const [sent, setSent] = useState(false);
  const { question, subskill } = block.params;
  const name = track?.fields.graph.subskills.find((each) => each.id === subskill)?.name ?? valueWords(subskill);
  const goal = track?.fields.goal ?? "this";
  const attempt = answer.trim();
  return (
    <div className="arrive @container">
      <Card variant="raised" padding="none" clip>
        <div className="flex flex-col gap-3.5 px-4 py-3.5">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tag tone="accent">{name}</Tag>
              {attempts > 0 ? <span className="text-caption text-ink-3 tabular-nums">{`${plural(attempts, "attempt")} so far`}</span> : null}
            </div>
            <h3 className="text-section text-pretty wrap-break-word text-ink">{question}</h3>
          </div>
          {sent ? (
            <p className="flex items-center gap-1.5 text-label text-ink-3">
              <CheckCircleIcon size={14} />
              Sent to Liber for grading.
            </p>
          ) : (
            <form
              aria-label="Your attempt"
              className="flex flex-col gap-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                if (!attempt) return;
                setSent(true);
                ask(`My attempt at "${question}" (${name}, "${goal}" track):\n\n${attempt}\n\nGrade it honestly, show me the gap, and log the attempt.`);
              }}
            >
              <Textarea
                label="Your answer"
                hideLabel
                autoGrow
                rows={3}
                placeholder="Explain it in your own words"
                value={answer}
                onChange={(event) => {
                  setAnswer(event.target.value);
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={!attempt}>
                  Submit attempt
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    ask(`Give me one hint for "${question}" on my "${goal}" track. Not the answer.`);
                  }}
                >
                  Hint
                </Button>
              </div>
            </form>
          )}
        </div>
      </Card>
    </div>
  );
}

function Diagnostic({ block }: { block: BlockOf<"diagnostic"> }) {
  const { ask } = useShell();
  const track = useItem(block.params.track);
  const goal = track?.kind === "skill_track" ? track.fields.goal : "my";
  const questions = block.params.questions;
  return (
    <WidgetCard title={BLOCK_NAME.diagnostic} meta={`${plural(questions.length, "question")} · finds where you stand`}>
      <ol aria-label="Questions" className="flex flex-col">
        {questions.map((question, index) => (
          <li key={question} className="flex items-start gap-3 border-t border-line py-2.5">
            <span className="w-4 shrink-0 text-label text-ink-3 tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1 text-label text-pretty text-ink">{question}</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                ask(`Diagnostic for my "${goal}" track. Ask me this and wait for my answer: ${question}`);
              }}
              className="-my-1 shrink-0"
            >
              Answer
            </Button>
          </li>
        ))}
      </ol>
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            ask(`Run the diagnostic for my "${goal}" track one question at a time, starting with: ${questions[0]}`);
          }}
        >
          Answer in chat
        </Button>
      </div>
    </WidgetCard>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Authored                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Bare hairline pills straight on the chat canvas: the prompt as a quiet line, then one row per choice. */
function ActionChoices({ block }: { block: BlockOf<"action_choices"> }) {
  const { ask } = useShell();
  const [picked, setPicked] = useState<string | null>(null);
  const prompt = useId();
  return (
    <div className="arrive flex flex-col gap-2">
      <p id={prompt} className="text-label text-pretty text-ink-3">
        {block.params.prompt}
      </p>
      <ul aria-labelledby={prompt} className="flex flex-col items-start gap-1.5">
        {block.params.choices.map((choice) => {
          const chosen = picked === choice.label;
          return (
            <li key={choice.label} className="max-w-full">
              <ChipButton
                variant="follow-up"
                icon={<ReplyArrowIcon />}
                aria-pressed={chosen}
                title={choice.detail ?? undefined}
                disabled={picked !== null && !chosen}
                onClick={() => {
                  if (picked !== null) return;
                  setPicked(choice.label);
                  ask(choice.reply);
                }}
                className="max-w-full"
              >
                <span className="truncate">{choice.label}</span>
              </ChipButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LockdownCard({ block }: { block: BlockOf<"lockdown_card"> }) {
  const { go } = useShell();
  const status = useLockdownStatus();
  const tighten = useTighten();
  const [armed, setArmed] = useState(false);
  const { preset: presetId, minutes, why } = block.params;
  const preset = PRESETS.find((each) => each.id === presetId) ?? PRESETS[0];
  const locked = status !== "pc_offline" && status.lock.state === "locked" ? status.lock : null;
  const open = (
    <Jump
      label="Lockdown"
      onClick={() => {
        go("lockdown");
      }}
    />
  );
  if (locked) {
    return (
      <WidgetCard title={`${presetName(locked.preset)} is on`} lead={<LockdownIcon size={18} />} meta={`Until ${hhmm(instantMs(locked.until))}`} action={open}>
        {locked.why ? <p className="text-label text-pretty text-ink-2">{locked.why}</p> : null}
      </WidgetCard>
    );
  }
  return (
    <WidgetCard title={preset ? preset.name : presetName(presetId)} lead={<LockdownIcon size={18} />} meta={durationWords(minutes)} action={open}>
      {why ? <p className="text-body-sm text-pretty text-ink">{why}</p> : null}
      {preset ? <p className="text-caption text-pretty text-ink-3">{preset.line}</p> : null}
      {status === "pc_offline" ? <p className="text-caption text-ink-3">Your PC is offline. The lock waits until it reconnects.</p> : null}
      <div>
        <Button
          variant="primary"
          size="sm"
          icon={<LockdownIcon />}
          loading={tighten.busy}
          disabled={armed || !preset}
          onClick={() => {
            if (!preset) return;
            void tighten.run(startEdits(preset, untilFrom(Date.now(), minutes), why), `Locked in until ${hhmm(Date.now() + minutes * 60_000)}.`).then((result) => {
              if (result !== "failed") setArmed(true);
            });
          }}
        >
          {armed ? "Locked in" : "Lock in"}
        </Button>
      </div>
    </WidgetCard>
  );
}

function FirstStep({ block }: { block: BlockOf<"first_step"> }) {
  const tighten = useTighten();
  const [done, setDone] = useState(false);
  const { goal, step, minutes } = block.params;
  const focus = PRESETS.find((each) => each.id === "focus");
  return (
    <WidgetCard title={step} meta={goal} lead={<Tag>{`${String(minutes)} min`}</Tag>}>
      <div className="flex flex-wrap items-center gap-2">
        {focus && !done ? (
          <Button
            variant="primary"
            size="sm"
            icon={<LockdownIcon />}
            loading={tighten.busy}
            onClick={() => {
              void tighten.run(startEdits(focus, untilFrom(Date.now(), minutes), step), `Focus on until ${hhmm(Date.now() + minutes * 60_000)}.`);
            }}
          >
            Start focus
          </Button>
        ) : null}
        <Button
          variant={done ? "ghost" : "secondary"}
          size="sm"
          icon={done ? <CheckCircleIcon filled /> : <CheckIcon />}
          aria-pressed={done}
          onClick={() => {
            setDone(!done);
          }}
        >
          {done ? "Done" : "Mark done"}
        </Button>
      </div>
    </WidgetCard>
  );
}

/** Longest-path layers, a cycle broken where it is met, then each layer ordered by where its parents sit. */
function layerNodes(nodes: readonly { readonly id: string }[], links: readonly (readonly [string, string])[]): readonly (readonly string[])[] {
  const ids = [...new Set(nodes.map((node) => node.id))];
  const known = new Set(ids);
  const edges = links.filter(([from, to]) => known.has(from) && known.has(to) && from !== to);
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const [, to] of edges) indegree.set(to, (indegree.get(to) ?? 0) + 1);
  const layer = new Map<string, number>();
  const ready = ids.filter((id) => indegree.get(id) === 0);
  for (const id of ready) layer.set(id, 0);
  while (ready.length > 0) {
    const id = ready.shift() as string;
    for (const [from, to] of edges) {
      if (from !== id) continue;
      layer.set(to, Math.max(layer.get(to) ?? 0, (layer.get(id) ?? 0) + 1));
      const left = (indegree.get(to) ?? 0) - 1;
      indegree.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  for (const id of ids) {
    if (layer.has(id)) continue;
    const parents = edges.filter(([, to]) => to === id).flatMap(([from]) => (layer.has(from) ? [layer.get(from) as number] : []));
    layer.set(id, parents.length > 0 ? Math.max(...parents) + 1 : 0);
  }
  const depth = Math.max(0, ...layer.values());
  const rows: string[][] = Array.from({ length: depth + 1 }, () => []);
  for (const id of ids) rows[layer.get(id) ?? 0]?.push(id);
  const place = new Map<string, number>();
  return rows
    .filter((row) => row.length > 0)
    .map((row) => {
      const weight = (id: string) => {
        const parents = edges.filter(([from, to]) => to === id && place.has(from)).map(([from]) => place.get(from) as number);
        return parents.length > 0 ? parents.reduce((sum, at) => sum + at, 0) / parents.length : Number.POSITIVE_INFINITY;
      };
      const ordered = row.toSorted((a, b) => weight(a) - weight(b));
      ordered.forEach((id, index) => place.set(id, index - (ordered.length - 1) / 2));
      return ordered;
    });
}

interface DrawnEdge {
  readonly key: string;
  readonly d: string;
}

/** A directed graph: nodes as hairline chips in layers, edges as curves with arrowheads, measured from the chips themselves. */
function ConceptDiagram({ block }: { block: BlockOf<"concept_diagram"> }) {
  const { nodes, links, title } = block.params;
  const rows = layerNodes(nodes, links);
  const labels = new Map(nodes.map((node) => [node.id, node.label]));
  const box = useRef<HTMLDivElement>(null);
  const head = useId();
  const [drawn, setDrawn] = useState<{ readonly w: number; readonly h: number; readonly edges: readonly DrawnEdge[] } | null>(null);
  // Re-measure when the drawing changes shape; a resize re-measures on its own.
  const shape = JSON.stringify({ rows, links });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const origin = el.getBoundingClientRect();
      const at = new Map<string, DOMRect>();
      for (const node of el.querySelectorAll<HTMLElement>("[data-node]")) at.set(node.dataset.node ?? "", node.getBoundingClientRect());
      const edges: DrawnEdge[] = [];
      for (const [from, to] of (JSON.parse(shape) as { links: [string, string][] }).links) {
        const a = at.get(from);
        const b = at.get(to);
        if (!a || !b || from === to) continue;
        const down = b.top >= a.bottom;
        const sx = a.left + a.width / 2 - origin.left;
        const sy = (down ? a.bottom : a.top) - origin.top;
        const ex = b.left + b.width / 2 - origin.left;
        const ey = (down ? b.top - 3 : b.bottom + 3) - origin.top;
        const bend = (ey - sy) / 2;
        edges.push({ key: `${from}>${to}`, d: `M${sx.toFixed(1)} ${sy.toFixed(1)} C${sx.toFixed(1)} ${(sy + bend).toFixed(1)} ${ex.toFixed(1)} ${(ey - bend).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}` });
      }
      setDrawn({ w: origin.width, h: origin.height, edges });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [shape]);

  return (
    <WidgetCard title={title ?? BLOCK_NAME.concept_diagram} meta={`${plural(nodes.length, "idea")} · ${plural(links.length, "link")}`}>
      <div className="border-t border-line px-1 pt-5 pb-2">
        <figure ref={box} aria-label={title ?? "Concept map"} className="relative flex flex-col gap-y-8">
          {drawn ? (
            <svg aria-hidden="true" width={drawn.w} height={drawn.h} className="pointer-events-none absolute inset-0 overflow-visible">
              <defs>
                <marker id={head} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={8} markerHeight={8} markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M0.5 0.75 L7.5 4 L0.5 7.25 Z" className="fill-ink-3" />
                </marker>
              </defs>
              {drawn.edges.map((edge) => (
                <path key={edge.key} d={edge.d} strokeWidth={1.25} markerEnd={`url(#${head})`} className="fill-none stroke-ink-4" />
              ))}
            </svg>
          ) : null}
          {rows.map((row) => (
            <div key={row.join("|")} className="relative flex flex-wrap justify-center gap-x-3 gap-y-2">
              {row.map((id) => (
                <span key={id} data-node={id} className="max-w-48 rounded-row bg-sunken px-2.5 py-1.5 text-center text-label text-pretty text-ink">
                  {labels.get(id) ?? id}
                </span>
              ))}
            </div>
          ))}
          <figcaption className="sr-only">{links.map(([from, to]) => `${labels.get(from) ?? from} leads to ${labels.get(to) ?? to}`).join(". ")}</figcaption>
        </figure>
      </div>
    </WidgetCard>
  );
}

function DraftReply({ block }: { block: BlockOf<"draft_reply"> }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1600);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);
  return (
    <WidgetCard
      title={BLOCK_NAME.draft_reply}
      meta="A draft only. Nothing sends it."
      action={
        <Button
          variant="ghost"
          size="xs"
          icon={copied ? <CheckIcon /> : <CopyIcon />}
          onClick={() => {
            void navigator.clipboard
              .writeText(block.params.text)
              .then(() => {
                setCopied(true);
              })
              .catch(() => {
                toast("Copy failed. Select it and copy by hand.");
              });
          }}
        >
          {copied ? "Copied" : "Copy draft"}
        </Button>
      }
    >
      <p className="border-t border-line pt-3 text-body-sm leading-relaxed text-pretty whitespace-pre-line text-ink">{block.params.text}</p>
    </WidgetCard>
  );
}

function WeeklyReview({ block }: { block: BlockOf<"weekly_review"> }) {
  const { ask } = useShell();
  return (
    <WidgetCard title={BLOCK_NAME.weekly_review} meta={`The week of ${block.params.weekOf}`}>
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            ask(`Walk me through my weekly review for the week of ${block.params.weekOf}: what moved, what slipped, and the three things that matter next week.`);
          }}
        >
          Review it with Liber
        </Button>
      </div>
    </WidgetCard>
  );
}

function MirrorCard({ title, line }: { title: string; line: string }) {
  const { go } = useShell();
  return (
    <WidgetCard
      title={title}
      meta={line}
      action={
        <Jump
          label="Inbox"
          onClick={() => {
            go("inbox");
          }}
        />
      }
    />
  );
}

function MirrorFeed({ block }: { block: BlockOf<"mirror_feed"> }) {
  const space = ofKind(useHydratedBlock(block), "space")[0];
  return <MirrorCard title={space ? `Signals for ${space.fields.name}` : BLOCK_NAME.mirror_feed} line="Cards from your connected sources, sealed until you pull one in." />;
}

function MirrorRef() {
  return <MirrorCard title={BLOCK_NAME.mirror_ref} line="A card from your inbox, sealed until you pull it in." />;
}

type WidgetViews = { readonly [N in CoreBlockName]: (props: { readonly block: BlockOf<N> }) => ReactNode };

/** Every core block has exactly one widget; the compiler rejects a missing one. */
const WIDGETS: WidgetViews = {
  space_overview: SpaceOverview,
  priority_stack: PriorityStackWidget,
  task_board: TaskBoardWidget,
  task_list: TaskListWidget,
  micro_task: TaskListWidget,
  roadmap: Roadmap,
  decision: Decision,
  people_notes: PeopleNotes,
  day_timeline: DayTimelineWidget,
  day_brief: DayBrief,
  check_in_card: CheckInCard,
  habit_rhythm: HabitStatWidget,
  skill_graph: RecallTableWidget,
  socratic_drill: SocraticDrill,
  diagnostic: Diagnostic,
  action_choices: ActionChoices,
  lockdown_card: LockdownCard,
  first_step: FirstStep,
  comparison: ComparisonTableWidget,
  concept_diagram: ConceptDiagram,
  draft_reply: DraftReply,
  metric_chart: MetricStatWidget,
  weekly_review: WeeklyReview,
  mirror_feed: MirrorFeed,
  mirror_ref: MirrorRef,
};

/** One core block, drawn as its live widget. */
export function CoreBlockWidget({ block }: { block: CoreBlock }) {
  const Widget = WIDGETS[block.type] as (props: { readonly block: CoreBlock }) => ReactNode;
  return <Widget block={block} />;
}
