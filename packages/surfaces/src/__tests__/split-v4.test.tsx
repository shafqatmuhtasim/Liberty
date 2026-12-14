import { TooltipProvider } from "@liberty/ds";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LiberRoom } from "../shell/liber-room";
import { OperatorSlotsProvider, useOperatorSlots } from "../shell/operator-slots";
import type { OperatorSlots } from "../shell/operator-slots";
import { SplitPane } from "../shell/split-pane";
import type { SplitController } from "../shell/split-context";
import { EMPTY_SPLIT, openTab } from "../shell/split-model";
import type { SplitState, SplitTarget } from "../shell/split-model";
import { durationWords } from "../shell/split-trace";
import { SplitContent } from "../liber/split-content";

const world = vi.hoisted(() => ({
  split: null as unknown,
  panel: null as string | null,
  convo: {} as Record<string, unknown>,
  items: {} as Record<string, readonly unknown[]>,
}));

vi.mock("../shell/split-context", () => ({ useSplit: () => world.split, useOptionalSplit: () => world.split }));
vi.mock("../shell/context", async (original) => ({
  ...(await original<typeof import("../shell/context")>()),
  useShell: () => ({
    stream: { stream: "companion" },
    focus: { panel: world.panel },
    innerSidebarOpen: true,
    toggleInnerSidebar: () => undefined,
    temporary: false,
    collapseLiber: () => undefined,
    openSettings: () => undefined,
    closePanel: () => undefined,
    openPanel: () => undefined,
    openThread: () => undefined,
    ask: () => undefined,
  }),
}));
vi.mock("../shell/conversation", () => ({
  streamKey: () => "companion",
  useConversation: () => world.convo,
  renderedDecisionIds: () => new Set<string>(),
  useConversationName: () => "Main chat",
  ConversationBody: () => <p>Earlier words</p>,
  ConversationFooter: () => <textarea aria-label="Message" defaultValue="half typed" />,
}));
vi.mock("../shell/conversation-menu", () => ({ ConversationActions: () => null }));
vi.mock("../shell/thread-nav", () => ({ ChatsGroup: () => null }));
vi.mock("@liberty/client", async (original) => ({
  ...(await original<typeof import("@liberty/client")>()),
  useLiberty: () => ({}),
  useLockdownStatus: () => "pc_offline",
  useThreads: () => [],
  useItem: (id: string) => Object.values(world.items).flat().find((item) => (item as { id: string }).id === id),
  useItems: (kind: string) => world.items[kind] ?? [],
}));

function controller(state: SplitState, over: Partial<SplitController> = {}): SplitController {
  return {
    ...state,
    openSplitTab: () => undefined,
    activateSplitTab: () => undefined,
    closeSplitTab: () => undefined,
    closeAllSplitTabs: () => undefined,
    expandSplitTab: () => undefined,
    publishRunTrace: () => undefined,
    getRunTrace: () => undefined,
    recordArtifactMeta: () => undefined,
    getArtifactMeta: () => undefined,
    recordBrowserFrame: () => undefined,
    getBrowserFrame: () => undefined,
    ...over,
  };
}

const open = (...targets: readonly (readonly [SplitTarget, string])[]): SplitState =>
  targets.reduce((state, [target, title]) => openTab(state, target, title), EMPTY_SPLIT);

const slots: OperatorSlots = {
  Panel: () => <p>Tool page</p>,
  useCounts: () => ({}),
  Feed: () => null,
  submitDelegation: () => Promise.resolve(false),
  SplitContent: ({ target }) => <p>{`Content of ${target.id}`}</p>,
  DecisionFeed: () => null,
  DecisionPart: () => null,
  SkillDraftPart: () => null,
  JobReceipt: () => null,
  registerAutoOpenJob: () => undefined,
  Runtime: ({ children }) => <>{children}</>,
};
const withSlots = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <OperatorSlotsProvider value={slots}>{node}</OperatorSlotsProvider>
    </TooltipProvider>,
  );

const two = () =>
  open([{ kind: "artifact", id: "a1" }, "Launch brief"], [{ kind: "job", id: "j1" }, "Price research"]);

beforeEach(() => {
  world.split = controller(EMPTY_SPLIT);
  world.panel = null;
  world.convo = {};
  world.items = {};
});

describe("the Liber room with the side panel", () => {
  it("keeps its own sidebar and a full-width chat when nothing is open", () => {
    const out = withSlots(<LiberRoom />);
    expect(out).toContain('aria-label="Liber navigation"');
    expect(out).not.toContain('aria-label="Side panel"');
    expect(out).not.toContain("liber-split-chat");
  });

  it("centres a chat with nothing in it around the same composer", () => {
    world.convo = { isEmptyChat: true, visible: [], stream: { stream: "companion" } };
    const out = withSlots(<LiberRoom />);
    expect(out).toContain("my-auto");
    expect(out).toContain("half typed");
    expect(out).not.toContain("Earlier words");
  });

  it("folds the sidebar, narrows the chat and keeps the half typed words in place", () => {
    world.split = controller(two());
    const out = withSlots(<LiberRoom />);
    expect(out).not.toContain('aria-label="Liber navigation"');
    expect(out).toContain('aria-label="Side panel"');
    expect(out).toContain("min-liber-split:liber-split-chat max-liber-split:hidden");
    expect(out).toContain("half typed");
  });
});

describe("the side panel", () => {
  it("shows every tab with its own content mounted, and only the active one on screen", () => {
    world.split = controller(two());
    const out = withSlots(<SplitPane />);
    expect(out).toContain('role="tablist"');
    expect(out).toContain("Launch brief");
    expect(out).toContain("Price research");
    expect(out).toContain("Content of a1");
    expect(out).toContain("Content of j1");
    expect(out.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(out.match(/role="tabpanel"[^>]*class="[^"]*\bhidden\b/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Open as a page"');
    expect(out).toContain('aria-label="Close panel"');
  });

  it("reads a run step by step, and says so when the steps are gone", () => {
    const state = open([{ kind: "run", id: "l1" as never, streamKey: "companion" }, "Run"]);
    world.split = controller(state, {
      getRunTrace: () => ({ id: "l1" as never, streamKey: "companion", seconds: 65, steps: [{ label: "Read the brief", status: "done" }, { label: "Search prices", status: "error", detail: "Timed out" }] }),
    });
    const out = withSlots(<SplitPane />);
    expect(out).toContain("Worked for 1m 5s");
    expect(out).toContain("Read the brief");
    expect(out).toContain("Timed out");
    expect(out).toContain("Failed");
    world.split = controller(state);
    expect(withSlots(<SplitPane />)).toContain("no longer kept");
    expect(durationWords(9)).toBe("9s");
  });

  it("opens a Space with its open tasks and its events", () => {
    world.items = {
      space: [{ id: "s1", kind: "space", lifecycle: "live", fields: { name: "Studio", accentHue: 40, icon: null }, body: "" }],
      task: [],
      event: [{ id: "e1", kind: "event", lifecycle: "live", fields: { title: "Review call", start: "2026-12-14T15:00:00Z", minutes: 30, flex: "fixed" }, body: "" }],
    };
    world.split = controller(open([{ kind: "space", id: "s1" as never, eventId: "e1" as never }, "Studio"]));
    const out = withSlots(<SplitPane />);
    expect(out).toContain("Studio");
    expect(out).toContain("Open tasks");
    expect(out).toContain("Review call");
    expect(out).toContain('aria-current="true"');
  });

  it("shows a track as it stands now, with a ten minute drill one press away", () => {
    const graph = { subskills: [{ id: "k1", name: "Open chords" }, { id: "k2", name: "Barre chords" }], edges: [{ from: "k1", to: "k2", encompass: 0 }] };
    world.items = { skill_track: [{ id: "t1", kind: "skill_track", lifecycle: "live", fields: { goal: "Play a full song", graph, phase: "learning" }, body: "" }], attempt: [] };
    world.split = controller(open([{ kind: "track", id: "t1" as never }, "Guitar"]));
    const out = withSlots(<SplitPane />);
    for (const text of ["Play a full song", "Learning · 0% mastery · 0 of 2 held", "Start 10 minutes", "On Open chords", "Ready to learn", "Barre chords", 'aria-label="Recall for Barre chords"']) {
      expect(out).toContain(text);
    }
  });

  it("renders a live browser frame and 1-tap approval bar when an action pauses", () => {
    const state = open([{ kind: "browser", id: "br-live" }, "Checkout"]);
    world.split = controller(state, {
      getBrowserFrame: () => ({
        sessionId: "br-live",
        url: "https://shop.example.org/checkout",
        title: "Checkout",
        imageBase64: "ZmFrZQ==",
        updatedAt: 1,
        approval: {
          approvalId: "app-1",
          action: "click",
          reason: "Form submission requires owner approval",
          url: "https://shop.example.org/checkout",
          targetLabel: "Confirm Order",
          status: "pending",
        },
      }),
    });
    const out = withSlots(<SplitPane />);
    expect(out).toContain("https://shop.example.org/checkout");
    expect(out).toContain("Approval needed");
    expect(out).toContain("Form submission requires owner approval");
    expect(out).toContain("Allow once");
    expect(out).toContain("Deny");
    expect(out).toContain("data:image/jpeg;base64,ZmFrZQ==");
  });
});

describe("what the operator draws in a tab", () => {
  it("leaves room for a skill view and passes it the skill asked for", () => {
    const target = { kind: "skill", id: "writer", source: "installed" } as const;
    const bare = renderToStaticMarkup(<SplitContent target={target} stream={{ stream: "companion" }} />);
    expect(bare).toContain("Skills page");
    const filled = renderToStaticMarkup(<SplitContent target={target} stream={{ stream: "companion" }} SkillSlot={({ id, source }) => <p>{`${source}:${id}`}</p>} />);
    expect(filled).toContain("installed:writer");
  });

  it("uses the slot the app provides", () => {
    function Probe() {
      const { SplitContent: Slot } = useOperatorSlots();
      return <Slot target={{ kind: "job", id: "j9" }} stream={{ stream: "companion" }} />;
    }
    expect(withSlots(<Probe />)).toContain("Content of j9");
  });
});
