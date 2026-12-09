import { Button, Card, Field, IconButton, Tabs, Textarea } from "@liberty/ds";
import { archive, create, edit } from "@liberty/domain";
import { ArchiveIcon, ArrowCounterClockwiseIcon, ArrowsClockwiseIcon, NotePencilIcon, PlusIcon, SealCheckIcon, SignpostIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Empty, Tag } from "../shell/parts";
import type { TagTone } from "../shell/parts";
import type { Decision, Space } from "./model";
import { newestFirst, plural } from "./model";
import { Prose } from "./prose";

type DecisionState = Decision["fields"]["state"];
type Filter = "all" | DecisionState;

export const DECISION_STATE: Readonly<Record<DecisionState, { readonly label: string; readonly tone: TagTone; readonly rank: number }>> = {
  open: { label: "Open", tone: "accent", rank: 0 },
  decided: { label: "Decided", tone: "plain", rank: 1 },
  reversed: { label: "Reversed", tone: "attention", rank: 2 },
};

const FILTERS: readonly { readonly id: Filter; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "decided", label: "Decided" },
  { id: "reversed", label: "Reversed" },
];

const isFilter = (id: string): id is Filter => FILTERS.some((each) => each.id === id);

/** Alternatives typed one per line or separated by commas. */
const splitAlternatives = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map((each) => each.trim())
    .filter(Boolean);

/** Log a call as an ADR: the question, the direction chosen (or none yet), what was turned down, and why. */
function Composer({ space, onDone }: { space: Space; onDone: () => void }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [choice, setChoice] = useState("");
  const [rejected, setRejected] = useState("");
  const [rationale, setRationale] = useState("");
  const question = title.trim();
  return (
    <Card padding="none">
      <form
        aria-label="Log a decision"
        className="arrive flex flex-col gap-4 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!question) return;
          const chose = choice.trim();
          void commit(
            chose ? `Logged: ${question}` : `Opened: ${question}`,
            create("decision", space.id, { title: question, state: chose ? "decided" : "open", choice: chose || null, rejected: splitAlternatives(rejected) }, rationale.trim()),
          );
          onDone();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-body font-medium text-ink">Log a decision</h2>
            <p className="mt-0.5 text-label text-ink-3">Leave the direction empty to keep the call open while you weigh it.</p>
          </div>
          <IconButton label="Close" icon={<XIcon />} onClick={onDone} />
        </div>
        <Field
          label="The call"
          placeholder="The call: Which database backs the realtime layer?"
          autoComplete="off"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="w-full"
        />
        <Field
          label="Chosen direction"
          placeholder="Chosen direction (optional)"
          autoComplete="off"
          value={choice}
          onChange={(event) => {
            setChoice(event.target.value);
          }}
          className="w-full"
        />
        <div className="grid grid-cols-2 gap-4 @max-split/horizon:grid-cols-1">
          <Textarea
            label="Rejected alternatives"
            rows={4}
            placeholder={"Postgres LISTEN/NOTIFY\nA hosted pub/sub"}
            hint="One per line, or separated by commas."
            value={rejected}
            onChange={(event) => {
              setRejected(event.target.value);
            }}
          />
          <Textarea
            label="Rationale"
            rows={4}
            placeholder="Why this, and what would make you change your mind."
            hint="Markdown. Future you reads this first."
            value={rationale}
            onChange={(event) => {
              setRationale(event.target.value);
            }}
          />
        </div>
        <div className="flex items-center gap-2 border-t border-line pt-4">
          <Button type="submit" variant="primary" size="sm" icon={<SignpostIcon />} disabled={!question}>
            {choice.trim() ? "Log decision" : "Open the call"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** One ADR, whole: status, the call, the direction chosen, what lost and why, and the moves from here. */
function DecisionRecord({ decision, number }: { decision: Decision; number: number }) {
  const commit = useCommit();
  const { title, state, choice, rejected } = decision.fields;
  const look = DECISION_STATE[state];
  const [choosing, setChoosing] = useState("");
  const [rationale, setRationale] = useState<string | null>(null);
  const decide = () => {
    const chose = choosing.trim() || choice;
    void commit(`Decided: ${title}`, edit(decision, chose ? { state: "decided", choice: chose } : { state: "decided" }));
    setChoosing("");
  };
  return (
    <article aria-label={title} className="arrive min-w-0">
      <Card padding="none" className="h-full">
        <div className="flex h-full flex-col">
          <div className="flex flex-col gap-4 px-5 pt-4.5 pb-5">
            <div className="flex items-center gap-2.5">
              <Tag tone={look.tone} icon={state === "decided" ? <SealCheckIcon size={12} weight="fill" /> : undefined}>
                {look.label}
              </Tag>
              <span className="text-caption font-medium text-ink-3 tabular-nums">ADR-{String(number).padStart(2, "0")}</span>
              <span className="flex-1" />
              <IconButton
                label={`Archive ${title}`}
                icon={<ArchiveIcon />}
                onClick={() => {
                  void commit(`Archived ${title}`, archive(decision));
                }}
              />
            </div>
            <h3 className="-mt-1 text-body-lg font-medium tracking-tight text-pretty text-ink">{title}</h3>

            {choice ? (
              <div className="rounded-sm border-s-2 border-accent bg-sunken py-2.5 ps-3.5 pe-3">
                <p className="text-caption font-medium text-ink-3">Chosen direction</p>
                <p className="mt-0.5 text-body-sm font-medium text-pretty text-ink">{choice}</p>
              </div>
            ) : state === "open" ? (
              <form
                className="flex items-center gap-2 rounded-sm bg-sunken p-2 shadow-hairline"
                onSubmit={(event) => {
                  event.preventDefault();
                  decide();
                }}
              >
                <Field
                  label={`Chosen direction for ${title}`}
                  placeholder="No direction yet. Record the choice"
                  autoComplete="off"
                  value={choosing}
                  onChange={(event) => {
                    setChoosing(event.target.value);
                  }}
                  className="min-w-0 flex-1"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={!choosing.trim()}>
                  Decide
                </Button>
              </form>
            ) : null}

            {rejected.length > 0 ? (
              <div>
                <p className="text-caption font-medium text-ink-3">Rejected alternatives</p>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {rejected.map((option) => (
                    <li key={option} className="flex items-start gap-2 text-body-sm text-ink-2">
                      <XIcon size={13} aria-hidden="true" className="mt-1 shrink-0 text-ink-4" />
                      <span className="min-w-0 text-pretty">{option}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-caption font-medium text-ink-3">Rationale</p>
                {rationale === null ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<NotePencilIcon />}
                    onClick={() => {
                      setRationale(decision.body);
                    }}
                  >
                    Edit
                  </Button>
                ) : null}
              </div>
              {rationale === null ? (
                <div className="mt-1">
                  <Prose text={decision.body} empty={<p className="text-body-sm text-ink-3">No rationale recorded yet.</p>} compact />
                </div>
              ) : (
                <div className="mt-1.5 flex flex-col gap-2">
                  <Textarea
                    label={`Rationale for ${title}`}
                    hideLabel
                    autoGrow
                    rows={4}
                    value={rationale}
                    onChange={(event) => {
                      setRationale(event.target.value);
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="xs"
                      disabled={rationale.trim() === decision.body.trim()}
                      onClick={() => {
                        void commit(`Rationale saved: ${title}`, edit(decision, {}, rationale.trim()));
                        setRationale(null);
                      }}
                    >
                      Save rationale
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setRationale(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line px-3.5 py-2.5">
            {state === "open" ? (
              <Button variant="secondary" size="xs" icon={<SealCheckIcon />} disabled={!choice && !choosing.trim()} onClick={decide}>
                Mark decided
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="xs"
                icon={<ArrowCounterClockwiseIcon />}
                onClick={() => {
                  void commit(`Reopened: ${title}`, edit(decision, { state: "open" }));
                }}
              >
                Reopen
              </Button>
            )}
            {state === "decided" ? (
              <Button
                variant="ghost"
                size="xs"
                icon={<ArrowsClockwiseIcon />}
                onClick={() => {
                  void commit(`Reversed: ${title}`, edit(decision, { state: "reversed" }));
                }}
              >
                Reverse
              </Button>
            ) : null}
            <span className="flex-1" />
            <span className="text-caption text-ink-3 tabular-nums">{rejected.length > 0 ? `${plural(rejected.length, "alternative")} weighed` : "No alternatives logged"}</span>
          </div>
        </div>
      </Card>
    </article>
  );
}

export interface DecisionsTabProps {
  readonly space: Space;
  readonly decisions: readonly Decision[];
  readonly composing: boolean;
  onComposingChange(open: boolean): void;
}

/** The space's decision log, as architecture decision records: filter by status, log the next call. */
export function DecisionsTab({ space, decisions, composing, onComposingChange }: DecisionsTabProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const numbered = new Map(decisions.toSorted((a, b) => newestFirst(b, a)).map((decision, index) => [decision.id, index + 1]));
  const sorted = decisions.toSorted((a, b) => DECISION_STATE[a.fields.state].rank - DECISION_STATE[b.fields.state].rank || newestFirst(a, b));
  const shown = filter === "all" ? sorted : sorted.filter((decision) => decision.fields.state === filter);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Tabs
          label="Filter decisions"
          variant="pill"
          items={FILTERS.map((each) => ({ id: each.id, label: each.label, count: each.id === "all" ? decisions.length : decisions.filter((d) => d.fields.state === each.id).length }))}
          value={filter}
          onValueChange={(id) => {
            if (isFilter(id)) setFilter(id);
          }}
          className="min-w-0 flex-1"
        />
        <Button
          variant={composing ? "secondary" : "primary"}
          size="sm"
          icon={<PlusIcon />}
          aria-expanded={composing}
          onClick={() => {
            onComposingChange(!composing);
          }}
        >
          Log decision
        </Button>
      </div>

      {composing ? (
        <Composer
          space={space}
          onDone={() => {
            onComposingChange(false);
          }}
        />
      ) : null}

      {shown.length > 0 ? (
        <div className="grid grid-cols-2 items-start gap-4 @max-split/horizon:grid-cols-1">
          {shown.map((decision) => (
            <DecisionRecord key={decision.id} decision={decision} number={numbered.get(decision.id) ?? 0} />
          ))}
        </div>
      ) : composing ? null : (
        <Card variant="inset" padding="none">
          <Empty
            icon={<SignpostIcon />}
            title={filter === "all" ? "No calls logged" : `Nothing ${DECISION_STATE[filter].label.toLowerCase()}`}
            line="Write the big calls down with what you turned down and why. Nothing gets decided twice."
          >
            <Button
              variant="secondary"
              size="sm"
              icon={<PlusIcon />}
              onClick={() => {
                onComposingChange(true);
              }}
            >
              Log decision
            </Button>
          </Empty>
        </Card>
      )}
    </div>
  );
}
