import { Button, Card, ChipButton, Ring, Segmented, Select, Switch, Textarea } from "@liberty/ds";
import type { DrillId, SubskillId } from "@liberty/domain";
import { FIRE_MIN_CREDIT, allowedMoves, create, drillState, encompassCredit, instantFromMs } from "@liberty/domain";
import {
  ArrowClockwiseIcon,
  ArrowRightIcon,
  ChatCircleDotsIcon,
  ChatTeardropTextIcon,
  CheckCircleIcon,
  EyeIcon,
  LightningIcon,
  QuestionIcon,
  SealWarningIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Tag } from "../shell/parts";
import { GradeBar } from "./grade-bar";
import type { Grade, Help, Mode, TrackModel } from "./model";
import { GRADE_WORDS, HELP_WORDS, MODE_WORDS, STATE_LOOK, percent, plural, prereqsOf, weightWords, wordCount } from "./model";

type StudyMode = Extract<Mode, "teach_back_text" | "applied" | "diagnostic" | "real_world_rep">;

const STUDY_MODES: readonly { readonly value: StudyMode; readonly label: string }[] = [
  { value: "teach_back_text", label: "Teach-back" },
  { value: "applied", label: "Applied" },
  { value: "diagnostic", label: "Diagnostic" },
  { value: "real_world_rep", label: "Real-world" },
];

function promptFor(mode: StudyMode, name: string, foundations: string): { readonly title: string; readonly body: string } {
  switch (mode) {
    case "teach_back_text":
      return {
        title: "Explain the core invariant from first principles",
        body: `Teach ${name} to someone who knows ${foundations}. State the one rule everything else follows from, why it has to hold, and what goes wrong without it. No notes, no searching.`,
      };
    case "applied":
      return {
        title: "Solve a concrete failure scenario without references",
        body: `Invent a specific situation where ${name} is the difference between working and broken. Walk through the failure, then fix it step by step, naming each decision you make.`,
      };
    case "diagnostic":
      return {
        title: "Pinpoint what breaks under edge cases",
        body: `List the boundary conditions of ${name}: empty, concurrent, partial, maximal. For each, say exactly what fails, how you would notice, and why it fails there.`,
      };
    case "real_world_rep":
      return {
        title: "Connect it to real production code you wrote",
        body: `Point to a place ${name} showed up in work you shipped or debugged. What did you do, what would you change now, and what does that change prove you understand?`,
      };
  }
}

const newDrill = (subskill: SubskillId): DrillId => `${subskill}-${Date.now().toString(36)}` as DrillId;

interface Receipt {
  readonly grade: Grade;
  readonly before: number;
  readonly refreshed: readonly { readonly id: SubskillId; readonly credit: number }[];
}

interface SessionProps {
  readonly model: TrackModel;
  readonly subskill: SubskillId;
  onSelect(id: SubskillId): void;
}

/** One subskill, studied: the brief and Liber on the left, your attempt and its grade on the right. */
function Session({ model, subskill, onSelect }: SessionProps) {
  const commit = useCommit();
  const { ask } = useShell();
  const [drill, setDrill] = useState(() => newDrill(subskill));
  const [mode, setMode] = useState<StudyMode>("teach_back_text");
  const [help, setHelp] = useState<Help>("unaided");
  const [edgeCase, setEdgeCase] = useState(false);
  const [text, setText] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const { track, graph } = model;
  const name = model.nameOf(subskill);
  const level = model.levelOf(subskill);
  const recall = model.mastery.get(subskill)?.retrievability ?? null;
  const state = model.stateOf(subskill);
  const prereqs = prereqsOf(graph, subskill);
  const foundations = prereqs.length > 0 ? prereqs.map((id) => model.nameOf(id)).join(" and ") : "the basics";
  const prompt = promptFor(mode, name, foundations);
  const phase = drillState(model.attempts.filter((a) => a.fields.drill === drill));
  const moves = allowedMoves(phase);
  const closed = moves.includes("close");
  const words = wordCount(text);
  const helpOptions = (["unaided", "hinted", "after_reveal"] as const)
    .filter((value) => value !== "after_reveal" || moves.includes("reveal") || help === "after_reveal")
    .map((value) => ({ value, label: HELP_WORDS[value] }));
  const credit = [...encompassCredit(graph, subskill)].filter(([, c]) => c >= FIRE_MIN_CREDIT).toSorted((a, b) => b[1] - a[1]);
  const next = model.next && model.next.target !== subskill ? model.next : (model.queue.find((entry) => entry.id !== subskill && entry.why !== "holding") ?? null);
  const nextId = next ? ("target" in next ? next.target : next.id) : null;

  const grade = (value: Grade) => {
    if (closed) return;
    const refreshed =
      value !== "again" && help === "unaided" ? credit.filter(([id]) => model.mastery.get(id)?.memory).map(([id, c]) => ({ id, credit: c })) : [];
    setReceipt({ grade: value, before: level, refreshed });
    void commit(
      `${GRADE_WORDS[value]} on ${name}`,
      create("attempt", track.spaceId, { track: track.id, subskill, drill, mode, grade: value, help, edgeCase, at: instantFromMs(Date.now()) }),
    );
  };

  const again = () => {
    setDrill(newDrill(subskill));
    setText("");
    setHelp("unaided");
    setEdgeCase(false);
    setReceipt(null);
  };

  const phaseLine =
    phase.phase === "asking"
      ? phase.attempts === 0
        ? "Fresh drill. Write your attempt first, then grade how much you truly recalled."
        : "One miss. Narrow it: take the smallest case you are sure of and build out from there."
      : phase.phase === "struggling"
        ? `${plural(phase.attempts, "miss", "misses")}. Keep narrowing, or take the reveal: it logs as after-reveal and caps this rep at level 1.`
        : phase.phase === "passed"
          ? "Passed. Mastery moved on the graph."
          : "Revealed. Come back tomorrow and do it unaided: that is the rep that counts.";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-start gap-6 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-5">
        <Card padding="none">
          <div className="flex flex-col gap-4 p-5">
            <Select
              label="Subskill to study"
              value={subskill}
              options={graph.subskills.map((s) => ({ value: s.id, label: `${s.name} · ${STATE_LOOK[model.stateOf(s.id)].label}` }))}
              onValueChange={(value) => {
                const found = graph.subskills.find((s) => s.id === value);
                if (found) onSelect(found.id);
              }}
              className="w-full"
            />
            <div className="flex items-center gap-4">
              <Ring value={level * 20} size="lg" label={`${name}: level ${String(level)} of 5`} />
              <div className="min-w-0 flex-1">
                <h2 className="text-body-lg font-medium tracking-tight text-pretty text-ink">{name}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-label text-ink-2 tabular-nums">
                  <Tag tone={STATE_LOOK[state].tone}>{STATE_LOOK[state].label}</Tag>
                  <span>Level {level} of 5</span>
                  <span className="text-ink-3">Recall {percent(recall)}</span>
                </p>
              </div>
            </div>
            {prereqs.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="me-1 text-caption font-medium text-ink-3">Builds on</span>
                {prereqs.map((id) => (
                  <ChipButton key={id} onClick={() => onSelect(id)}>
                    {model.nameOf(id)}
                  </ChipButton>
                ))}
              </div>
            ) : (
              <p className="text-caption text-ink-3">A root of the graph: it builds on nothing else here.</p>
            )}
          </div>
        </Card>

        <Card padding="none">
          <div className="flex flex-col gap-3 p-5">
            <p className="flex items-center gap-2 text-caption font-medium text-ink-3">
              <QuestionIcon size={14} aria-hidden="true" />
              Mastery prompt · {MODE_WORDS[mode]}
            </p>
            <h3 className="text-title-sm font-medium tracking-tight text-pretty text-ink">{prompt.title}</h3>
            <p className="text-body text-pretty text-ink-2">{prompt.body}</p>
            <p aria-live="polite" className="mt-1 flex items-start gap-2 rounded-sm bg-sunken px-3.5 py-2.5 text-label text-pretty text-ink-2 shadow-hairline">
              {phase.phase === "struggling" ? (
                <SealWarningIcon size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-attention" />
              ) : (
                <LightningIcon size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
              )}
              {phaseLine}
            </p>
          </div>
        </Card>

        <Card variant="inset" padding="none">
          <div className="flex flex-col gap-3 p-5">
            <div>
              <h3 className="text-body-sm font-medium text-ink">Liber, as a Socratic tutor</h3>
              <p className="mt-0.5 text-label text-pretty text-ink-3">It asks, narrows and pushes back. It never hands you the answer unless you take the reveal.</p>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                variant="secondary"
                size="md"
                icon={<ChatCircleDotsIcon />}
                onClick={() => {
                  ask(
                    `Run a Socratic probe on “${name}” from my ${track.fields.goal} track (${MODE_WORDS[mode]} mode). Ask me one probing question at a time that exposes whether I really understand it. Don’t give me the answer or hints unless I explicitly ask for the reveal.`,
                  );
                }}
              >
                Ask Liber for a Socratic probe
              </Button>
              <Button
                variant="secondary"
                size="md"
                icon={<ChatTeardropTextIcon />}
                disabled={words === 0}
                onClick={() => {
                  ask(
                    `Critique my ${MODE_WORDS[mode]} attempt at “${name}” ruthlessly and specifically. Point out what is wrong, vague or missing and which edge cases I ignored, but don’t rewrite it for me.\n\nMy attempt:\n${text.trim()}`,
                  );
                }}
              >
                Ask Liber to critique my attempt
              </Button>
              {moves.includes("reveal") ? (
                <Button
                  variant="ghost"
                  size="md"
                  icon={<EyeIcon />}
                  onClick={() => {
                    setHelp("after_reveal");
                    ask(`I’m stuck on “${name}” after two genuine attempts. Walk me through it now, then give me one smaller question to check I followed.`);
                  }}
                >
                  Take the reveal
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      </div>

      <Card padding="none">
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <h2 className="flex-1 text-body-sm font-medium text-ink">Active recall</h2>
            <Segmented
              label="Kind of rep"
              value={mode}
              options={STUDY_MODES}
              onValueChange={(value) => {
                setMode(STUDY_MODES.find((option) => option.value === value)?.value ?? mode);
              }}
            />
          </div>
          <div className="flex flex-col gap-5 p-5">
            <Textarea
              label="Your attempt"
              rows={9}
              value={text}
              disabled={closed}
              placeholder={`${prompt.title}. In your own words, from memory.`}
              hint={`${plural(words, "word")} · Reading counts for zero: write from memory first, then grade.`}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />

            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div className="flex items-center gap-2.5">
                <span className="text-caption font-medium text-ink-3">Help</span>
                <Segmented
                  label="How much help you had"
                  value={help}
                  options={helpOptions}
                  onValueChange={(value) => {
                    setHelp(helpOptions.find((option) => option.value === value)?.value ?? help);
                  }}
                />
              </div>
              <label className="flex items-center gap-2.5 text-label font-medium text-ink-2">
                <Switch label="Covered edge case" size="sm" checked={edgeCase} onCheckedChange={setEdgeCase} />
                Covered an edge case
              </label>
            </div>

            {closed ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="md" icon={<ArrowClockwiseIcon />} onClick={again}>
                  Drill it again
                </Button>
                {nextId ? (
                  <Button variant="secondary" size="md" icon={<ArrowRightIcon />} onClick={() => onSelect(nextId)}>
                    Next: {model.nameOf(nextId)}
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <GradeBar onGrade={grade} />
                <p className="text-caption text-ink-3">Press 1 to 4 when you are not typing. Each grade is an append-only attempt: mastery is folded from them, never stored.</p>
              </div>
            )}

            {receipt ? (
              <div aria-live="polite" className="arrive flex flex-col gap-2.5 rounded-lg bg-sunken p-4 shadow-hairline">
                <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
                  <CheckCircleIcon size={16} weight="fill" aria-hidden="true" className="text-positive" />
                  Logged {GRADE_WORDS[receipt.grade]} on {name}
                </p>
                <p className="text-label text-ink-2 tabular-nums">
                  Level {receipt.before} → {level} of 5 · recall {percent(recall)}
                </p>
                {receipt.refreshed.length > 0 ? (
                  <p className="flex flex-wrap items-center gap-1.5 text-label text-ink-2">
                    <LightningIcon size={13} aria-hidden="true" className="text-accent-text" />
                    FIRe refreshed
                    {receipt.refreshed.map((r) => (
                      <Tag key={r.id} tone="accent">
                        {model.nameOf(r.id)} <span className="tabular-nums">{weightWords(r.credit)}</span>
                      </Tag>
                    ))}
                  </p>
                ) : receipt.grade === "again" ? (
                  <p className="text-label text-ink-3">A miss is data. Narrow the question and go again.</p>
                ) : help !== "unaided" ? (
                  <p className="text-label text-ink-3">With help, ancestors get no free refresh. Unaided passes are the ones that compound.</p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}

/** The Socratic studio for one track: pick a subskill (the next best rep by default) and earn its mastery. */
export function StudioTab({ model, subskill, onSelect }: SessionProps) {
  return <Session key={`${model.track.id}:${subskill}`} model={model} subskill={subskill} onSelect={onSelect} />;
}
