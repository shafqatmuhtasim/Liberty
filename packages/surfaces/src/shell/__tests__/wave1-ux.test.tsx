import { TooltipProvider } from "@liberty/ds";
import type { StreamRef, ThreadId } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ComposerQuota } from "../composer-quota";
import { LiberRoom } from "../liber-room";
import { Sidebar } from "../sidebar";
import {
  AGY_FALLBACK_MODELS,
  effectiveEffortFor,
  effortOptionsForModel,
  formatResetIn,
  quotaGroupForModel,
  quotaWindowsOf,
} from "../settings-api";
import type { AgyQuotaGroup, PublicLibertySettings } from "../settings-api";

const state = vi.hoisted(() => ({
  collapsed: true,
  innerSidebarOpen: true,
  stream: { stream: "companion" } as StreamRef,
  name: "Main chat",
  settings: null as PublicLibertySettings | null,
  usage: {} as Readonly<Record<string, readonly AgyQuotaGroup[] | null>>,
}));

vi.mock("../context", async (original) => ({
  ...(await original<typeof import("../context")>()),
  useShell: () => ({
    room: "liber",
    spaceId: null,
    stream: state.stream,
    focus: { panel: null },
    temporary: false,
    effectiveSidebarCollapsed: state.collapsed,
    innerSidebarOpen: state.innerSidebarOpen,
    toggleSidebar: () => undefined,
    toggleInnerSidebar: () => undefined,
    collapseLiber: () => undefined,
    openSettings: () => undefined,
    closePanel: () => undefined,
    openPanel: () => undefined,
    openThread: () => undefined,
    go: () => undefined,
    goSpace: () => undefined,
    setSpotlight: () => undefined,
    setDrawer: () => undefined,
    ask: () => undefined,
  }),
}));

vi.mock("../settings-api", async (original) => ({
  ...(await original<typeof import("../settings-api")>()),
  useLibertySettings: () => ({ settings: state.settings, loading: false, saving: false, error: null, reload: async () => undefined, update: async () => state.settings! }),
  useAgyUsage: () => ({ usage: state.usage, loading: false, reload: async () => undefined }),
}));

vi.mock("../split-context", () => ({
  useOptionalSplit: () => ({ tabs: [], activeKey: null, closeAllSplitTabs: () => undefined }),
}));

vi.mock("../conversation", () => ({
  streamKey: (s: StreamRef) => (s.stream === "companion" ? "companion" : s.stream === "space" ? `space:${s.spaceId}` : `thread:${s.threadId}`),
  useConversation: () => ({
    stream: state.stream,
    messages: [],
    activeTurn: { running: false, steps: [], streamingText: "" },
    taint: "clean",
    plan: false,
    picking: false,
    selected: new Set(),
    draft: [],
    editorRef: { current: null },
    compose: { chips: [], files: [], removeChip: () => undefined, removeFile: () => undefined, addFiles: () => undefined, clear: () => undefined },
    turns: { thoughts: [], messageOutcomes: new Map(), pendingOutcomes: [], failure: null, stop: () => undefined, retry: () => undefined, dismissFailure: () => undefined, start: () => undefined, tryAgain: () => undefined },
  }),
  useConversationName: () => state.name,
  ConversationBody: () => null,
  ConversationFooter: () => null,
}));

vi.mock("../conversation-layout", () => ({ ConversationLayout: () => null }));
vi.mock("../conversation-menu", () => ({ ConversationActions: () => null }));
vi.mock("../thread-nav", () => ({ ChatsGroup: () => null }));

vi.mock("@liberty/client", async (original) => ({
  ...(await original<typeof import("@liberty/client")>()),
  useLiberty: () => ({ patchThread: async () => undefined, createThread: async () => ({ key: "thread:x" }) }),
  useLockdownStatus: () => "pc_offline",
  useThreads: () => [
    {
      key: "thread:chat-1",
      stream: { stream: "thread", threadId: "chat-1" as ThreadId, spaceId: null },
      kind: "thread",
      spaceId: null,
      origin: "new",
      parentKey: null,
      originLedgerId: null,
      title: "Launch Plan",
      pinned: false,
      archived: false,
      createdAt: "2026-12-14T00:00:00Z",
      lastAt: "2026-12-14T00:00:00Z",
      unread: 0,
      firstUnread: null,
    },
  ],
  useItems: () => [],
  useCards: () => [],
  useSyncStatus: () => ({ state: "synced" }),
}));

const GROUPS: readonly AgyQuotaGroup[] = [
  {
    name: "Gemini Models",
    models: ["Gemini 4 Neon", "Gemini 4 Carbon"],
    buckets: [
      { id: "gemini-5h", window: "5h", remaining: 0.88, resetsAt: "2099-01-01T02:15:00Z" },
      { id: "gemini-weekly", window: "weekly", remaining: 0.42, resetsAt: "2099-01-05T06:00:00Z" },
    ],
  },
  {
    name: "Claude and GPT models",
    models: ["Claude Opus 5.5", "Claude Sonnet 5.5"],
    buckets: [
      { id: "claude-5h", window: "5h", remaining: 1, resetsAt: null },
      { id: "claude-weekly", window: "weekly", remaining: 0.95, resetsAt: null },
    ],
  },
];

function makeSettings(over: Partial<PublicLibertySettings["ai"]> = {}): PublicLibertySettings {
  return {
    ai: {
      provider: "agy_acp",
      agyAcp: {
        enabled: true,
        geminiDir: ".liberty-acp",
        model: "gemini-4-neon",
        thoughtLevel: "xhigh",
      },
      anthropic: { model: "claude-sonnet-4-20250514", hasApiKey: false, apiKeyPreview: "" },
      gemini: { model: "gemini-2.5-pro", hasApiKey: false, apiKeyPreview: "" },
      openaiCompatible: { url: "https://api.openai.com/v1", model: "gpt-4.1", hasApiKey: false, apiKeyPreview: "" },
      openrouter: { titleModel: "openrouter/free", hasApiKey: false, apiKeyPreview: "" },
      ...over,
    },
    persona: {
      preset: "cofounder",
      tone: "",
      rules: "",
      userProfile: "",
      autoMemory: true,
      roomInstructions: { today: "", space: "", learn: "", inbox: "", lockdown: "" },
    },
    environment: {
      agyInstalled: true,
      agyBin: "/usr/bin/agy",
      agyAuthReady: true,
      agyModels: AGY_FALLBACK_MODELS,
      activeBackends: ["agy acp (.liberty-acp)"],
    },
  };
}

describe("Wave 1 UX helpers and surfaces", () => {
  beforeEach(() => {
    state.collapsed = true;
    state.innerSidebarOpen = true;
    state.stream = { stream: "companion" };
    state.name = "Main chat";
    state.settings = makeSettings();
    state.usage = { ".liberty-acp": GROUPS };
  });

  it("resolves dynamic per-model ACP effort options and clamps unsupported levels", () => {
    const neonOpts = effortOptionsForModel(AGY_FALLBACK_MODELS, "gemini-4-neon");
    expect(neonOpts.map((o) => o.label)).toEqual(["Low", "Medium", "High", "Extra"]);
    expect(effectiveEffortFor(AGY_FALLBACK_MODELS, "gemini-4-neon", "xhigh")).toBe("xhigh");

    const sonnetOpts = effortOptionsForModel(AGY_FALLBACK_MODELS, "claude-sonnet-5-5");
    expect(sonnetOpts.map((o) => o.label)).toEqual(["Low", "Medium", "High"]);
    expect(effectiveEffortFor(AGY_FALLBACK_MODELS, "claude-sonnet-5-5", "xhigh")).toBe("high");

    expect(effortOptionsForModel(AGY_FALLBACK_MODELS, "gemini-pro-orchestrator-neon")).toEqual([]);
    expect(effectiveEffortFor(AGY_FALLBACK_MODELS, "gemini-pro-orchestrator-neon", "high")).toBe("");
  });

  it("matches quota pools, splits 5h/weekly windows, formats reset countdowns, and renders ComposerQuota", () => {
    const gem = quotaGroupForModel(GROUPS, "gemini-4-neon");
    const claude = quotaGroupForModel(GROUPS, "claude-sonnet-5-5");
    expect(gem?.name).toBe("Gemini Models");
    expect(claude?.name).toBe("Claude and GPT models");

    const wins = quotaWindowsOf(gem);
    expect(wins.fiveHour?.remaining).toBe(0.88);
    expect(wins.weekly?.remaining).toBe(0.42);

    const base = Date.parse("2026-12-14T00:00:00Z");
    expect(formatResetIn("2026-12-13T23:59:00Z", base)).toBe("now");
    expect(formatResetIn("2026-12-14T00:00:30Z", base)).toBe("<1m");
    expect(formatResetIn("2026-12-14T00:42:00Z", base)).toBe("42m");
    expect(formatResetIn("2026-12-14T02:15:00Z", base)).toBe("2h 15m");
    expect(formatResetIn("2026-12-18T06:00:00Z", base)).toBe("4d 6h");

    const html = renderToStaticMarkup(<ComposerQuota />);
    expect(html).toContain("5h 88%");
    expect(html).toContain("Weekly 42%");

    state.settings = makeSettings({ provider: "anthropic" });
    expect(renderToStaticMarkup(<ComposerQuota />)).toBe("");
  });

  it("keeps both sidebar layers mounted with inert on the hidden layer and exposes 1-click Expand sidebar", () => {
    state.collapsed = true;
    const collapsedHtml = renderToStaticMarkup(
      <TooltipProvider>
        <Sidebar presence="resting" />
      </TooltipProvider>,
    );
    expect(collapsedHtml).toContain("Expand sidebar");
    expect(collapsedHtml).toContain("Collapse sidebar");
    expect(collapsedHtml).toContain("inert");

    state.collapsed = false;
    const expandedHtml = renderToStaticMarkup(
      <TooltipProvider>
        <Sidebar presence="resting" />
      </TooltipProvider>,
    );
    expect(expandedHtml).toContain("Collapse sidebar");
    expect(expandedHtml).toContain("Expand sidebar");
    expect(expandedHtml).toContain("inert");
  });

  it("renders desktop Liber sidebar toggle, smooth NavColumn glide, and click-to-rename title only for thread streams", () => {
    state.innerSidebarOpen = false;
    state.stream = { stream: "thread", threadId: "chat-1" as ThreadId, spaceId: null };
    state.name = "Launch Plan";

    const threadHtml = renderToStaticMarkup(
      <TooltipProvider>
        <LiberRoom />
      </TooltipProvider>,
    );
    expect(threadHtml).toContain("Show chats sidebar");
    expect(threadHtml).toContain("w-0");
    expect(threadHtml).toContain('aria-label="Rename Launch Plan"');

    state.innerSidebarOpen = true;
    state.stream = { stream: "companion" };
    state.name = "Main chat";
    const mainHtml = renderToStaticMarkup(
      <TooltipProvider>
        <LiberRoom />
      </TooltipProvider>,
    );
    expect(mainHtml).toContain("Hide chats sidebar");
    expect(mainHtml).not.toContain('aria-label="Rename Main chat"');
  });
});
