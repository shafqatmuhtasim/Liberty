import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import type { Item } from "@liberty/domain";
import { useSyncExternalStore } from "react";
import { CONNECTOR_NAME } from "../../shell/system";
import type { SystemStatus } from "../../shell/system";
import { catalogById } from "./catalog";
import type { CatalogSkill } from "./catalog";
import { scopeSummary } from "./model";
import type { Skill, SkillDraft } from "./model";

export type SkillAttribution =
  | { readonly kind: "space"; readonly space: Item<"space">; readonly label: string }
  | { readonly kind: "connector"; readonly connector: "gmail" | "gcal"; readonly label: string }
  | { readonly kind: "area"; readonly label: string };

const EMPTY_SPACES: readonly Item<"space">[] = [];
const subscribeNoop = () => () => undefined;

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

/** Reads live Spaces safely even when rendered standalone in unit tests without `<LibertyProvider>`. */
export function useLiveSpaces(): readonly Item<"space">[] {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && typeof store.list === "function" ? store.list("space") : EMPTY_SPACES),
    () => (store && typeof store.list === "function" ? store.list("space") : EMPTY_SPACES),
  );
}

/** Extracts live connector ids from `/api/v1/system` status. */
export function liveConnectorIds(status: SystemStatus | null): ReadonlySet<string> {
  if (!status) return new Set();
  return new Set(status.connectors.filter((c) => c.mode === "live").map((c) => c.id));
}

/** Matches a preferred space name case-insensitively across live Spaces only when the match is unambiguous. */
export function matchPreferredSpace(preferredSpace: string | undefined, spaces: readonly Item<"space">[]): Item<"space"> | null {
  if (!preferredSpace) return null;
  const target = preferredSpace.trim().toLowerCase();
  if (!target) return null;
  const matches = spaces.filter((s) => s.lifecycle === "live" && s.fields.name.trim().toLowerCase() === target);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** Builds a real scoped `SkillDraft` for a ready-made catalog skill without guessing missing Spaces. */
export function buildCatalogDraft(
  entry: CatalogSkill,
  spaces: readonly Item<"space">[],
  _liveConnectors: ReadonlySet<string>,
): SkillDraft {
  const space = matchPreferredSpace(entry.preferredSpace, spaces);
  return {
    kind: "workflow",
    title: entry.title,
    summary: entry.summary,
    instructions: entry.instructions,
    templates: [],
    examples: [],
    scope: {
      global: false,
      streams: [],
      spaceIds: space ? [space.id] : [],
      topics: [...entry.topics],
    },
  };
}

/** Honest card/detail footer attribution for a ready-made catalog entry. */
export function resolveCatalogAttribution(
  entry: CatalogSkill,
  spaces: readonly Item<"space">[],
  liveConnectors: ReadonlySet<string>,
): SkillAttribution {
  const space = matchPreferredSpace(entry.preferredSpace, spaces);
  if (space) return { kind: "space", space, label: space.fields.name };
  if (entry.connector && liveConnectors.has(entry.connector)) {
    return { kind: "connector", connector: entry.connector, label: CONNECTOR_NAME[entry.connector] ?? entry.connector };
  }
  return { kind: "area", label: entry.area };
}

/** Honest card/detail footer attribution for an installed skill. */
export function resolveSkillAttribution(
  skill: Skill,
  spaces: readonly Item<"space">[],
  liveConnectors: ReadonlySet<string>,
): SkillAttribution {
  if (skill.scope.spaceIds.length > 0) {
    const matched = skill.scope.spaceIds
      .map((id) => spaces.find((s) => s.id === id && s.lifecycle === "live"))
      .filter((s): s is Item<"space"> => s !== undefined);
    const first = matched[0];
    if (first) {
      return {
        kind: "space",
        space: first,
        label: matched.length === 1 ? first.fields.name : `${String(matched.length)} spaces`,
      };
    }
  }
  const catalog = catalogById(skill.catalogId);
  if (catalog) {
    if (catalog.connector && liveConnectors.has(catalog.connector)) {
      return { kind: "connector", connector: catalog.connector, label: CONNECTOR_NAME[catalog.connector] ?? catalog.connector };
    }
    return { kind: "area", label: skill.scope.global ? "Everywhere" : catalog.area };
  }
  const where = scopeSummary(skill.scope);
  return { kind: "area", label: where.charAt(0).toUpperCase() + where.slice(1) };
}
