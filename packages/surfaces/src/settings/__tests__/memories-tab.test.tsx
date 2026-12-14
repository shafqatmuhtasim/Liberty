import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyOp, IsoDate, Item, ItemId, ItemVersion, KindName, MemoryCategory } from "@liberty/domain";
import { MEMORY_CATEGORY_LABEL } from "@liberty/domain";
import { MemoriesTab, memoryTopic, toMemoryTitle } from "../memories-tab";
import type { PublicLibertySettings } from "../../shell/settings-api";

const state = vi.hoisted(() => ({
  memories: [] as Item<"memory">[],
  notes: [] as Item<"note">[],
  buttons: [] as { readonly label: string; readonly onClick?: () => void }[],
  commits: [] as { readonly done: string; readonly ops: readonly AnyOp[] }[],
  resolvedReviews: [] as { readonly id: ItemId; readonly choice: "keep" | "delete" }[],
}));

vi.mock(import("@liberty/client"), async (original) => ({
  ...(await original()),
  useItems: (<K extends KindName>(kind: K) => {
    if (kind === "memory") return state.memories as unknown as Item<K>[];
    if (kind === "note") return state.notes as unknown as Item<K>[];
    return [] as Item<K>[];
  }) as typeof import("@liberty/client").useItems,
  useLiberty: () =>
    ({
      resolveReview: async (id: ItemId, choice: "keep" | "delete") => {
        state.resolvedReviews.push({ id, choice });
      },
    }) as never,
}));

vi.mock(import("@liberty/ds"), async (original) => {
  const ds = await original();
  const labelOf = (node: ReactNode): string => {
    if (typeof node === "string") return node;
    if (typeof node === "number") return String(node);
    return Array.isArray(node) ? node.map(labelOf).join("") : "";
  };
  return {
    ...ds,
    Button: (props: Parameters<typeof ds.Button>[0]) => {
      const label = props["aria-label"] ?? labelOf(props.children);
      state.buttons.push({ label, onClick: props.onClick as (() => void) | undefined });
      return <ds.Button {...props} />;
    },
    ChipButton: (props: Parameters<typeof ds.ChipButton>[0]) => {
      const label = props["aria-label"] ?? labelOf(props.children);
      state.buttons.push({ label, onClick: props.onClick as (() => void) | undefined });
      return <ds.ChipButton {...props} />;
    },
  };
});

vi.mock(import("../../shell/actions"), async (original) => ({
  ...(await original()),
  useCommit: () => (done: string, ...ops: readonly AnyOp[]) => {
    state.commits.push({ done, ops });
    return Promise.resolve({ kind: "committed" } as never);
  },
}));

vi.mock(import("../../shell/context"), async (original) => ({
  ...(await original()),
  useShell: () => ({ ask: vi.fn() }) as never,
}));

function makeMemory(
  id: string,
  topic: string,
  body: string,
  opts: { category?: MemoryCategory; pinned?: boolean; supersededBy?: ItemId<"memory"> | null; needsReview?: boolean } = {},
): Item<"memory"> {
  return {
    id: id as ItemId<"memory">,
    kind: "memory",
    spaceId: null,
    version: 1 as ItemVersion,
    lifecycle: "live",
    needsReview: opts.needsReview ?? false,
    fields: {
      topic,
      category: opts.category ?? "project",
      pinned: opts.pinned ?? false,
      confidence: "stated",
      validFrom: "2026-12-14" as IsoDate,
      supersededBy: opts.supersededBy ?? null,
    },
    body,
    labels: {},
  } as unknown as Item<"memory">;
}

function makeLegacyNote(id: string, title: string, body: string): Item<"note"> {
  return {
    id: id as ItemId<"note">,
    kind: "note",
    spaceId: null,
    version: 1 as ItemVersion,
    lifecycle: "live",
    needsReview: false,
    fields: { title },
    body,
    labels: {},
  } as unknown as Item<"note">;
}

const SETTINGS: PublicLibertySettings = {
  notifications: { showSensitivePreviews: false },
  search: { searxngUrl: "", tavilyApiKey: "", serperApiKey: "", braveApiKey: "", overpassUrl: "" },
  ai: {
    provider: "auto",
    agyAcp: { enabled: true, geminiDir: ".liberty-acp", model: "gemini-4-neon", thoughtLevel: "medium" },
    anthropic: { model: "claude-sonnet-4-20250514", hasApiKey: false, apiKeyPreview: "" },
    gemini: { model: "gemini-2.5-pro", hasApiKey: false, apiKeyPreview: "" },
    openaiCompatible: { url: "", model: "", hasApiKey: false, apiKeyPreview: "" },
  },
  persona: {
    preset: "cofounder",
    tone: "",
    rules: "",
    userProfile: "",
    autoMemory: true,
    roomInstructions: { today: "", space: "", learn: "", inbox: "", lockdown: "" },
  },
  environment: { agyInstalled: false, agyBin: null, agyAuthReady: false, activeBackends: ["local companion"] },
} as PublicLibertySettings;

beforeEach(() => {
  state.memories = [];
  state.notes = [];
  state.buttons = [];
  state.commits = [];
  state.resolvedReviews = [];
});

describe("MemoriesTab (Stage 2 typed memory UI)", () => {
  it("renders live typed memories with categories and Core badge, excludes superseded items, and supports legacy notes", () => {
    const core = makeMemory("mem-core", "Identity", "Builds Liberty Personal OS.", { category: "core", pinned: true });
    const unpinned = makeMemory("mem-proj", "Dental Retainers", "Targeting Manchester clinics.", {
      category: "project",
      pinned: false,
    });
    const superseded = makeMemory("mem-old", "Old Retainer Pitch", "Must not appear.", {
      category: "project",
      pinned: true,
      supersededBy: core.id,
    });
    const legacy = makeLegacyNote("note-1", "Memory · Drinks", "Prefers oat latte.");
    state.memories = [core, unpinned, superseded];
    state.notes = [legacy];

    const html = renderToStaticMarkup(<MemoriesTab settings={SETTINGS} saving={false} update={vi.fn()} />);

    expect(html).toContain("Identity");
    expect(html).toContain(MEMORY_CATEGORY_LABEL.core);
    expect(html).toContain("Core");
    expect(html).toContain("Dental Retainers");
    expect(html).toContain(MEMORY_CATEGORY_LABEL.project);
    expect(html).toContain("Drinks");
    expect(html).not.toContain("Old Retainer Pitch");
    expect(html).not.toContain("Must not appear.");
    expect(memoryTopic("Memory · Pricing")).toBe("Pricing");
    expect(toMemoryTitle("Pricing")).toBe("Memory · Pricing");
  });

  it("toggles pin state and resolves needsReview Keep/Delete actions", () => {
    const reviewItem = makeMemory("mem-rev", "Uncertain Fact", "Derived from forgotten source.", {
      category: "commitment",
      pinned: false,
      needsReview: true,
    });
    state.memories = [reviewItem];

    const html = renderToStaticMarkup(<MemoriesTab settings={SETTINGS} saving={false} update={vi.fn()} />);
    expect(html).toContain("Needs review");

    const pinButton = state.buttons.find((b) => b.label === "Pin");
    expect(pinButton).toBeDefined();
    pinButton!.onClick?.();
    expect(state.commits).toHaveLength(1);
    expect(state.commits[0]!.ops[0]).toMatchObject({ op: "patch", id: "mem-rev", set: { pinned: true } });

    const keepButton = state.buttons.find((b) => b.label === "Keep");
    const deleteButton = state.buttons.find((b) => b.label === "Delete");
    expect(keepButton).toBeDefined();
    expect(deleteButton).toBeDefined();

    keepButton!.onClick?.();
    deleteButton!.onClick?.();
    expect(state.resolvedReviews).toEqual([
      { id: "mem-rev", choice: "keep" },
      { id: "mem-rev", choice: "delete" },
    ]);
  });
});
