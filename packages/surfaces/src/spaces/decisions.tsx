import { Button, Field, IconButton, Textarea } from "@liberty/ds";
import { archive, create, edit } from "@liberty/domain";
import { ArchiveIcon, ArrowCounterClockwiseIcon, ArrowsClockwiseIcon, CaretDownIcon, NotePencilIcon, SealCheckIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Tag } from "../shell/parts";
import type { TagTone } from "../shell/parts";
import type { Decision, Space } from "./model";
import { newestFirst, plural } from "./model";
import { Panel, PanelEmpty } from "./parts";
import { Prose } from "./prose";

type DecisionState = Decision["fields"]["state"];

export const DECISION_STATE: Readonly<Record<DecisionState, { readonly label: string; readonly tone: TagTone; readonly rank: number }>> = {
  open: { label: "Open", tone: "accent", rank: 0 },
  decided: { label: "Decided", tone: "plain", rank: 1 },
  reversed: { label: "Reversed", tone: "attention", rank: 2 },
};

/** Open calls first, then the newest. */
export const byDecision = (a: Decision, b: Decision) => DECISION_STATE[a.fields.state].rank - DECISION_STATE[b.fields.state].rank || newestFirst(a, b);

const splitAlternatives = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map((each) => each.trim())
    .filter(Boolean);

/** Log a call in one line: the question, and the direction if it is already made. */
function QuickLog({ space }: { space: Space }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [choice, setChoice] = useState("");
  const question = title.trim();
  const chose = choice.trim();
  return (
    <form
      aria-label="Log a decision"
      className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-2 border-b border-line bg-sunken px-3.5 py-3 @max-room-narrow/horizon:grid-cols-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (!question) return;
        setTitle("");
        setChoice("");
        void commit(
          chose ? `Logged: ${question}` : `Opened: ${question}`,
          create("decision", space.id, { title: question, state: chose ? "decided" : "open", choice: chose || null, rejected: [] }, ""),
        );
      }}
    >
      <Field
        label="Question"
        placeholder="What needs deciding?"
        autoComplete="off"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <Field
        label="Decision, if made"
        placeholder="Decision (optional)"
        autoComplete="off"
        value={choice}
        onChange={(event) => {
          setChoice(event.target.value);
        }}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!question}>
        {chose ? "Log" : "Open"}
      </Button>
    </form>
  );
}

/** One decision as a row that opens into its whole record: what lost, why, and the moves from here. */
function DecisionRow({ decision, number }: { decision: Decision; number: number }) {
  const commit = useCommit();
  const { title, state, choice, rejected } = decision.fields;
  const look = DECISION_STATE[state];
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState("");
  const [alternatives, setAlternatives] = useState("");
  const [rationale, setRationale] = useState<string | null>(null);

  const decide = () => {
    const chose = choosing.trim() || choice;
    void commit(`Decided: ${title}`, edit(decision, chose ? { state: "decided", choice: chose } : { state: "decided" }));
    setChoosing("");
  };

  return (
    <li className="arrive border-t border-line first:border-t-0">
      <div className="flex items-start gap-3 py-3.5 ps-4.5 pe-2.5">
        <span className="mt-0.5 w-14 shrink-0 text-caption font-medium whitespace-nowrap text-ink-3 tabular-nums">ADR-{String(number).padStart(2, "0")}</span>
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-medium text-pretty text-ink">{title}</p>
          <p className="mt-0.5 line-clamp-1 text-label text-ink-3">
            {choice ? (
              <>
                Chose <span className="text-ink-2">{choice}</span>
              </>
            ) : (
              "No direction yet"
            )}
          </p>
        </div>
        <Tag tone={look.tone}>{look.label}</Tag>
        <IconButton
          label={open ? `Close ${title}` : `Open ${title}`}
          aria-expanded={open}
          icon={<CaretDownIcon className={open ? "rotate-180 transition-[rotate] duration-hover ease-out" : "transition-[rotate] duration-hover ease-out"} />}
          onClick={() => {
            setOpen(!open);
          }}
        />
      </div>

      {open ? (
        <div className="arrive flex flex-col gap-4 border-t border-line bg-sunken pt-4 pe-4.5 pb-4.5 ps-19.5 @max-room-narrow/horizon:ps-4.5">
          {state === "open" && !choice ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                decide();
              }}
            >
              <Field
                label={`Decision for ${title}`}
                placeholder="Record the decision"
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

          <div>
            <p className="text-caption font-medium text-ink-3">Ruled out</p>
            {rejected.length > 0 ? (
              <ul className="mt-1.5 flex flex-col gap-1">
                {rejected.map((option) => (
                  <li key={option} className="flex items-start gap-2 text-body-sm text-ink-2">
                    <XIcon size={13} aria-hidden="true" className="mt-1 shrink-0 text-ink-4" />
                    <span className="min-w-0 text-pretty">{option}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <form
              className="mt-2 flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const added = splitAlternatives(alternatives).filter((each) => !rejected.includes(each));
                if (added.length === 0) return;
                setAlternatives("");
                void commit(`Ruled out ${plural(added.length, "option")}`, edit(decision, { rejected: [...rejected, ...added] }));
              }}
            >
              <Field
                label={`Ruled out for ${title}`}
                placeholder="Add options, comma-separated"
                autoComplete="off"
                value={alternatives}
                onChange={(event) => {
                  setAlternatives(event.target.value);
                }}
                className="min-w-0 flex-1"
              />
              <Button type="submit" variant="ghost" size="sm" disabled={!alternatives.trim()}>
                Add
              </Button>
            </form>
          </div>

          <div>
            <div className="flex min-h-7 items-center justify-between gap-2">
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
              <Prose text={decision.body} empty={<p className="text-body-sm text-ink-3">None yet.</p>} compact />
            ) : (
              <div className="mt-1 flex flex-col gap-2">
                <Textarea
                  label={`Rationale for ${title}`}
                  hideLabel
                  autoGrow
                  rows={4}
                  value={rationale}
                  hint="Markdown"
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
                    Save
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

          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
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
            <IconButton
              label={`Archive ${title}`}
              icon={<ArchiveIcon />}
              onClick={() => {
                void commit(`Archived ${title}`, archive(decision));
              }}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** The space's decision log: log a call in one line, open any row for its full record. */
export function DecisionLog({ space, decisions }: { space: Space; decisions: readonly Decision[] }) {
  const numbered = new Map(decisions.toSorted((a, b) => newestFirst(b, a)).map((decision, index) => [decision.id, index + 1]));
  const sorted = decisions.toSorted(byDecision);
  const open = decisions.filter((decision) => decision.fields.state === "open").length;
  return (
    <Panel title="Decisions" count={decisions.length} {...(open > 0 ? { note: `${String(open)} open` } : {})}>
      <QuickLog space={space} />
      {sorted.length > 0 ? (
        <ul aria-label="Decision log" className="flex flex-col">
          {sorted.map((decision) => (
            <DecisionRow key={decision.id} decision={decision} number={numbered.get(decision.id) ?? 0} />
          ))}
        </ul>
      ) : (
        <PanelEmpty>No decisions yet.</PanelEmpty>
      )}
    </Panel>
  );
}
