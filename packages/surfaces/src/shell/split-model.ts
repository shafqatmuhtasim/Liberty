import type { ItemId, LedgerId, SpaceId, SubskillId } from "@liberty/domain";

/** Any entity or trace that can open in the Liber Split View tab strip. */
export type SplitTarget =
  | { readonly kind: "artifact"; readonly id: string; readonly sourceIndex?: number }
  | { readonly kind: "browser"; readonly id: string }
  | { readonly kind: "job"; readonly id: string }
  | { readonly kind: "run"; readonly id: LedgerId; readonly streamKey: string }
  | { readonly kind: "space"; readonly id: SpaceId; readonly eventId?: ItemId<"event"> }
  | { readonly kind: "track"; readonly id: ItemId<"skill_track">; readonly subskillId?: SubskillId }
  | { readonly kind: "skill"; readonly id: string; readonly source: "installed" | "catalog" };

/** Split targets rendered by the operator surface (`liber/`) rather than the shell. */
export type OperatorSplitTarget = Extract<SplitTarget, { readonly kind: "artifact" | "job" | "skill" }>;

/** One open tab in Split View. */
export interface SplitTab {
  readonly key: string;
  readonly target: SplitTarget;
  readonly title: string;
}

/** Ordered list of open Split View tabs and the currently active tab key. */
export interface SplitState {
  readonly tabs: readonly SplitTab[];
  readonly activeKey: string | null;
}

export const EMPTY_SPLIT: SplitState = { tabs: [], activeKey: null };

/** Canonical deduplication key for a split tab target. */
export function splitTabKey(target: SplitTarget): string {
  switch (target.kind) {
    case "artifact":
      return `artifact:${target.id}`;
    case "browser":
      return `browser:${target.id}`;
    case "job":
      return `job:${target.id}`;
    case "run":
      return `run:${target.streamKey}:${target.id}`;
    case "space":
      return `space:${target.id}`;
    case "track":
      return `track:${target.id}`;
    case "skill":
      return `skill:${target.source}:${target.id}`;
  }
}

/** Type guard distinguishing operator-owned split targets from shell-owned ones. */
export function isOperatorSplitTarget(target: SplitTarget): target is OperatorSplitTarget {
  return target.kind === "artifact" || target.kind === "job" || target.kind === "skill";
}

/**
 * Opens or focuses a split tab without duplicating existing entries for the same `splitTabKey`.
 * When the tab already exists, updates its target focus payload and title in place and activates it.
 */
export function openTab(state: SplitState, target: SplitTarget, title: string): SplitState {
  const key = splitTabKey(target);
  const existingIndex = state.tabs.findIndex((tab) => tab.key === key);
  if (existingIndex >= 0) {
    const tabs = state.tabs.map((tab, index) => (index === existingIndex ? { key, target, title } : tab));
    return { tabs, activeKey: key };
  }
  return { tabs: [...state.tabs, { key, target, title }], activeKey: key };
}

/** Activates an already-open split tab by key; unknown keys leave state unchanged. */
export function activateTab(state: SplitState, key: string): SplitState {
  if (state.activeKey === key) return state;
  if (!state.tabs.some((tab) => tab.key === key)) return state;
  return { ...state, activeKey: key };
}

/**
 * Closes a split tab by key. Closing the active tab activates its previous neighbor, or the next
 * remaining tab when closing the first tab, or `null` when no tabs remain.
 */
export function closeTab(state: SplitState, key: string): SplitState {
  const index = state.tabs.findIndex((tab) => tab.key === key);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.key !== key);
  if (tabs.length === 0) return EMPTY_SPLIT;
  if (state.activeKey !== key) return { tabs, activeKey: state.activeKey };
  const neighbor = tabs[Math.max(0, index - 1)] ?? null;
  return { tabs, activeKey: neighbor ? neighbor.key : null };
}

/** Closes every split tab and returns an empty split state. */
export function closeAllTabs(): SplitState {
  return EMPTY_SPLIT;
}
