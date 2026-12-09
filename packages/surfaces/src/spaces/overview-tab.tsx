import { Button, Dot, Monogram, Textarea, Tile } from "@liberty/ds";
import {
  ArrowRightIcon,
  BroadcastIcon,
  ChatCircleDotsIcon,
  CheckSquareIcon,
  CompassIcon,
  FilePlusIcon,
  FileTextIcon,
  LightningIcon,
  NotePencilIcon,
  SignpostIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useShell } from "../shell/context";
import { InertText } from "../shell/inert-text";
import { Sep, Tag } from "../shell/parts";
import type { Signal } from "../shell/signals";
import { URGENCY, sourceLook } from "../shell/signals";
import { TaskAdd, TaskRow } from "../shell/tasks";
import { MetricGrid, MetricTile } from "../shell/workbench";
import { DECISION_STATE } from "./decisions-tab";
import type { CoreTab, Decision, Note, Space, SpaceBody, Task } from "./model";
import { byWork, excerpt, isOpenDecision, isOpenTask, newestFirst, plural, wordCount } from "./model";
import { Panel, PanelEmpty } from "./parts";
import { Prose } from "./prose";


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
      title="Space brief"
      icon={<CompassIcon size={16} />}
      note={editing ? "Markdown. Liber reads this before it answers in this space." : body.brief ? `${plural(wordCount(body.brief), "word")}` : "Not written yet"}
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
              Save brief
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            icon={<NotePencilIcon />}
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
        <div className="p-4.5">
          <Textarea
            label="Space brief"
            hideLabel
            autoGrow
            rows={7}
            value={draft}
            placeholder={`# ${space.fields.name}\n\nWhat this space is for, what done looks like, and what to protect.`}
            hint="Ctrl Enter saves."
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
        </div>
      ) : (
        <div className="px-5.5 py-5">
          <Prose
            text={body.brief}
            empty={
              <p className="text-body text-pretty text-ink-3">
                No brief yet. Write what {space.fields.name} is for and what done looks like, so every task, doc and answer from Liber pulls the same way.
              </p>
            }
          />
        </div>
      )}
    </Panel>
  );
}

function SeeAll({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="xs" onClick={onClick}>
      {children}
      <ArrowRightIcon size={13} aria-hidden="true" />
    </Button>
  );
}

function SignalLine({ signal }: { signal: Signal }) {
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const Glyph = source.icon;
  return (
    <li className="flex items-start gap-3 border-t border-line px-4.5 py-3 first:border-t-0">
      <span className="mt-0.5 inline-grid size-7 shrink-0 place-items-center rounded-xs bg-sunken text-ink-2 shadow-hairline">
        <Glyph size={15} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-caption text-ink-3">
          <Dot variant={urgency.dot} />
          <span className="font-medium text-ink-2">{source.name}</span>
          <Sep />
          <span>{urgency.line}</span>
        </span>
        {signal.subject ? (
          <InertText variant="line" text={signal.subject} source={`Subject, from ${source.name}`} className="mt-0.5 text-body-sm font-medium text-ink" />
        ) : (
          <span className="mt-0.5 block text-body-sm text-ink-3">Words not on this device yet</span>
        )}
      </span>
    </li>
  );
}

function QuickAction({ icon, title, line, onClick }: { icon: ReactNode; title: string; line: string; onClick: () => void }) {
  return (
    <Tile onClick={onClick}>
      <span className="flex items-center gap-3">
        <Monogram size="sm">{icon}</Monogram>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm font-medium text-ink">{title}</span>
          <span className="block truncate text-caption text-ink-3">{line}</span>
        </span>
        <ArrowRightIcon size={14} aria-hidden="true" className="shrink-0 text-ink-4" />
      </span>
    </Tile>
  );
}

export interface OverviewTabProps {
  readonly space: Space;
  readonly body: SpaceBody;
  readonly tasks: readonly Task[];
  readonly decisions: readonly Decision[];
  readonly notes: readonly Note[];
  readonly signals: readonly Signal[];
  onTab(tab: CoreTab): void;
  onNewDoc(): void;
  onLogDecision(): void;
}

/** The space at a glance: four readings, its brief and focus on the left, its calls, signals and next moves on the right. */
export function OverviewTab({ space, body, tasks, decisions, notes, signals, onTab, onNewDoc, onLogDecision }: OverviewTabProps) {
  const { ask } = useShell();
  const open = tasks.filter(isOpenTask).toSorted(byWork);
  const doing = open.filter((task) => task.fields.state === "doing");
  const micro = open.filter((task) => task.fields.size === "micro").length;
  const calls = decisions.filter(isOpenDecision);
  const urgent = signals.filter((signal) => signal.urgency === "now").length;
  const keyCalls = decisions.toSorted((a, b) => Number(isOpenDecision(b)) - Number(isOpenDecision(a)) || newestFirst(a, b)).slice(0, 3);
  const words = notes.reduce((sum, note) => sum + wordCount(note.body), 0);

  return (
    <div className="flex flex-col gap-6">
      <MetricGrid>
        <MetricTile label="Open tasks" value={open.length} icon={<CheckSquareIcon size={14} />} caption={micro > 0 ? `${String(micro)} small, for while you wait` : `${plural(tasks.length - open.length, "task")} done`} />
        <MetricTile
          label="In progress"
          value={doing.length}
          tone={doing.length > 0 ? "accent" : "plain"}
          icon={<LightningIcon size={14} />}
          caption={doing[0] ? doing[0].fields.title : "Nothing started"}
        />
        <MetricTile label="Open decisions" value={calls.length} icon={<SignpostIcon size={14} />} caption={`${plural(decisions.length, "call")} logged`} />
        <MetricTile
          label="Docs & signals"
          value={notes.length}
          unit={notes.length === 1 ? "doc" : "docs"}
          tone={urgent > 0 ? "attention" : "plain"}
          icon={<FileTextIcon size={14} />}
          caption={`${plural(signals.length, "signal")}, ${String(urgent)} urgent · ${String(words)} words`}
        />
      </MetricGrid>

      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-6 @max-split/horizon:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-6">
          <Brief space={space} body={body} />
          <Panel
            title="Active focus"
            icon={<LightningIcon size={16} />}
            count={open.length}
            note={doing.length > 0 ? `${plural(doing.length, "task")} in progress` : "Start the one that moves this space most"}
            actions={
              <SeeAll
                onClick={() => {
                  onTab("tasks");
                }}
              >
                All tasks
              </SeeAll>
            }
          >
            {open.length > 0 ? (
              <ul aria-label="Focus tasks" className="flex flex-col">
                {open.slice(0, 6).map((task) => (
                  <TaskRow key={task.id} task={task} showSpace={false} sizable />
                ))}
              </ul>
            ) : (
              <PanelEmpty>Nothing open in {space.fields.name}. Add the next move, or ask Liber to break the big one down.</PanelEmpty>
            )}
            <TaskAdd spaceId={space.id} placeholder={`Add a task to ${space.fields.name}`} sizable />
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel
            title="Key decisions"
            icon={<SignpostIcon size={16} />}
            count={decisions.length}
            actions={
              <SeeAll
                onClick={() => {
                  onTab("decisions");
                }}
              >
                Decision log
              </SeeAll>
            }
          >
            {keyCalls.length > 0 ? (
              <ul aria-label="Key decisions" className="flex flex-col">
                {keyCalls.map((decision) => {
                  const look = DECISION_STATE[decision.fields.state];
                  return (
                    <li key={decision.id} className="flex flex-col gap-1.5 border-t border-line px-4.5 py-3.5 first:border-t-0">
                      <span className="flex items-start gap-2.5">
                        <Tag tone={look.tone}>{look.label}</Tag>
                        <span className="min-w-0 flex-1 text-body-sm font-medium text-pretty text-ink">{decision.fields.title}</span>
                      </span>
                      {decision.fields.choice ? (
                        <span className="line-clamp-2 text-label text-ink-2">
                          <span className="text-ink-3">Chose </span>
                          {decision.fields.choice}
                        </span>
                      ) : (
                        <span className="text-label text-ink-3">{decision.fields.rejected.length > 0 ? `Weighing ${plural(decision.fields.rejected.length, "option")}` : "Still open"}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <PanelEmpty>No calls logged. Write the big ones down with what you turned down: future you will ask.</PanelEmpty>
            )}
          </Panel>

          <Panel
            title="Latest signals"
            icon={<BroadcastIcon size={16} />}
            count={signals.length}
            actions={
              <SeeAll
                onClick={() => {
                  onTab("signals");
                }}
              >
                Signals
              </SeeAll>
            }
          >
            {signals.length > 0 ? (
              <ul aria-label="Latest signals" className="flex flex-col">
                {signals.slice(0, 3).map((signal) => (
                  <SignalLine key={signal.id} signal={signal} />
                ))}
              </ul>
            ) : (
              <PanelEmpty>Nothing from your connectors for this space. When something lands, it shows here, sealed and inert.</PanelEmpty>
            )}
          </Panel>

          <section aria-label="Quick actions" className="flex flex-col gap-2.5">
            <h2 className="mx-0.5 text-caption font-medium text-ink-3">Quick actions</h2>
            <QuickAction
              icon={<TreeStructureIcon />}
              title="Ask Liber to architect the roadmap"
              line="Milestones, risks and the next three moves"
              onClick={() => {
                const focus = open
                  .slice(0, 5)
                  .map((task) => `- ${task.fields.title}${task.fields.state === "doing" ? " (in progress)" : ""}`)
                  .join("\n");
                ask(
                  `Architect a roadmap for my ${space.fields.name} space.${body.brief ? `\n\nBrief: ${excerpt(body.brief, 600)}` : ""}${focus ? `\n\nOpen work:\n${focus}` : ""}\n\nGive me milestones, the riskiest assumption in each, and the next three concrete moves.`,
                );
              }}
            />
            <QuickAction icon={<FilePlusIcon />} title="New doc" line="A Markdown page in this space" onClick={onNewDoc} />
            <QuickAction icon={<SignpostIcon />} title="Log a decision" line="The call, the choice and what you turned down" onClick={onLogDecision} />
            <QuickAction
              icon={<ChatCircleDotsIcon />}
              title={`What should I do next in ${space.fields.name}?`}
              line="Liber weighs open work against the brief"
              onClick={() => {
                ask(`Looking at my ${space.fields.name} space, what is the single most valuable thing I should do next, and why?`);
              }}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
