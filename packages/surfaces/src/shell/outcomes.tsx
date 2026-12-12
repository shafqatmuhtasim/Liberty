import { useItem, useLiberty, useSyncStatus } from "@liberty/client";
import { Button, Card, Check, CheckCircleIcon, ChevronDownIcon, LearnIcon, Receipt, ShieldAlertIcon, SpacesIcon, TodayIcon, UndoIcon, cn } from "@liberty/ds";
import type { AnyItem, ItemChange, ItemId, KindName, Outcome, Proposal, Receipt as ReceiptRecord, Rejection } from "@liberty/domain";
import { edit } from "@liberty/domain";
import { useState } from "react";
import type { ReactNode } from "react";
import { undoCommand, useCommit } from "./actions";
import { useShell } from "./context";
import { ProposalView } from "./proposals";
import type { OutcomeViews } from "./views";
import { changeTitle, rejectionWords } from "./words";

/** The kinds an action card can show as live things; anything else stays a one-line receipt. */
const CARD_KINDS: ReadonlySet<KindName> = new Set<KindName>(["space", "task", "skill_track", "habit", "day_plan", "check_in"]);
const SHOWN = 3;

const ENERGY_WORDS: Readonly<Record<string, string>> = { low_battery: "Low battery", normal: "Normal", full_send: "Full send" };

/** A quiet icon at the start of a row, in the grey of the words around it. Outcomes carry no colour tiles. */
function Lead({ children }: { children: ReactNode }) {
  return <span className="inline-grid size-5 place-items-center text-ink-3">{children}</span>;
}

/** A row of an action card: what it is, then a jump to where it lives. */
function Row({ lead, children, jump }: { lead: ReactNode; children: ReactNode; jump?: { readonly label: string; readonly go: () => void } }) {
  return (
    <li className="flex min-h-11 items-center gap-3 border-t border-line py-2">
      <span className="inline-grid shrink-0 place-items-center">{lead}</span>
      <div className="min-w-0 flex-1 text-label text-pretty wrap-break-word text-ink">{children}</div>
      {jump ? (
        <Button variant="ghost" size="xs" onClick={jump.go} className="-me-1.5 shrink-0">
          {jump.label}
        </Button>
      ) : null}
    </li>
  );
}

/** One thing Liber made or changed, read live from the replica, so a later edit or a tick shows here too. */
function ChangedThing({ change }: { change: ItemChange }) {
  const { openSpace, openTrack, go } = useShell();
  const commit = useCommit();
  const item = useItem(change.itemId as ItemId<KindName>) as AnyItem | undefined;
  if (!item || item.lifecycle !== "live") return null;
  switch (item.kind) {
    case "space":
      return (
        <Row
          lead={
            <Lead>
              <SpacesIcon />
            </Lead>
          }
          jump={{
            label: "Open",
            go: () => {
              openSpace(item.id);
            },
          }}
        >
          <span className="">{item.fields.name}</span>
        </Row>
      );
    case "task": {
      const done = item.fields.state === "done";
      const title = item.fields.title;
      const spaceId = item.spaceId;
      return (
        <Row
          lead={
            <Check
              label={`Mark done: ${title}`}
              checked={done}
              onCheckedChange={() => {
                void commit(done ? `Reopened “${title}”` : `Done: ${title}`, edit(item, { state: done ? "todo" : "done" }));
              }}
            />
          }
          {...(spaceId
            ? {
                jump: {
                  label: "Open",
                  go: () => {
                    openSpace(spaceId);
                  },
                },
              }
            : {})}
        >
          <span className={cn(done && "text-ink-3")}>{title}</span>
        </Row>
      );
    }
    case "skill_track":
      return (
        <Row
          lead={
            <Lead>
              <LearnIcon />
            </Lead>
          }
          jump={{
            label: "Open",
            go: () => {
              openTrack(item.id);
            },
          }}
        >
          <span>{item.fields.goal}</span>
        </Row>
      );
    case "habit":
      return (
        <Row
          lead={
            <Lead>
              <CheckCircleIcon />
            </Lead>
          }
        >
          {item.fields.title}
          <span className="ms-2 text-caption text-ink-3 tabular-nums">{`${String(item.fields.perWeek)}/wk`}</span>
        </Row>
      );
    case "day_plan":
      return (
        <Row
          lead={
            <Lead>
              <TodayIcon />
            </Lead>
          }
          jump={{
            label: "Today",
            go: () => {
              go("today");
            },
          }}
        >
          Today’s priorities
          <span className="ms-2 text-caption text-ink-3 tabular-nums">{`${String(item.fields.priorities.length)} of 3`}</span>
        </Row>
      );
    case "check_in":
      return (
        <Row
          lead={
            <Lead>
              <TodayIcon />
            </Lead>
          }
        >
          {`Energy: ${ENERGY_WORDS[item.fields.energy] ?? item.fields.energy}`}
          {item.fields.mood !== null ? <span className="ms-2 text-caption text-ink-3 tabular-nums">{`Mood ${String(item.fields.mood)} of 5`}</span> : null}
        </Row>
      );
    default:
      return null;
  }
}

/**
 * What Liber did. Made or changed Spaces, tasks, tracks, habits and plans come back as one pale container with no
 * outline: a quiet title line with Undo, then the things themselves as plain rows with a small grey icon, live (a task
 * ticks off right here), each with a jump to where it lives. No box and no colour tile inside it. Anything else, and
 * anything undone, is one receipt line.
 */
function Committed({ receipt, compact = false }: { readonly kind: "committed"; readonly receipt: ReceiptRecord; readonly compact?: boolean }) {
  const store = useLiberty();
  // Read `at` into the live check so React Compiler invalidates when the delta lands in the replica.
  const sync = useSyncStatus();
  const [undone, setUndone] = useState(receipt.undo === "undone");
  const [expanded, setExpanded] = useState(false);
  const [first, ...more] = receipt.changes;
  const line = `${changeTitle(first, store, "did")}${more.length > 0 ? ` and ${String(more.length)} more` : ""}`;
  const canUndo = receipt.undo === "available" && !undone;
  const undo = () => {
    void undoCommand(store, receipt.commandId).then((outcome) => {
      if (outcome.kind !== "rejected") setUndone(true);
    });
  };
  const shown = receipt.changes.filter((change) => change.op !== "archive" && CARD_KINDS.has(change.kind));
  const live = sync.at >= 0 ? shown.filter((change) => store.get(change.itemId as ItemId<KindName>)?.lifecycle === "live") : [];

  if (undone || compact || live.length === 0) {
    return (
      <Receipt state={undone ? "undone" : "done"} {...(canUndo ? { onAction: undo, actionLabel: "Undo" } : {})}>
        {line}
      </Receipt>
    );
  }

  const visibleRows = expanded ? live : live.slice(0, SHOWN);
  const hiddenMore = live.length - visibleRows.length;

  return (
    <div className="arrive">
      <Card variant="inset" padding="none" clip>
        <div className="flex flex-col px-4 pt-3 pb-2">
          <div className="flex min-h-7 items-center gap-2.5 pb-2">
            <p className="min-w-0 flex-1 text-caption text-pretty text-ink-3">{line}</p>
            {canUndo ? (
              <Button variant="ghost" size="xs" icon={<UndoIcon />} onClick={undo} className="-me-1.5 shrink-0">
                Undo
              </Button>
            ) : null}
          </div>
          <ul aria-label="Changes" className="flex flex-col">
            {visibleRows.map((change) => (
              <ChangedThing key={change.itemId} change={change} />
            ))}
          </ul>
          {live.length > SHOWN ? (
            <div className="border-t border-line pt-1.5">
              <Button
                variant="ghost"
                size="xs"
                icon={<ChevronDownIcon size={13} />}
                onClick={() => {
                  setExpanded((prev) => !prev);
                }}
                className="-ms-1.5"
              >
                {hiddenMore > 0 ? `Show ${String(hiddenMore)} more` : "Show less"}
              </Button>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function Proposed({ proposal }: { readonly kind: "proposed"; readonly proposal: Proposal }) {
  return <ProposalView proposal={proposal} />;
}

function Rejected({ rejection }: { readonly kind: "rejected"; readonly rejection: Rejection }) {
  return (
    <p className="arrive flex items-center gap-2 text-caption text-ink-3">
      <ShieldAlertIcon size={14} />
      {rejectionWords(rejection)}
    </p>
  );
}

/** Every outcome a change can have. A diary-only turn leaves no trace on screen, on purpose. */
export const OUTCOME_VIEWS: OutcomeViews = {
  committed: Committed,
  proposed: Proposed,
  diary_only: "silent",
  rejected: Rejected,
};

export function OutcomeView({ outcome, compact = false }: { outcome: Outcome; compact?: boolean }) {
  switch (outcome.kind) {
    case "committed":
      return <Committed {...outcome} compact={compact} />;
    case "proposed":
      return <Proposed {...outcome} />;
    case "diary_only":
      return null;
    case "rejected":
      return <Rejected {...outcome} />;
  }
}
