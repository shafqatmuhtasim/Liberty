import { useLiberty, useSyncStatus } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { Button, Card, DotMatrix, toast } from "@liberty/ds";
import type { AnyBlock, AnyItem, CoreBlock, CoreBlockName, ItemReader, LiberDraftable, MetricSeries, ReplyPart, SyncStatus, TighteningEdit } from "@liberty/domain";
import { CORE_BLOCKS, clampRemoteTighten, isCoreBlockName } from "@liberty/domain";
import { ShieldCheckIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { FormattedReply } from "./formatted-reply";
import { InertText } from "./inert-text";
import { ModuleBlockSlot } from "./modules";
import { Tag } from "./parts";
import { hhmm, nowInstant } from "./time";
import type { PartViews } from "./views";
import { nounOf, rejectionWords, titleOf, valueWords } from "./words";

const BLOCK_NAME: Readonly<Record<CoreBlockName, string>> = {
  day_timeline: "Your day",
  priority_stack: "Today’s priorities",
  task_board: "Tasks",
  task_list: "Tasks",
  roadmap: "Roadmap",
  decision: "Decision",
  people_notes: "People and notes",
  habit_rhythm: "Habit rhythm",
  skill_graph: "Skill track",
  socratic_drill: "Drill",
  micro_task: "A small task",
  mirror_feed: "Mirror",
  metric_chart: "Metric",
  weekly_review: "Weekly review",
  diagnostic: "Diagnostic",
  comparison: "Comparison",
  concept_diagram: "Concept map",
  first_step: "First step",
  mirror_ref: "From your inbox",
  draft_reply: "Draft reply",
};

function BlockCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="arrive">
      <Card padding="md">
        <h3 className="mb-2.5 text-body-sm font-medium">{title}</h3>
        {children}
      </Card>
    </div>
  );
}

/** Bound blocks read the live replica, so a block in an old message still shows today's truth. `at` re-reads on every change. */
function hydrate(block: CoreBlock, read: ItemReader, at: SyncStatus): readonly AnyItem[] {
  const spec = CORE_BLOCKS[block.type];
  if (!("select" in spec) || at.at < 0) return [];
  return (spec.select as (params: unknown, r: ItemReader) => readonly AnyItem[])(block.params, read);
}

function ItemLine({ item }: { item: AnyItem }) {
  const state = item.kind === "task" ? (item as AnyItem & { fields: { state: string } }).fields.state : null;
  return (
    <li className="flex min-h-8 items-center gap-2 text-label text-ink-2">
      <span className="min-w-0 flex-1 truncate text-ink">{titleOf(item) ?? nounOf(item.kind)}</span>
      {state ? <Tag>{valueWords(state)}</Tag> : null}
    </li>
  );
}

function MetricBlock({ store, metric, days }: { store: LibertyStore; metric: Extract<CoreBlock, { type: "metric_chart" }>["params"]["metric"]; days: number }) {
  const [series, setSeries] = useState<MetricSeries | null>(null);
  useEffect(() => {
    let live = true;
    void store
      .metric(metric, days)
      .then((next) => {
        if (live) setSeries(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store, metric, days]);
  const values = series?.points.map((point) => point.value ?? 0) ?? [];
  const top = Math.max(1, ...values);
  return (
    <div className="flex flex-col gap-2">
      <DotMatrix label={`${valueWords(metric)}, last ${String(days)} days`} values={values.map((value) => (value / top) * 7)} rows={7} />
      <p className="text-caption text-ink-3 tabular-nums">
        {series ? `${String(series.points.length)} days · ${String(series.missingDays)} missing` : "Reading the numbers"}
      </p>
    </div>
  );
}

function CoreBlockView({ block }: { block: CoreBlock }) {
  const store = useLiberty();
  const at = useSyncStatus();
  const title = BLOCK_NAME[block.type];
  switch (block.type) {
    case "metric_chart":
      return (
        <BlockCard title={`${title}: ${valueWords(block.params.metric)}`}>
          <MetricBlock store={store} metric={block.params.metric} days={block.params.days} />
        </BlockCard>
      );
    case "weekly_review":
      return (
        <BlockCard title={title}>
          <p className="text-label text-ink-2 tabular-nums">The week of {block.params.weekOf}</p>
        </BlockCard>
      );
    case "first_step":
      return (
        <BlockCard title={title}>
          <p className="text-label text-ink-3">{block.params.goal}</p>
          <p className="mt-1 text-body-sm text-ink">{block.params.step}</p>
          <p className="mt-1 text-caption text-ink-3 tabular-nums">About {block.params.minutes} minutes</p>
        </BlockCard>
      );
    case "comparison":
      return (
        <BlockCard title={block.params.title}>
          <ul className="grid gap-2">
            {block.params.options.map((option) => (
              <li key={option.name} className="rounded-sm bg-sunken px-3 py-2 shadow-hairline">
                <p className="text-label font-medium">{option.name}</p>
                {option.points.length > 0 ? <p className="mt-0.5 text-caption text-ink-3">{option.points.join(" · ")}</p> : null}
              </li>
            ))}
          </ul>
        </BlockCard>
      );
    case "concept_diagram":
      return (
        <BlockCard title={title}>
          <p className="flex flex-wrap items-center gap-1.5">
            {block.params.nodes.map((node) => (
              <Tag key={node.id}>{node.label}</Tag>
            ))}
          </p>
        </BlockCard>
      );
    case "diagnostic":
      return (
        <BlockCard title={title}>
          <ol className="list-decimal ps-4 text-label text-ink-2">
            {block.params.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </BlockCard>
      );
    case "mirror_ref":
      return (
        <BlockCard title={title}>
          <p className="text-label text-ink-3">A card from your inbox. Open Inbox to see it.</p>
        </BlockCard>
      );
    case "draft_reply":
      return (
        <BlockCard title={title}>
          <p className="rounded-sm bg-sunken px-3 py-2 text-body-sm whitespace-pre-line shadow-hairline">{block.params.text}</p>
          <p className="mt-1.5 text-caption text-ink-3">A draft only. Nothing sends it.</p>
        </BlockCard>
      );
    default: {
      const items = hydrate(block, store, at);
      return (
        <BlockCard title={title}>
          {items.length > 0 ? (
            <ul className="flex flex-col">
              {items.slice(0, 8).map((item) => (
                <ItemLine key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            <p className="text-label text-ink-3">Nothing here right now.</p>
          )}
        </BlockCard>
      );
    }
  }
}

function BlockView({ block }: { block: AnyBlock }) {
  if (block.type === "unverified") {
    return (
      <BlockCard title="Something I couldn’t check">
        <p className="text-caption text-ink-3">{block.reason}. It is shown as plain words and does nothing.</p>
        <p className="mt-2 line-clamp-4 rounded-sm bg-sunken px-3 py-2 text-caption wrap-break-word text-ink-2 shadow-hairline">{block.raw}</p>
      </BlockCard>
    );
  }
  if (isCoreBlockName(block.type)) return <CoreBlockView block={block as CoreBlock} />;
  return <ModuleBlockPart block={block as Extract<AnyBlock, { params: Readonly<Record<string, unknown>> }>} />;
}

/** A module's block, drawn live by its module when this build has it, and named plainly when it doesn't. */
function ModuleBlockPart({ block }: { block: { readonly type: string; readonly params: Readonly<Record<string, unknown>> } }) {
  const slash = block.type.indexOf("/");
  const moduleId = block.type.slice(0, slash);
  const blockId = block.type.slice(slash + 1);
  return (
    <div className="arrive">
      <ModuleBlockSlot
        moduleId={moduleId}
        blockId={blockId}
        space={null}
        params={block.params}
        live
        fallback={
          <Card padding="md">
            <h3 className="mb-2.5 text-body-sm font-medium">From {moduleId || "a module"}</h3>
            <p className="text-label text-ink-3">This block opens in its module.</p>
          </Card>
        }
      />
    </div>
  );
}

function editWords(edit: TighteningEdit): string {
  switch (edit.edit) {
    case "lock.start":
      return `Lock in until ${hhmm(Date.parse(edit.until))}${edit.why ? `: ${edit.why}` : ""}`;
    case "lock.extend":
      return `Keep the lock until ${hhmm(Date.parse(edit.until))}`;
    case "block.add":
      return `Block ${edit.rule.value}`;
    case "allow.remove":
      return `Stop allowing ${edit.rule.value}`;
    case "schedule.add":
      return `Lock on a schedule, ${edit.schedule.from} to ${edit.schedule.to}`;
    case "gauntlet.tighten":
      return "Make the way out harder";
  }
}

function intentWords(intent: LiberDraftable): readonly string[] {
  switch (intent.do) {
    case "lock.tighten":
      return intent.edits.map(editWords);
    case "trigger.put":
      return [`When ${intent.trigger.when}, say “${intent.trigger.say}”`];
    case "trigger.remove":
      return ["Remove a reminder"];
    case "outbox.send":
      return [`Send “${intent.message.text}”`];
    case "policy.put":
      return [`Change ${valueWords(intent.key)}`];
  }
}

/** Something only you can do, drafted by Liber: it waits for your press and goes nowhere without it. */
function ConfirmPart({ part }: { readonly part: Extract<ReplyPart, { part: "confirm" }> }) {
  const store = useLiberty();
  const [state, setState] = useState<"open" | "busy" | "done" | "declined">("open");
  const confirm = async () => {
    setState("busy");
    try {
      const intent = part.intent;
      if (intent.do === "lock.tighten") {
        const bridge = store.lockdown;
        if (bridge.role === "remote") {
          const result = await bridge.tighten(clampRemoteTighten(intent.edits, nowInstant()));
          toast(result === "applied" ? "Locked in." : "Queued for your PC.");
        } else {
          await bridge.apply(intent.edits);
          toast("Locked in.");
        }
        setState("done");
        return;
      }
      const result = await store.confirm(intent);
      if ("applied" in result) {
        setState("done");
        toast("Done.");
      } else {
        setState("open");
        toast(rejectionWords(result));
      }
    } catch {
      setState("open");
      toast("That didn’t reach the server. Try again.");
    }
  };
  return (
    <BlockCard title="Liber drafted this for you">
      <ul className="flex flex-col gap-1 text-body-sm">
        {intentWords(part.intent).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {state === "done" || state === "declined" ? (
        <p className="mt-3 flex items-center gap-1.5 text-label text-ink-3">
          {state === "done" ? <ShieldCheckIcon size={14} aria-hidden="true" /> : null}
          {state === "done" ? "Confirmed" : "Left alone"}
        </p>
      ) : (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" size="sm" loading={state === "busy"} onClick={() => void confirm()}>
            Confirm
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setState("declined");
            }}
          >
            Not now
          </Button>
        </div>
      )}
    </BlockCard>
  );
}

/** Each kind of reply part has exactly one renderer. Quoted words are sealed until InertText puts them on screen. */
export const PART_VIEWS: PartViews = {
  text: ({ part }) => <FormattedReply text={part.text} />,
  block: ({ part }) => <BlockView block={part.block} />,
  confirm: ConfirmPart,
  quoted: ({ part }) => <InertText text={part.text} source="Quoted from an inbox card" />,
};

export function PartView({ part }: { part: ReplyPart }) {
  switch (part.part) {
    case "text":
      return <PART_VIEWS.text part={part} />;
    case "block":
      return <PART_VIEWS.block part={part} />;
    case "confirm":
      return <PART_VIEWS.confirm part={part} />;
    case "quoted":
      return <PART_VIEWS.quoted part={part} />;
  }
}

