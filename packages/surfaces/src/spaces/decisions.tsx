import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { ArchiveIcon, PlusIcon, SignpostIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { Empty, SectionHead, Tag, Tally } from "../shell/parts";
import type { TagTone } from "../shell/parts";

type Decision = Item<"decision">;
type DecisionState = Decision["fields"]["state"];

const STATE: Readonly<Record<DecisionState, { readonly label: string; readonly tone: TagTone; readonly rank: number }>> = {
  open: { label: "Open", tone: "accent", rank: 0 },
  decided: { label: "Decided", tone: "plain", rank: 1 },
  reversed: { label: "Reversed", tone: "attention", rank: 2 },
};

export const isOpenDecision = (decision: Decision) => decision.fields.state === "open";

function DecisionRow({ decision }: { decision: Decision }) {
  const commit = useCommit();
  const { title, state, choice, rejected } = decision.fields;
  const look = STATE[state];
  return (
    <li className="arrive flex items-start gap-3 border-t border-line py-3.5 ps-4.5 pe-2.5 first:border-t-0 max-sheet:ps-3.5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <Tag tone={look.tone}>{look.label}</Tag>
          <span className="text-body font-medium wrap-break-word text-ink">{title}</span>
        </p>
        {choice ? (
          <p className="mt-1.5 text-label text-ink-2">
            Chose <span className="font-medium text-ink">{choice}</span>
            {rejected.length > 0 ? <span className="text-ink-3"> over {rejected.join(", ")}</span> : null}
          </p>
        ) : rejected.length > 0 ? (
          <p className="mt-1.5 text-label text-ink-3">Weighing {rejected.join(", ")}</p>
        ) : null}
      </div>
      {state === "open" ? (
        <Button
          variant="secondary"
          size="xs"
          onClick={() => {
            void commit(`Decided: ${title}`, edit(decision, { state: "decided" }));
          }}
        >
          Mark decided
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            void commit(`Reopened: ${title}`, edit(decision, { state: "open" }));
          }}
        >
          Reopen
        </Button>
      )}
      <IconButton
        label={`Archive ${title}`}
        icon={<ArchiveIcon />}
        onClick={() => {
          void commit(`Archived ${title}`, archive(decision));
        }}
      />
    </li>
  );
}

/** Log a call: the question, what you chose (if you have), and what you turned down. With no choice it stays open. */
function LogDecision({ space, onDone }: { space: Item<"space">; onDone: () => void }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [choice, setChoice] = useState("");
  const [rejected, setRejected] = useState("");
  return (
    <form
      className="arrive flex flex-col gap-2.5 border-t border-line p-3.5 first:border-t-0"
      onSubmit={(event) => {
        event.preventDefault();
        const question = title.trim();
        if (!question) return;
        const chose = choice.trim();
        const others = rejected
          .split(",")
          .map((each) => each.trim())
          .filter(Boolean);
        void commit(
          chose ? `Logged: ${question}` : `Opened: ${question}`,
          create("decision", space.id, { title: question, state: chose ? "decided" : "open", choice: chose || null, rejected: others }),
        );
        onDone();
      }}
    >
      <Field
        label="The call"
        placeholder="Which call? Pricing tiers for the beta"
        autoComplete="off"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="w-full"
      />
      <div className="grid grid-cols-2 gap-2.5 @max-room-narrow/horizon:grid-cols-1">
        <Field
          label="What you chose"
          placeholder="Chose (leave empty to keep it open)"
          autoComplete="off"
          value={choice}
          onChange={(event) => {
            setChoice(event.target.value);
          }}
        />
        <Field
          label="What you turned down"
          placeholder="Turned down, comma separated"
          autoComplete="off"
          value={rejected}
          onChange={(event) => {
            setRejected(event.target.value);
          }}
        />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!title.trim()}>
          Log it
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The calls made in this space and the ones still open, so nothing is decided twice. */
export function Decisions({ space }: { space: Item<"space"> }) {
  const [logging, setLogging] = useState(false);
  const decisions = useItems("decision", space.id).toSorted((a, b) => STATE[a.fields.state].rank - STATE[b.fields.state].rank || (a.id < b.id ? 1 : -1));
  const open = decisions.filter(isOpenDecision).length;
  return (
    <section aria-label="Decisions">
      <SectionHead title="Decisions">
        <div className="flex items-center gap-3">
          <Tally>{open} open</Tally>
          <Button
            variant="secondary"
            size="xs"
            icon={<PlusIcon />}
            aria-expanded={logging}
            onClick={() => {
              setLogging(!logging);
            }}
          >
            Log a decision
          </Button>
        </div>
      </SectionHead>
      <Card padding="none" clip>
        {decisions.length > 0 ? (
          <ul aria-label="Decisions" className="flex flex-col">
            {decisions.map((decision) => (
              <DecisionRow key={decision.id} decision={decision} />
            ))}
          </ul>
        ) : logging ? null : (
          <Empty icon={<SignpostIcon />} title="No calls logged" line="Write down the big calls and what you turned down. Future you will ask." />
        )}
        {logging ? (
          <LogDecision
            space={space}
            onDone={() => {
              setLogging(false);
            }}
          />
        ) : null}
      </Card>
    </section>
  );
}
