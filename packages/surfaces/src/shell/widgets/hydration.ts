import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import type { AnyItem, CoreBlock, CoreBlockName, CoreKindName, Item, ItemId, ItemReader, SpaceId, SyncStatus } from "@liberty/domain";
import { CORE_BLOCKS } from "@liberty/domain";
import { useMemo, useSyncExternalStore } from "react";

export type BlockOf<N extends CoreBlockName> = Extract<CoreBlock, { readonly type: N }>;

export const BLOCK_NAME: Readonly<Record<CoreBlockName, string>> = {
  day_timeline: "Your day",
  priority_stack: "Priorities",
  task_board: "Tasks",
  task_list: "Tasks",
  space_overview: "Space",
  check_in_card: "Check-in",
  day_brief: "Today at a glance",
  roadmap: "Roadmap",
  decision: "Decision",
  people_notes: "People and notes",
  habit_rhythm: "Habit",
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
  action_choices: "Choose one",
  lockdown_card: "Lockdown",
  mirror_ref: "From your inbox",
  draft_reply: "Draft reply",
};

const subscribeNoop = () => () => undefined;
const SYNC_OFFLINE: SyncStatus = { link: "offline", unsent: 0, at: -1 as SyncStatus["at"] };

/** Safe Liberty store accessor that returns null outside `<LibertyProvider>`. */
export function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

/** Reads live replica items for `kind` (or empty array outside `<LibertyProvider>`). */
export function useOptionalItems<K extends CoreKindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[] {
  const store = useOptionalLiberty();
  const empty = useMemo<readonly Item<K>[]>(() => [], []);
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && typeof store.list === "function" ? store.list(kind, spaceId) : empty),
    () => (store && typeof store.list === "function" ? store.list(kind, spaceId) : empty),
  );
}

/** Reads a single live replica item by ID (or undefined outside `<LibertyProvider>`). */
export function useOptionalItem<K extends CoreKindName>(id: ItemId<K> | null): Item<K> | undefined {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && id && typeof store.get === "function" ? store.get(id) : undefined),
    () => (store && id && typeof store.get === "function" ? store.get(id) : undefined),
  );
}

export function useOptionalSyncStatus(): SyncStatus {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && typeof store.status === "function" ? store.status() : SYNC_OFFLINE),
    () => (store && typeof store.status === "function" ? store.status() : SYNC_OFFLINE),
  );
}

/** Bound blocks read the live replica. `at` re-reads on every change, and nothing shows before the first sync. */
export function hydrateBlock(block: CoreBlock, read: ItemReader, at: SyncStatus): readonly AnyItem[] {
  const spec = CORE_BLOCKS[block.type];
  if (!("select" in spec) || at.at < 0) return [];
  return (spec.select as (params: unknown, r: ItemReader) => readonly AnyItem[])(block.params, read);
}

/** React hook hydrating a bound `CoreBlock` against the live replica. */
export function useHydratedBlock(block: CoreBlock): readonly AnyItem[] {
  const store = useOptionalLiberty();
  const at = useOptionalSyncStatus();
  if (!store) return [];
  return hydrateBlock(block, store, at);
}

/** Filters heterogeneous hydrated items down to a concrete core item kind. */
export const ofKind = <K extends CoreKindName>(items: readonly AnyItem[], kind: K): readonly Item<K>[] =>
  items.filter((item) => item.kind === kind) as unknown as readonly Item<K>[];

export const isOpenTask = (task: Item<"task">): boolean => task.fields.state === "todo" || task.fields.state === "doing";

const STATE_RANK: Readonly<Record<Item<"task">["fields"]["state"], number>> = { doing: 0, todo: 1, done: 2, dropped: 3 };

/** Doing first, then to do, then done. */
export const byFocus = (a: Item<"task">, b: Item<"task">): number => STATE_RANK[a.fields.state] - STATE_RANK[b.fields.state];

export function excerpt(markdown: string, max: number): string {
  const plain = markdown
    .replace(/[#>*_`~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

export const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
