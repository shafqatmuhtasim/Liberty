import { Button, Check, IconButton, Kbd, Ring, Segmented } from "@liberty/ds";
import type { DrillId, Item, Mastery, SubskillId } from "@liberty/domain";
import { allowedMoves, create, drillState, instantFromMs } from "@liberty/domain";
import { ArrowRightIcon, ChatCircleDotsIcon, LightningIcon, XIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Tag } from "../shell/parts";
import { weightWords } from "./graph-layout";
import { nodeState, refreshCredit } from "./skill-graph-view";

type Track = Item<"skill_track">;
type Attempt = Item<"attempt">;
type Fields = Attempt["fields"];

const GRADES: readonly { readonly value: Fields["grade"]; readonly label: string; readonly key: string }[] = [
  { value: "again", label: "Again", key: "1" },
  { value: "hard", label: "Hard", key: "2" },
  { value: "good", label: "Good", key: "3" },
  { value: "easy", label: "Easy", key: "4" },
];

const MODES: readonly { readonly value: Fields["mode"]; readonly label: string }[] = [
  { value: "teach_back_text", label: "Teach back" },
  { value: "applied", label: "Applied" },
  { value: "real_world_rep", label: "Real rep" },
  { value: "integrative_final", label: "Final" },
  { value: "diagnostic", label: "Diagnostic" },
];

const HELP: readonly { readonly value: Fields["help"]; readonly label: string }[] = [
  { value: "unaided", label: "Unaided" },
  { value: "hinted", label: "Hinted" },
  { value: "after_reveal", label: "After reveal" },
];

const newDrill = (subskill: SubskillId): DrillId => `${subskill}-${String(Date.now())}` as DrillId;

export interface DrillStudioProps {
  readonly track: Track;
  readonly subskill: SubskillId;
  readonly mastery: Mastery;
  readonly frontier: ReadonlySet<SubskillId>;
  /** Every attempt on this track. */
  readonly attempts: readonly Attempt[];
  onClose(): void;
}

/**
 * One Socratic drill on one subskill. You explain it, then grade your own recall; each grade is an append-only
 * attempt, so the graph's mastery moves the moment it lands. Two misses unlock the reveal, which caps the rep.
 */
export function DrillStudio({ track, subskill, mastery, frontier, attempts, onClose }: DrillStudioProps) {
  const commit = useCommit();
  const { openLiber } = useShell();
  const [drill, setDrill] = useState(() => newDrill(subskill));
  const [mode, setMode] = useState<Fields["mode"]>("teach_back_text");
  const [help, setHelp] = useState<Fields["help"]>("unaided");
  const [edgeCase, setEdgeCase] = useState(false);
  const [text, setText] = useState("");
  const promptId = useId();

  const graph = track.fields.graph;
  const name = graph.subskills.find((s) => s.id === subskill)?.name ?? "this subskill";
  const nameOf = (id: SubskillId) => graph.subskills.find((s) => s.id === id)?.name ?? id;
  const m = mastery.get(subskill);
  const level = m?.level ?? 0;
  const state = drillState(attempts.filter((a) => a.fields.drill === drill));
  const moves = allowedMoves(state);
  const refresh = [...refreshCredit(graph, subskill)].toSorted((a, b) => b[1] - a[1]);
  const helpOptions = HELP.filter((option) => option.value !== "after_reveal" || moves.includes("reveal"));
  const closed = moves.includes("close");
  const where = nodeState(subskill, mastery, frontier);

  const grade = (value: Fields["grade"]) => {
    if (closed) return;
    const label = GRADES.find((g) => g.value === value)?.label ?? value;
    void commit(
      `${label} on ${name}`,
      create("attempt", track.spaceId, { track: track.id, subskill, drill, mode, grade: value, help, edgeCase, at: instantFromMs(Date.now()) }),
    );
  };

  const again = () => {
    setDrill(newDrill(subskill));
    setText("");
    setHelp("unaided");
    setEdgeCase(false);
  };

  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("textarea, input")) return;
    const found = GRADES.find((g) => g.key === event.key);
    if (found) {
      event.preventDefault();
      grade(found.value);
    }
  };

  const prompt =
    state.phase === "asking"
      ? state.attempts === 0
        ? `Explain ${name} from nothing, as if teaching it. Then grade how much you truly recalled.`
        : "Not quite. Narrow it: take the smallest case you are sure of and build out from there."
      : state.phase === "struggling"
        ? `${String(state.attempts)} misses. Keep narrowing, or take the reveal: it logs as after-reveal and caps this rep at level 1.`
        : state.phase === "passed"
          ? refresh.length > 0
            ? `Passed. ${refresh.map(([id]) => nodeState(id, mastery, frontier) === "fading" ? `${nameOf(id)} (fading)` : nameOf(id)).join(", ")} got implicit credit too.`
            : "Passed. Mastery moved on the graph."
          : "Revealed. Come back tomorrow and do it unaided: that is the rep that counts.";

  return (
    <section aria-label={`Drill: ${name}`} onKeyDown={keys} className="arrive overflow-hidden rounded-2xl bg-raised shadow-raised">
      <header className="flex items-start gap-3 border-b border-line px-5 pt-4.5 pb-4">
        <Ring value={level * 20} size="lg" label={`${name} level ${String(level)} of 5`} />
        <div className="min-w-0 flex-1">
          <h2 className="text-body-lg font-medium text-ink">{name}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-label text-ink-2 tabular-nums">
            <span>Level {level} of 5</span>
            {m?.retrievability === null || m?.retrievability === undefined ? null : <span>· Recall {Math.round(m.retrievability * 100)}%</span>}
            {where === "frontier" ? <Tag tone="accent">Frontier</Tag> : where === "fading" ? <Tag tone="attention">Fading</Tag> : null}
          </p>
        </div>
        <IconButton label="Close the drill" icon={<XIcon />} onClick={onClose} />
      </header>

      {refresh.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-sunken px-5 py-2.5 text-caption text-ink-2">
          <LightningIcon size={13} aria-hidden="true" className="text-accent-text" />
          <span className="me-1">An unaided pass refreshes</span>
          {refresh.map(([id, credit]) => (
            <Tag key={id} tone={nodeState(id, mastery, frontier) === "fading" ? "attention" : "plain"}>
              {nameOf(id)} <span className="tabular-nums">{weightWords(credit)}</span>
            </Tag>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 px-5 pt-4.5 pb-5">
        <p id={promptId} aria-live="polite" className="text-body text-ink">
          {prompt}
        </p>

        {closed ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" icon={<ArrowRightIcon />} onClick={again}>
              Drill it again
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <>
            <textarea
              aria-labelledby={promptId}
              placeholder="Say it in your own words. This stays on screen; only your grade is logged."
              value={text}
              rows={4}
              onChange={(event) => {
                setText(event.target.value);
              }}
              className="min-h-28 w-full resize-y rounded-sm bg-raised px-3.5 py-3 text-body text-ink shadow-field caret-accent outline-none placeholder:text-ink-3 hover-fine:shadow-field-hover focus:shadow-field-focus"
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <Segmented
                label="Kind of rep"
                value={mode}
                options={MODES}
                onValueChange={(value) => {
                  setMode(MODES.find((option) => option.value === value)?.value ?? mode);
                }}
              />
              <Segmented
                label="How much help"
                value={help}
                options={helpOptions}
                onValueChange={(value) => {
                  setHelp(helpOptions.find((option) => option.value === value)?.value ?? help);
                }}
              />
              <label className="flex items-center gap-2 text-label text-ink-2">
                <Check label="Edge case" checked={edgeCase} onCheckedChange={(next) => { setEdgeCase(next === true); }} />
                Edge case
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2 @max-room-narrow/horizon:grid-cols-2">
              {GRADES.map((g) => (
                <Button
                  key={g.value}
                  variant={g.value === "good" ? "primary" : "secondary"}
                  size="lg"
                  onClick={() => {
                    grade(g.value);
                  }}
                >
                  {g.label}
                  <Kbd variant={g.value === "good" ? "inverse" : "default"}>{g.key}</Kbd>
                </Button>
              ))}
            </div>
            {moves.includes("reveal") ? (
              <Button
                variant="ghost"
                size="sm"
                icon={<ChatCircleDotsIcon />}
                className="self-start"
                onClick={() => {
                  setHelp("after_reveal");
                  openLiber();
                }}
              >
                Ask Liber to walk you through it
              </Button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
