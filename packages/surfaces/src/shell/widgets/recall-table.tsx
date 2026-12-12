import { DAY_MS, DESIRED_RETENTION, deriveMastery, frontier, instantMs } from "@liberty/domain";
import type { Instant, Item, SubskillId } from "@liberty/domain";
import { Button, CalendarIcon, Card, ChartColumnIcon, LearnIcon, ScoreMeter, cn } from "@liberty/ds";
import { useOptionalShell } from "../context";
import { useOptionalSplit } from "../split-context";
import { dueLabel, localDay, nowInstant } from "../time";
import type { BlockOf } from "./hydration";
import { BLOCK_NAME, ofKind, useHydratedBlock } from "./hydration";
import { Quiet, WidgetCard } from "./widget-grid";

export interface RecallTableRow {
  readonly id: SubskillId;
  readonly name: string;
  readonly recall: number | null;
  readonly nextPractice: string;
  readonly due: boolean;
}

export interface RecallTableModel {
  readonly rows: readonly RecallTableRow[];
  readonly nextSubskillId: SubskillId | null;
}

function nextPracticeFor(
  retrievability: number | null,
  lastReview: Instant | null,
  stability: number | null,
  onFrontier: boolean,
  nowMs: number,
  today: ReturnType<typeof localDay>,
): { readonly label: string; readonly due: boolean } {
  if (lastReview !== null && stability !== null) {
    const dueMs = instantMs(lastReview) + stability * DAY_MS;
    const dueDay = localDay(dueMs);
    if (dueMs <= nowMs || (retrievability !== null && retrievability < DESIRED_RETENTION) || dueDay <= today) {
      return { label: "Today", due: true };
    }
    return { label: dueLabel(dueDay, nowMs).words, due: false };
  }
  return onFrontier ? { label: "Today", due: true } : { label: "Locked", due: false };
}

/**
 * Pure recall & next-practice table model backed by domain `deriveMastery` and `frontier`.
 * Subskills with no attempts preserve `recall: null` instead of fabricating 0%.
 */
export function buildRecallTableModel(
  track: Item<"skill_track">,
  attempts: readonly Item<"attempt">[],
  now: Instant = nowInstant(),
): RecallTableModel {
  const graph = track.fields.graph;
  const mastery = deriveMastery(graph, attempts, now);
  const frontierIds = frontier(graph, mastery);
  const frontierSet = new Set(frontierIds);
  const nowMs = instantMs(now);
  const today = localDay(nowMs);

  const rows: RecallTableRow[] = graph.subskills.map((subskill) => {
    const entry = mastery.get(subskill.id);
    const r = entry?.retrievability ?? null;
    const recall = r === null ? null : Math.round(r * 100);
    const next = nextPracticeFor(
      r,
      entry?.memory?.lastReview ?? null,
      entry?.memory?.stability ?? null,
      frontierSet.has(subskill.id),
      nowMs,
      today,
    );
    return {
      id: subskill.id,
      name: subskill.name,
      recall,
      nextPractice: next.label,
      due: next.due,
    };
  });

  const dueRow = rows.find((row) => row.due && row.recall !== null);
  const nextSubskillId = frontierIds[0] ?? dueRow?.id ?? rows[0]?.id ?? null;
  return { rows, nextSubskillId };
}

/** Live FSRS recall table for a skill track with Split View drill navigation. */
export function RecallTableWidget({ block }: { readonly block: BlockOf<"skill_graph"> }) {
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const items = useHydratedBlock(block);
  const track = ofKind(items, "skill_track")[0];

  if (!track) {
    return (
      <WidgetCard title={BLOCK_NAME.skill_graph}>
        <Quiet>This track is archived or gone.</Quiet>
      </WidgetCard>
    );
  }

  const attempts = ofKind(items, "attempt");
  const model = buildRecallTableModel(track, attempts, nowInstant());

  const openSubskill = (subskillId?: SubskillId) => {
    split.openSplitTab(
      { kind: "track", id: track.id, ...(subskillId ? { subskillId } : {}) },
      track.fields.goal,
    );
  };

  const next = model.rows.find((row) => row.id === model.nextSubskillId);
  const startDrill = () => {
    if (!next) return;
    openSubskill(next.id);
    shell?.ask(`Drill me on ${next.name} for my "${track.fields.goal}" track for 10 minutes. One sharp question at a time.`);
  };

  if (model.rows.length === 0) {
    return (
      <WidgetCard title={track.fields.goal}>
        <Quiet>No subskills mapped on this track yet.</Quiet>
      </WidgetCard>
    );
  }

  return (
    <div className="arrive @container flex flex-col gap-3">
      <Card variant="raised" padding="none" clip>
        <div className="overflow-x-auto scrollbar-quiet">
          <table aria-label={`${track.fields.goal} recall`} className="w-full border-collapse text-body-sm">
            <thead>
              <tr className="bg-rail text-ink-3">
                <th scope="col" className="h-10.5 px-4 text-start text-body-sm @max-widget-three:px-3">
                  <span className="inline-flex items-center gap-2">
                    <LearnIcon size={16} aria-hidden="true" />
                    Topic
                  </span>
                </th>
                <th scope="col" className="h-10.5 px-4 text-start text-body-sm @max-widget-three:px-3">
                  <span className="inline-flex items-center gap-2">
                    <ChartColumnIcon size={16} aria-hidden="true" />
                    Recall
                  </span>
                </th>
                <th scope="col" className="h-10.5 px-4 text-start text-body-sm @max-widget-three:px-3 @max-widget-three:hidden">
                  <span className="inline-flex items-center gap-2">
                    <CalendarIcon size={16} aria-hidden="true" />
                    Next practice
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {model.rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => {
                    openSubskill(row.id);
                  }}
                  className="cursor-pointer border-t border-line hover-fine:bg-rail"
                >
                  <td className="h-11.5 px-4 py-1.5 text-start @max-widget-three:px-3">
                    <Button
                      variant="text"
                      size="xs"
                      onClick={(event) => {
                        event.stopPropagation();
                        openSubskill(row.id);
                      }}
                      className="-ms-2.5 h-auto"
                    >
                      <span className="block py-1 text-start text-section text-pretty whitespace-normal text-ink">{row.name}</span>
                    </Button>
                  </td>
                  <td className="h-11.5 px-4 py-1.5 text-start @max-widget-three:px-3">
                    {row.recall === null ? (
                      <span className="whitespace-nowrap text-ink-3">No attempts</span>
                    ) : (
                      <ScoreMeter value={row.recall} label={`${row.name} recall`} />
                    )}
                  </td>
                  <td className={cn("h-11.5 px-4 text-start whitespace-nowrap tabular-nums @max-widget-three:hidden", row.due ? "text-attention-text" : "text-ink-3")}>
                    {row.nextPractice}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {next ? (
        <div>
          <Button variant="primary" size="sm" onClick={startDrill}>
            Start 10 minutes
          </Button>
        </div>
      ) : null}
    </div>
  );
}
