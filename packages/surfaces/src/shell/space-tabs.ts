export type CustomSpaceTabKind = "page" | "board" | "links" | "checklist";

export interface CustomSpaceTab {
  readonly id: string;
  readonly label: string;
  readonly kind: CustomSpaceTabKind;
  readonly content: string;
  readonly items?: readonly { readonly id: string; readonly text: string; readonly done: boolean }[];
}

export interface SpaceBodyState {
  readonly brief: string;
  readonly customTabs: readonly CustomSpaceTab[];
}

const FENCE_START = "\n<!-- liberty-tabs:v1\n";
const FENCE_END = "\n-->";

/** Reads a Space's persisted brief and custom tabs cleanly from `space.body` without breaking older plain-text bodies. */
export function parseSpaceBody(rawBody: string): SpaceBodyState {
  const start = rawBody.indexOf(FENCE_START);
  if (start === -1) return { brief: rawBody.trim(), customTabs: [] };
  const end = rawBody.indexOf(FENCE_END, start + FENCE_START.length);
  if (end === -1) return { brief: rawBody.trim(), customTabs: [] };
  const brief = rawBody.slice(0, start).trim();
  const rawJson = rawBody.slice(start + FENCE_START.length, end).trim();
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return { brief, customTabs: [] };
    const customTabs: CustomSpaceTab[] = parsed
      .filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
      .filter((entry) => typeof entry["id"] === "string" && typeof entry["label"] === "string")
      .map((entry) => ({
        id: String(entry["id"]),
        label: String(entry["label"]),
        kind:
          entry["kind"] === "board" || entry["kind"] === "links" || entry["kind"] === "checklist"
            ? entry["kind"]
            : "page",
        content: typeof entry["content"] === "string" ? entry["content"] : "",
        ...(Array.isArray(entry["items"])
          ? {
              items: entry["items"]
                .filter((i): i is Record<string, unknown> => typeof i === "object" && i !== null && typeof i["text"] === "string")
                .map((i, idx) => ({
                  id: typeof i["id"] === "string" ? i["id"] : `item-${String(idx)}`,
                  text: String(i["text"]),
                  done: i["done"] === true,
                })),
            }
          : {}),
      }));
    return { brief, customTabs };
  } catch {
    return { brief, customTabs: [] };
  }
}

/** Serializes a Space's brief + custom tabs back into `space.body` for durable Postgres + IndexedDB sync. */
export function serializeSpaceBody(state: SpaceBodyState): string {
  const brief = state.brief.trim();
  if (state.customTabs.length === 0) return brief;
  return `${brief}${FENCE_START}${JSON.stringify(state.customTabs)}${FENCE_END}`;
}
