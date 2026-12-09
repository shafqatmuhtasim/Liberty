import { useItems } from "@liberty/client";
import { Button, Card, Ring, Textarea, Tile, cn } from "@liberty/ds";
import type { DrillId, SubskillId } from "@liberty/domain";
import { create, instantFromMs } from "@liberty/domain";
import { CardsIcon, CheckCircleIcon, ClockCounterClockwiseIcon, EyeIcon, EyeSlashIcon, LightningIcon, NotePencilIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { CSSProperties } from "react";
import { useCommit } from "../shell/actions";
import { Tag } from "../shell/parts";
import { GradeBar } from "./grade-bar";
import type { Grade, QueueEntry, TrackModel } from "./model";
import { GRADE_WORDS, STATE_LOOK, ago, feynmanTitle, percent, plural, wordCount } from "./model";
import { Count } from "./parts";
import { Prose } from "./prose";

const WHY: Readonly<Record<QueueEntry["why"], { readonly label: string; readonly tone: "accent" | "attention" | "plain" }>> = {
  frontier: { label: "Frontier", tone: "accent" },
  fading: { label: "Review due", tone: "attention" },
  holding: { label: "Holding", tone: "plain" },
};

function QueueRow({ model, entry, current, onPick }: { model: TrackModel; entry: QueueEntry; current: boolean; onPick: () => void }) {
  const look = WHY[entry.why];
  const retention = entry.retention === null ? 0 : Math.round(entry.retention * 100);
  const fill = { width: `${String(retention)}%` } as CSSProperties;
  return (
    <li>
      <Tile selected={current} aria-current={current ? "true" : undefined} onClick={onPick}>
        <span className="flex flex-col gap-2">
          <span className="flex items-start gap-2.5">
            <span className="min-w-0 flex-1 text-body-sm font-medium text-pretty text-ink">{model.nameOf(entry.id)}</span>
            <Tag tone={look.tone}>{look.label}</Tag>
          </span>
          <span className="flex items-center gap-2.5">
            <span aria-hidden="true" className="block h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-track">
              <span style={fill} className={cn("block h-full rounded-full", entry.why === "fading" ? "bg-attention" : entry.why === "holding" ? "bg-positive" : "bg-accent")} />
            </span>
            <span className="w-24 shrink-0 text-end text-caption text-ink-3 tabular-nums">Retention {percent(entry.retention)}</span>
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-3 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <ClockCounterClockwiseIcon size={12} aria-hidden="true" />
              {ago(entry.daysSince)}
            </span>
            {entry.last ? <span>Last: {GRADE_WORDS[entry.last.fields.grade]}</span> : null}
            {entry.refreshes.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-accent-text">
                <LightningIcon size={12} aria-hidden="true" />
                {plural(entry.refreshes.length, "free refresh", "free refreshes")}
              </span>
            ) : null}
          </span>
        </span>
      </Tile>
    </li>
  );
}

interface FlashProps {
  readonly model: TrackModel;
  readonly entry: QueueEntry;
  onNext(): void;
  onFeynman(id: SubskillId): void;
}

/** One flash rep: recall it in a few lines, check yourself against your own Feynman note, and grade. */
function FlashRep({ model, entry, onNext, onFeynman }: FlashProps) {
  const commit = useCommit();
  const notes = useItems("note");
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [revealedBlank, setRevealedBlank] = useState(false);
  const [logged, setLogged] = useState<Grade | null>(null);
  const name = model.nameOf(entry.id);
  const level = model.levelOf(entry.id);
  const state = model.stateOf(entry.id);
  const note = notes.find((each) => each.fields.title === feynmanTitle(model.track.id, entry.id));
  // Peeking at your own note before writing anything is a reveal, and is logged as one.
  const help = revealedBlank ? "after_reveal" : "unaided";

  const grade = (value: Grade) => {
    if (logged) return;
    setLogged(value);
    void commit(
      `${GRADE_WORDS[value]} on ${name}`,
      create("attempt", model.track.spaceId, {
        track: model.track.id,
        subskill: entry.id,
        drill: `review-${entry.id}-${Date.now().toString(36)}` as DrillId,
        mode: "teach_back_text",
        grade: value,
        help,
        edgeCase: false,
        at: instantFromMs(Date.now()),
      }),
    );
  };

  return (
    <Card padding="none">
      <div className="flex flex-col">
        <div className="flex items-start gap-3.5 border-b border-line px-5 py-4">
          <Ring value={level * 20} size="lg" label={`${name}: level ${String(level)} of 5`} />
          <div className="min-w-0 flex-1">
            <h2 className="text-body-lg font-medium tracking-tight text-pretty text-ink">{name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-label text-ink-2 tabular-nums">
              <Tag tone={STATE_LOOK[state].tone}>{STATE_LOOK[state].label}</Tag>
              <span>Level {level} of 5</span>
              <span className="text-ink-3">Retention {percent(entry.retention)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-5 p-5">
          <div className="rounded-lg bg-sunken px-4.5 py-4 shadow-hairline">
            <p className="text-caption font-medium text-ink-3">From memory</p>
            <p className="mt-1 text-body-lg font-medium text-pretty text-ink">What is the core idea of {name}, and where does it break?</p>
          </div>
          <Textarea
            label="Your recall"
            rows={6}
            value={text}
            disabled={logged !== null}
            placeholder="A few honest lines. No peeking yet."
            hint={`${plural(wordCount(text), "word")} · Write first, then reveal your note to check yourself.`}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={revealed ? <EyeSlashIcon /> : <EyeIcon />}
                aria-expanded={revealed}
                onClick={() => {
                  if (!revealed && wordCount(text) === 0 && !logged) setRevealedBlank(true);
                  setRevealed(!revealed);
                }}
              >
                {revealed ? "Hide my Feynman note" : "Reveal my Feynman note"}
              </Button>
              {revealedBlank ? <span className="text-caption text-attention-text">Revealed before writing: this rep logs as after-reveal.</span> : null}
            </div>
            {revealed ? (
              note && note.body.trim() ? (
                <div className="arrive rounded-lg border-s-2 border-accent bg-raised px-5 py-4 shadow-hairline">
                  <Prose text={note.body} compact />
                </div>
              ) : (
                <div className="arrive flex flex-wrap items-center gap-3 rounded-lg bg-sunken px-4.5 py-3.5 shadow-hairline">
                  <p className="min-w-0 flex-1 text-label text-ink-2">No Feynman note for {name} yet. Writing one is the fastest way to find the gaps.</p>
                  <Button variant="ghost" size="xs" icon={<NotePencilIcon />} onClick={() => onFeynman(entry.id)}>
                    Write it
                  </Button>
                </div>
              )
            ) : null}
          </div>

          {logged ? (
            <div aria-live="polite" className="arrive flex flex-wrap items-center gap-3 rounded-lg bg-sunken px-4.5 py-3.5 shadow-hairline">
              <CheckCircleIcon size={17} weight="fill" aria-hidden="true" className="text-positive" />
              <p className="min-w-0 flex-1 text-body-sm text-ink">
                Logged <span className="font-medium">{GRADE_WORDS[logged]}</span>. Retention is recomputed from every rep.
              </p>
              <Button variant="primary" size="sm" onClick={onNext}>
                Next rep
              </Button>
            </div>
          ) : (
            <GradeBar onGrade={grade} />
          )}
        </div>
      </div>
    </Card>
  );
}

export interface ReviewTabProps {
  readonly model: TrackModel;
  readonly selected: SubskillId | null;
  onSelect(id: SubskillId): void;
  onFeynman(id: SubskillId): void;
}

/** Spaced repetition: everything worth a rep now, ranked the way nextDrill ranks it, and a flash card to do one. */
export function ReviewTab({ model, selected, onSelect, onFeynman }: ReviewTabProps) {
  const due = model.queue.filter((entry) => entry.why !== "holding");
  const holding = model.queue.filter((entry) => entry.why === "holding");
  const entry = model.queue.find((each) => each.id === selected) ?? due[0] ?? holding[0] ?? null;
  const advance = () => {
    const after = due.find((each) => each.id !== entry?.id);
    if (after) onSelect(after.id);
  };

  if (model.queue.length === 0) {
    return (
      <Card variant="inset" padding="lg">
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <CardsIcon size={22} aria-hidden="true" className="text-ink-3" />
          <p className="text-body font-medium text-ink">Nothing to review yet</p>
          <p className="max-w-96 text-label text-ink-3">Reps show up here once a subskill is on the frontier or held. Start on the frontier in the Socratic studio.</p>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start gap-6 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-label="Due now" className="flex flex-col gap-2.5">
          <h2 className="mx-0.5 flex items-center gap-2 text-body-sm font-medium text-ink">
            Due now
            <Count>{due.length}</Count>
            <span className="ms-auto text-caption font-regular text-ink-3">Ranked by frontier progress plus free ancestor refresh</span>
          </h2>
          {due.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {due.map((each) => (
                <QueueRow key={each.id} model={model} entry={each} current={each.id === entry?.id} onPick={() => onSelect(each.id)} />
              ))}
            </ul>
          ) : (
            <p className="rounded-lg px-4 py-5 text-label text-ink-3 shadow-edge">Nothing due. Every held subskill is above 90% recall.</p>
          )}
        </section>
        {holding.length > 0 ? (
          <section aria-label="Holding" className="flex flex-col gap-2.5">
            <h2 className="mx-0.5 flex items-center gap-2 text-body-sm font-medium text-ink">
              Holding
              <Count>{holding.length}</Count>
            </h2>
            <ul className="flex flex-col gap-2">
              {holding.map((each) => (
                <QueueRow key={each.id} model={model} entry={each} current={each.id === entry?.id} onPick={() => onSelect(each.id)} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      {entry ? <FlashRep key={entry.id} model={model} entry={entry} onNext={advance} onFeynman={onFeynman} /> : null}
    </div>
  );
}
