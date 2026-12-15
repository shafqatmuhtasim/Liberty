import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Conversation } from "../conversation";
import { ConversationBody, ConversationFooter } from "../conversation";

vi.mock("@liberty/client", async (original) => ({
  ...(await original<typeof import("@liberty/client")>()),
  useLiberty: () => ({ thread: () => undefined }),
}));

vi.mock("../context", async (original) => ({
  ...(await original<typeof import("../context")>()),
  useShell: () => ({
    temporary: false,
    temporaryChat: { state: { running: false } },
    openThread: () => undefined,
    jump: null,
    clearJump: () => undefined,
    draftPrefill: null,
    consumeDraftPrefill: () => undefined,
  }),
}));

vi.mock("../operator-slots", () => ({
  useOperatorSlots: () => ({
    Feed: () => null,
    DecisionFeed: () => null,
  }),
}));

vi.mock("../composer-context", () => ({
  ComposerContext: () => null,
}));

vi.mock("../composer-mentions", () => ({
  useComposerMentions: () => ({
    menuElement: null,
    listboxId: undefined,
    activeOptionId: undefined,
    onEditorKeyDown: () => undefined,
    artifactKinds: new Map(),
  }),
}));

vi.mock("../composer-plus", () => ({
  ModeChip: () => null,
  PlusMenu: () => null,
}));

vi.mock("../model-picker", () => ({
  ModelPicker: () => null,
}));

vi.mock("../composer-quota", () => ({
  ComposerQuota: () => null,
}));

function makeConversation(): Conversation {
  return {
    stream: { stream: "companion" },
    key: "companion",
    channel: {
      steer: vi.fn(async () => undefined),
      reconnect: vi.fn(async function* () {}),
    } as never,
    messages: [],
    visible: [],
    hiddenCount: 0,
    hiddenBefore: null,
    setHiddenBefore: () => undefined,
    activeTurn: {
      running: true,
      runId: "run-123",
      steps: [{ id: "step-1", label: "Delegating to 2 helpers", status: "running" }],
      streamingText: "",
      workers: [
        { workerId: "w-1", label: "Pricing researcher", status: "done", detail: "Found 3 tiers" },
        { workerId: "w-2", label: "Docs reviewer", status: "running", detail: "Checking API" },
      ],
    },
    taint: "clean",
    turns: {
      thoughts: new Map(),
      messageOutcomes: new Map(),
      pendingOutcomes: [],
      failure: null,
      send: vi.fn(async () => undefined),
      start: vi.fn(async () => undefined),
      steer: vi.fn(async () => true),
      reconnect: vi.fn(async () => undefined),
      stop: vi.fn(),
      tryAgain: vi.fn(async () => ({ status: "unavailable" as const })),
      retry: vi.fn(async () => undefined),
      dismissFailure: () => undefined,
      clear: () => undefined,
    },
    proposals: [],
    thread: undefined,
    anchorId: null,
    plan: false,
    setPlan: () => undefined,
    picking: null,
    setPicking: () => undefined,
    compose: {
      files: [],
      add: vi.fn(async () => undefined),
    } as never,
    send: () => undefined,
    sendComposed: () => undefined,
    prefill: () => undefined,
    historyReady: true,
    isEmptyChat: false,
    draft: [],
    setDraft: () => undefined,
    editorRef: { current: null },
    focusPending: false,
    requestFocus: () => undefined,
    clearFocus: () => undefined,
  };
}

describe("Live Run UI (workers and mid-turn steering)", () => {
  it("renders active parallel helper progress inside LiveTurn and the steer bar in ChatComposer", () => {
    const convo = makeConversation();
    const bodyHtml = renderToStaticMarkup(<ConversationBody convo={convo} openSettings={() => undefined} />);
    expect(bodyHtml).toContain("Parallel helpers · 1/2");
    expect(bodyHtml).toContain("Pricing researcher");
    expect(bodyHtml).toContain("Found 3 tiers");
    expect(bodyHtml).toContain("Docs reviewer");

    const footerHtml = renderToStaticMarkup(<ConversationFooter convo={convo} locked={false} />);
    expect(footerHtml).toContain('aria-label="Steer running turn"');
    expect(footerHtml).toContain("Nudge Liber while it’s working…");
    expect(footerHtml).toContain("Nudge");
  });
});
