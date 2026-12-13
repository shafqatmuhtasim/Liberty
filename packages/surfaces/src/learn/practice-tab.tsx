import { Button, ChipButton, EyeIcon, LockdownIcon, RefreshIcon, Ring, ScoreMeter, Segmented, Switch, Textarea, Tile, ToneTag, ZapIcon, cn } from "@liberty/ds";
import type { DrillId, SubskillId } from "@liberty/domain";
import { FIRE_MIN_CREDIT, allowedMoves, create, drillState, encompassCredit, instantFromMs } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { StatusMark } from "../shell/parts";
import { FeynmanDrawer, useFeynmanNote } from "./feynman";
import { GradeBar } from "./grade-bar";
import type { Grade, Help, Mode, TrackModel } from "./model";
import { GRADE_WORDS, HELP_WORDS, STATE_LOOK, percent, plural, prereqsOf, weightWords, wordCount } from "./model";
import { Prose } from "./prose";

type Scope = "due" | "all";

const SCOPES = [
  { value: "due", label: "Up next" },
  { value: "all", label: "All" },
] as const;

function QueueRow({ model, id, current, onPick }: { model: TrackModel; id: SubskillId; current: boolean; onPick: () => void }) {
  const state = model.stateOf(id);
  const level = model.levelOf(id);
  const recall = model.mastery.get(id)?.retrievability ?? null;
  const refreshes = model.queue.find((entry) => entry.id === id)?.refreshes.length ?? 0;
  return (
    <li className={cn("overflow-hidden rounded-control", current && "bg-sunken")}>
      <Tile variant="row" aria-current={current ? "true" : undefined} aria-label={`${model.nameOf(id)}: ${STATE_LOOK[state].label}, level ${String(level)} of 5`} onClick={onPick}>
        <span className="flex items-start gap-3">
          <span className="mt-0.5 inline-grid shrink-0">{state === "locked" ? (
              <span className="inline-grid text-ink-4">
                <LockdownIcon size={16} />
              </span>
            ) : (
              <Ring value={level * 20} size="sm" />
            )}</span>
          <span className="min-w-0 flex-1">
            <span className={cn("block text-nav text-pretty", state === "locked" ? "text-ink-3" : "text-ink")}>{model.nameOf(id)}</span>
            <span className="mt-1 flex items-center gap-1.5 text-caption text-ink-3 tabular-nums">
              <ToneTag tone={STATE_LOOK[state].tone} size="xs">
                {STATE_LOOK[state].label}
              </ToneTag>
              <span>L{level}</span>
              {recall === null ? null : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{percent(recall)}</span>
                </>
              )}
            </span>
          </span>
          {refreshes > 0 ? (
            <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-caption text-tone-violet-fg tabular-nums" title={plural(refreshes, "free refresh", "free refreshes")}>
              <ZapIcon size={13} filled />
              {refreshes}
              <span className="sr-only">{refreshes === 1 ? " free refresh" : " free refreshes"}</span>
            </span>
          ) : null}
        </span>
      </Tile>
    </li>
  );
}

/** The next best rep on top, from the domain's own nextDrill, and why it is next. */
function NextRep({ model, current, onPick }: { model: TrackModel; current: boolean; onPick: () => void }) {
  const plan = model.next;
  if (!plan) return null;
  const id = plan.target;
  const level = model.levelOf(id);
  const recall = model.mastery.get(id)?.retrievability ?? null;
  const prereqs = prereqsOf(model.graph, id);
  const credit = [...encompassCredit(model.graph, id)].filter(([, c]) => c >= FIRE_MIN_CREDIT).length;
  const why =
    plan.why === "frontier"
      ? prereqs.length > 0
        ? `Ready after ${prereqs.map((each) => model.nameOf(each)).join(" and ")}.`
        : "Root subskill. Start here."
      : `Recall at ${percent(recall)}.`;
  return (
    <Tile variant="starter" selected={current} aria-current={current ? "true" : undefined} onClick={onPick}>
      <span className="flex flex-col gap-2.5 p-0.5">
        <span className="flex">
          <ToneTag tone="violet" size="xs">
            Next best rep
          </ToneTag>
        </span>
        <span className="flex items-start gap-3">
          <Ring value={level * 20} size="md" />
          <span className="min-w-0 flex-1">
            <span className="block text-subhead text-pretty text-ink">{model.nameOf(id)}</span>
            <span className="mt-0.5 block text-label text-pretty text-ink-3">{why}</span>
          </span>
        </span>
        {credit > 0 ? (
          <span className="flex items-center gap-1.5 border-t border-line pt-2.5 text-caption text-ink-2 tabular-nums">
            <span className="inline-grid text-tone-violet-fg">
              <ZapIcon size={13} filled />
            </span>
            An unaided pass refreshes {plural(credit, "prerequisite")}
          </span>
        ) : null}
      </span>
    </Tile>
  );
}

function Queue({ model, selected, onSelect }: { model: TrackModel; selected: SubskillId | null; onSelect: (id: SubskillId) => void }) {
  const [scope, setScope] = useState<Scope>("due");
  const nextId = model.next?.target ?? null;
  const due = model.queue.filter((entry) => entry.why !== "holding" && entry.id !== nextId).map((entry) => entry.id);
  const ids = scope === "all" ? model.graph.subskills.map((s) => s.id) : due;
  return (
    <aside aria-label="Practice queue" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-10 items-center gap-2 ps-0.5">
        <Segmented
          label="Show"
          value={scope}
          options={SCOPES}
          onValueChange={(value) => {
            setScope(value === "all" ? "all" : "due");
          }}
        />
        <span className="flex-1" />
        {scope === "all" ? (
          <span className="text-label text-ink-3 tabular-nums">{plural(ids.length, "subskill")}</span>
        ) : (
          <ToneTag tone={model.due > 0 ? "violet" : "neutral"}>{model.due} due</ToneTag>
        )}
      </div>
      {scope === "due" ? <NextRep model={model} current={selected === nextId} onPick={() => nextId && onSelect(nextId)} /> : null}
      {ids.length > 0 ? (
        <ul aria-label={scope === "all" ? "All subskills" : "Due next"} className={cn("flex flex-col gap-0.5", scope === "due" && nextId && "border-t border-line pt-2")}>
          {ids.map((id) => (
            <QueueRow key={id} model={model} id={id} current={id === selected} onPick={() => onSelect(id)} />
          ))}
        </ul>
      ) : scope === "due" && !nextId ? (
        <p className="px-1 py-2 text-label text-ink-3">All caught up. Every subskill is above 90% recall.</p>
      ) : null}
    </aside>
  );
}

type StudyMode = Extract<Mode, "teach_back_text" | "applied" | "diagnostic" | "real_world_rep">;
type Style = "deep" | "flash";

const STYLES = [
  { value: "deep", label: "Studio" },
  { value: "flash", label: "Flash" },
] as const;

const STUDY_MODES: readonly { readonly value: StudyMode; readonly label: string }[] = [
  { value: "teach_back_text", label: "Teach-back" },
  { value: "applied", label: "Applied" },
  { value: "diagnostic", label: "Edge cases" },
  { value: "real_world_rep", label: "Real world" },
];

function promptFor(mode: StudyMode, name: string, foundations: string): { readonly title: string; readonly body: string } {
  switch (mode) {
    case "teach_back_text":
      return { title: "Explain it from first principles", body: `Explain ${name} to someone who knows ${foundations}. Cover the core rule, why it holds, and what breaks without it.` };
    case "applied":
      return { title: "Walk through a failure", body: `Describe a case where ${name} decides whether things work or break, then fix it step by step.` };
    case "diagnostic":
      return { title: "Find the edge cases", body: `List the boundary cases for ${name} (empty, concurrent, partial, max) and what fails in each.` };
    case "real_world_rep":
      return { title: "Connect it to real work", body: `Where did ${name} come up in something you shipped? What did you do, and what would you change now?` };
  }
}

const newDrill = (subskill: SubskillId, prefix = ""): DrillId => `${prefix}${subskill}-${Date.now().toString(36)}` as DrillId;

interface Receipt {
  readonly grade: Grade;
  readonly before: number;
  readonly refreshed: readonly { readonly id: SubskillId; readonly credit: number }[];
}

interface RepProps {
  readonly model: TrackModel;
  readonly subskill: SubskillId;
  onSelect(id: SubskillId): void;
}

/** The deep rep: a prompt in one of four modes, your answer from memory, the help you had, and a grade. */
function DeepRep({ model, subskill, onSelect }: RepProps) {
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
  const next = model.next && model.next.target !== subskill ? model.next.target : (model.queue.find((entry) => entry.id !== subskill && entry.why !== "holding")?.id ?? null);

  const grade = (value: Grade) => {
    if (closed) return;
    const refreshed = value !== "again" && help === "unaided" ? credit.filter(([id]) => model.mastery.get(id)?.memory).map(([id, c]) => ({ id, credit: c })) : [];
    setReceipt({ grade: value, before: level, refreshed });
    void commit(`${GRADE_WORDS[value]} on ${name}`, create("attempt", track.spaceId, { track: track.id, subskill, drill, mode, grade: value, help, edgeCase, at: instantFromMs(Date.now()) }));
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
        ? "Answer from memory, then grade your recall."
        : "Start from the smallest case you’re sure of."
      : phase.phase === "struggling"
        ? `${plural(phase.attempts, "miss", "misses")}. Narrow it down, or reveal (caps this rep at level 1).`
        : phase.phase === "passed"
          ? "Passed. Mastery updated."
          : "Revealed. Try it unaided tomorrow.";

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-5 py-6">
        <div className="max-w-full overflow-x-auto scrollbar-quiet">
          <Segmented
            label="Rep mode"
            value={mode}
            options={STUDY_MODES}
            onValueChange={(value) => {
              setMode(STUDY_MODES.find((option) => option.value === value)?.value ?? mode);
            }}
            className="max-w-none"
          />
        </div>
        <div>
          <h3 className="text-title-sm text-pretty text-ink">{prompt.title}</h3>
          <p className="mt-2 max-w-prose text-body text-pretty text-ink-2">{prompt.body}</p>
          {prereqs.length > 0 ? (
            <p className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="me-1 text-caption text-ink-3">Builds on</span>
              {prereqs.map((id) => (
                <ChipButton key={id} onClick={() => onSelect(id)}>
                  {model.nameOf(id)}
                </ChipButton>
              ))}
            </p>
          ) : null}
        </div>
        <Textarea
          label="Your answer"
          hideLabel
          rows={8}
          autoGrow
          value={text}
          disabled={closed}
          placeholder="Write from memory"
          hint={
            <span aria-live="polite">
              {plural(words, "word")} · {phaseLine}
            </span>
          }
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Segmented
            label="Help"
            value={help}
            options={helpOptions}
            onValueChange={(value) => {
              setHelp(helpOptions.find((option) => option.value === value)?.value ?? help);
            }}
          />
          <label className="flex items-center gap-2.5 text-label text-ink-2">
            <Switch label="Edge case" size="sm" checked={edgeCase} onCheckedChange={setEdgeCase} />
            Edge case
          </label>
        </div>

        {closed ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="md" icon={<RefreshIcon />} onClick={again}>
              Practice again
            </Button>
            {next ? (
              <Button variant="secondary" size="md" onClick={() => onSelect(next)}>
                Next: {model.nameOf(next)}
              </Button>
            ) : null}
          </div>
        ) : (
          <GradeBar onGrade={grade} />
        )}

        {receipt ? (
          <div aria-live="polite" className="arrive flex flex-col gap-2 border-t border-line pt-3.5">
            <p className="flex items-center gap-2 text-body-sm text-ink">
              <StatusMark state="done" />
              {GRADE_WORDS[receipt.grade]} logged
              <span className="text-caption text-ink-3 tabular-nums">
                · Level {receipt.before} to {level} · recall {percent(recall)}
              </span>
            </p>
            {receipt.refreshed.length > 0 ? (
              <p className="flex flex-wrap items-center gap-1.5 text-label text-ink-2">
                <span className="inline-grid text-tone-violet-fg">
                  <ZapIcon size={14} filled />
                </span>
                Refreshed
                {receipt.refreshed.map((r) => (
                  <ToneTag key={r.id} tone="violet">
                    {model.nameOf(r.id)} {weightWords(r.credit)}
                  </ToneTag>
                ))}
              </p>
            ) : receipt.grade === "again" ? (
              <p className="text-label text-ink-3">Narrow the scope and try again.</p>
            ) : help !== "unaided" ? (
              <p className="text-label text-ink-3">Only unaided passes refresh prerequisites.</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line py-3.5">
        <span className="me-1.5 text-caption text-ink-3">Liber</span>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            ask(
              `Run a Socratic probe on “${name}” from my ${track.fields.goal} track. Ask me one probing question at a time that exposes whether I really understand it. Don’t give me the answer or hints unless I ask for the reveal.`,
            );
          }}
        >
          Probe me
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={words === 0}
          onClick={() => {
            ask(`Critique my attempt at “${name}” specifically. Point out what is wrong, vague or missing and which edge cases I ignored, but don’t rewrite it for me.\n\nMy attempt:\n${text.trim()}`);
          }}
        >
          Critique answer
        </Button>
        {moves.includes("reveal") ? (
          <Button
            variant="ghost"
            size="xs"
            icon={<EyeIcon />}
            onClick={() => {
              setHelp("after_reveal");
              ask(`I’m stuck on “${name}” after two genuine attempts. Walk me through it now, then give me one smaller question to check I followed.`);
            }}
          >
            Reveal
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** A flash rep: recall it in a few lines, check yourself against your own note, and grade. Peeking first is logged as a reveal. */
function FlashRep({ model, subskill, onSelect }: RepProps) {
  const commit = useCommit();
  const note = useFeynmanNote(model, subskill);
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [peeked, setPeeked] = useState(false);
  const [logged, setLogged] = useState<Grade | null>(null);
  const name = model.nameOf(subskill);
  const help: Help = peeked ? "after_reveal" : "unaided";
  const next = model.queue.find((entry) => entry.why !== "holding" && entry.id !== subskill)?.id ?? null;

  const grade = (value: Grade) => {
    if (logged) return;
    setLogged(value);
    void commit(
      `${GRADE_WORDS[value]} on ${name}`,
      create("attempt", model.track.spaceId, {
        track: model.track.id,
        subskill,
        drill: newDrill(subskill, "review-"),
        mode: "teach_back_text",
        grade: value,
        help,
        edgeCase: false,
        at: instantFromMs(Date.now()),
      }),
    );
  };

  return (
    <div className="flex flex-col gap-5 py-6">
      <div>
        <h3 className="text-title-sm text-pretty text-ink">Explain the core idea, and where it breaks</h3>
        <p className="mt-2 text-body text-ink-3">A few lines from memory, then check against your note.</p>
      </div>
      <Textarea
        label="Your recall"
        hideLabel
        rows={5}
        autoGrow
        value={text}
        disabled={logged !== null}
        placeholder="Write from memory"
        hint={plural(wordCount(text), "word")}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            icon={<EyeIcon />}
            aria-expanded={revealed}
            onClick={() => {
              if (!revealed && wordCount(text) === 0 && !logged) setPeeked(true);
              setRevealed(!revealed);
            }}
          >
            {revealed ? "Hide note" : "Show note"}
          </Button>
          {peeked ? <span className="text-caption text-attention-text">Opened before writing: logged as after reveal.</span> : null}
        </div>
        {revealed ? (
          <div className="arrive border-t border-line pt-4">
            {note?.body.trim() ? <Prose text={note.body} compact /> : <p className="text-label text-ink-3">No note on {name} yet. Write one in Studio.</p>}
          </div>
        ) : null}
      </div>
      {logged ? (
        <div aria-live="polite" className="arrive flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <StatusMark state="done" />
          <p className="min-w-0 flex-1 text-body-sm text-ink">{GRADE_WORDS[logged]} logged.</p>
          {next ? (
            <Button variant="secondary" size="sm" onClick={() => onSelect(next)}>
              Next rep
            </Button>
          ) : null}
        </div>
      ) : (
        <GradeBar onGrade={grade} />
      )}
    </div>
  );
}

function Studio({ model, subskill, onSelect, style, onStyle }: RepProps & { readonly style: Style; onStyle: (style: Style) => void }) {
  const name = model.nameOf(subskill);
  const level = model.levelOf(subskill);
  const recall = model.mastery.get(subskill)?.retrievability ?? null;
  const state = model.stateOf(subskill);
  return (
    <section aria-label={`Practice ${name}`} className="flex min-w-0 flex-col border-s border-line ps-8 @max-split/horizon:border-s-0 @max-split/horizon:border-t @max-split/horizon:ps-0 @max-split/horizon:pt-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line pb-5">
        <Ring value={level * 20} size="lg" label={`${name}: level ${String(level)} of 5`} />
        <div className="min-w-0 flex-1">
          <h2 className="text-title-sm text-pretty text-ink">{name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-label text-ink-3 tabular-nums">
            <ToneTag tone={STATE_LOOK[state].tone} size="xs">
              {STATE_LOOK[state].label}
            </ToneTag>
            <span>Level {level} of 5</span>
            <ScoreMeter value={recall === null ? null : Math.round(recall * 100)} segments={5} label="Recall" />
          </p>
        </div>
        <Segmented
          label="Practice style"
          value={style}
          options={STYLES}
          onValueChange={(value) => {
            onStyle(value === "flash" ? "flash" : "deep");
          }}
        />
      </div>
      {style === "deep" ? <DeepRep key={subskill} model={model} subskill={subskill} onSelect={onSelect} /> : <FlashRep key={subskill} model={model} subskill={subskill} onSelect={onSelect} />}
      {style === "deep" ? (
        <div className="border-t border-line py-3">
          <FeynmanDrawer model={model} subskill={subskill} />
        </div>
      ) : null}
    </section>
  );
}

export interface PracticeTabProps {
  readonly model: TrackModel;
  readonly subskill: SubskillId | null;
  onSelect(id: SubskillId): void;
}

/** Practice: the queue on the left, ranked the way nextDrill ranks it, and the studio on the right for the one you pick. */
export function PracticeTab({ model, subskill, onSelect }: PracticeTabProps) {
  const [style, setStyle] = useState<Style>("deep");
  return (
    <div className="grid grid-cols-[19.5rem_minmax(0,1fr)] items-start gap-8 @max-split/horizon:grid-cols-1">
      <Queue model={model} selected={subskill} onSelect={onSelect} />
      {subskill ? (
        <Studio model={model} subskill={subskill} onSelect={onSelect} style={style} onStyle={setStyle} />
      ) : (
        <p className="py-8 text-center text-label text-ink-3">Add subskills to this track to start practicing.</p>
      )}
    </div>
  );
}
