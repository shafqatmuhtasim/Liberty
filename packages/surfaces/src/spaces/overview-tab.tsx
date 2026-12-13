import { Button, Rows, Textarea, ToneTag } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { useState } from "react";
import type { ReactNode } from "react";
import { InertText } from "../shell/inert-text";
import type { Signal } from "../shell/signals";
import { URGENCY, sourceLook } from "../shell/signals";
import { TaskAdd, TaskRow } from "../shell/tasks";
import { DECISION_STATE, byDecision } from "./decisions";
import type { Decision, Space, SpaceBody, SpaceMode, Task } from "./model";
import { byWork, isOpenTask } from "./model";
import { Panel, PanelEmpty } from "./parts";
import { Prose } from "./prose";

function SeeAll({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="xs" onClick={onClick}>
      {children}
    </Button>
  );
}

/** The space's brief: what it is for and what done looks like, in Markdown, edited where it is read. */
function Brief({ space, body }: { space: Space; body: SpaceBody }) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const save = () => {
    if (draft === null) return;
    body.write("Brief saved", (current) => ({ ...current, brief: draft }));
    setDraft(null);
  };
  return (
    <Panel
      title="Brief"
      bare
      actions={
        editing ? (
          <>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setDraft(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" size="xs" disabled={draft.trim() === body.brief.trim()} onClick={save}>
              Save
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setDraft(body.brief);
            }}
          >
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <Textarea
          label="Space brief"
          hideLabel
          autoGrow
          rows={7}
          value={draft}
          placeholder={`# ${space.fields.name}\n\nGoals, scope, current focus.`}
          hint="Markdown · Ctrl+Enter saves · Esc cancels"
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              save();
            }
            if (event.key === "Escape") setDraft(null);
          }}
        />
      ) : (
        <Prose text={body.brief} empty={<p className="text-body text-pretty text-ink-3">No brief yet. Describe what {space.fields.name} is for and what done looks like.</p>} />
      )}
    </Panel>
  );
}

/** How soon a signal wants you, as its tag's tone. */
const URGENCY_TONE: Readonly<Record<Signal["urgency"], Tone>> = { now: "pink", soon: "amber", fyi: "blue" };

function SignalLine({ signal }: { signal: Signal }) {
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const Glyph = source.icon;
  return (
    <li className="flex items-start gap-3 border-t border-line py-3 first:border-t-0">
      <span className="mt-0.5 inline-grid size-6 shrink-0 place-items-center rounded-tag bg-sunken text-ink-2">
        <Glyph size={14} />
      </span>
      <span className="min-w-0 flex-1">
        {signal.subject ? (
          <InertText variant="line" text={signal.subject} source={`Subject, from ${source.name}`} className="text-body-sm text-ink" />
        ) : (
          <span className="block text-body-sm text-ink-3">Content not synced yet</span>
        )}
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
          <ToneTag tone={URGENCY_TONE[signal.urgency]} size="xs">
            {urgency.line}
          </ToneTag>
          <span>{source.name}</span>
        </span>
      </span>
    </li>
  );
}

export interface OverviewTabProps {
  readonly space: Space;
  readonly body: SpaceBody;
  readonly tasks: readonly Task[];
  readonly decisions: readonly Decision[];
  readonly signals: readonly Signal[];
  onMode(mode: SpaceMode): void;
}

/** The space's home: its unboxed brief and active tasks on the left, decisions and signals on the right. */
export function OverviewTab({ space, body, tasks, decisions, signals, onMode }: OverviewTabProps) {
  const open = tasks.filter(isOpenTask).toSorted(byWork);
  const doing = open.filter((task) => task.fields.state === "doing").length;
  const recent = decisions.toSorted(byDecision).slice(0, 4);
  const toDetails = () => {
    onMode("details");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-10 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-7">
        <Brief space={space} body={body} />
        <div className="border-t border-line pt-7">
          <Panel
            title="Active tasks"
            count={open.length}
            {...(doing > 0 ? { note: `${String(doing)} in progress` } : {})}
            actions={
              <SeeAll
                onClick={() => {
                  onMode("tasks");
                }}
              >
                All tasks
              </SeeAll>
            }
          >
            {open.length === 0 ? <PanelEmpty>Nothing open.</PanelEmpty> : null}
            <Rows label="Active tasks">
              {open.slice(0, 7).map((task) => (
                <TaskRow key={task.id} task={task} showSpace={false} sizable />
              ))}
              <TaskAdd spaceId={space.id} placeholder="Add a task" sizable />
            </Rows>
          </Panel>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-7">
        <Panel title="Recent decisions" count={decisions.length} actions={<SeeAll onClick={toDetails}>Log</SeeAll>}>
          {recent.length > 0 ? (
            <ul aria-label="Recent decisions" className="flex flex-col">
              {recent.map((decision) => {
                const look = DECISION_STATE[decision.fields.state];
                return (
                  <li key={decision.id} className="flex items-start gap-3 border-t border-line py-3 first:border-t-0">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm text-pretty text-ink">{decision.fields.title}</span>
                      <span className="mt-0.5 line-clamp-1 text-label text-ink-3">{decision.fields.choice ? `Chose ${decision.fields.choice}` : "Undecided"}</span>
                    </span>
                    <ToneTag tone={look.tone}>{look.label}</ToneTag>
                  </li>
                );
              })}
            </ul>
          ) : (
            <PanelEmpty>No decisions yet.</PanelEmpty>
          )}
        </Panel>

        <div className="border-t border-line pt-7">
          <Panel title="Latest signals" count={signals.length} actions={<SeeAll onClick={toDetails}>All</SeeAll>}>
            {signals.length > 0 ? (
              <ul aria-label="Latest signals" className="flex flex-col">
                {signals.slice(0, 4).map((signal) => (
                  <SignalLine key={signal.id} signal={signal} />
                ))}
              </ul>
            ) : (
              <PanelEmpty>No signals yet.</PanelEmpty>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
