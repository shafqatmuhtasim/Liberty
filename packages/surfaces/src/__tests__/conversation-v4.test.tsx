import { LibertyProvider } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DRAFT, draftToWire } from "../shell/chat-draft";
import { ShellProvider } from "../shell/context";
import type { Conversation } from "../shell/conversation";
import { ConversationLayout } from "../shell/conversation-layout";
import { ConnectorNudge, StarterCards, connectorNudge, starterDraft } from "../shell/new-chat";
import type { StarterKind } from "../shell/new-chat";
import type { SystemStatus } from "../shell/system";

const system = (...live: string[]): SystemStatus => ({
  ok: true,
  at: "2026-12-13T09:00:00.000Z",
  liber: { backends: [], quarantined: [] },
  lockdown: { mode: "simulate", guardConnected: false, guardDevice: null, lastReplicaAt: null },
  connectors: live.map((id) => ({ id, mode: "live" }) as SystemStatus["connectors"][number]),
  agents: [],
});

/** The press handlers in an element tree, in order. */
function presses(node: ReactNode): (() => void)[] {
  if (Array.isArray(node)) return node.flatMap(presses);
  if (!isValidElement(node)) return [];
  const { onClick, children } = (node as ReactElement<{ onClick?: () => void; children?: ReactNode }>).props;
  return [...(onClick ? [onClick] : []), ...presses(children)];
}

describe("starters", () => {
  it("hand over one editable draft each and send nothing", () => {
    const started: StarterKind[] = [];
    const onStart = vi.fn((kind: StarterKind) => started.push(kind));
    for (const press of presses(StarterCards({ onStart }))) press();
    expect(started).toEqual(["plan", "find", "research"]);
    expect(draftToWire(starterDraft("find")).text.trimEnd()).toBe("Find the tasks, documents and conversations about");
    expect(starterDraft("research")).toEqual([{ type: "text", text: "/research " }]);
  });

  it("puts a live Space in the plan as an inline mention, or falls back to plain words", () => {
    const wire = draftToWire(starterDraft("plan", { id: "space-1", name: "Zitemaker" }));
    expect(wire.refs).toEqual([expect.objectContaining({ kind: "space", id: "space-1" })]);
    expect(wire.text).toBe("Plan my day around [ref:1] and leave the evening free.");
    expect(draftToWire(starterDraft("plan")).text).toBe("Plan my day around my open priorities and upcoming events.");
  });
});

describe("connector nudge", () => {
  it("shows only once the server has answered and while email or calendar is missing", () => {
    expect(connectorNudge(null)).toBeNull();
    expect(connectorNudge(system("gmail", "gcal"))).toBeNull();
    expect(connectorNudge(system())).toBe("Connect your email and calendar so Liber can plan around them");
    expect(connectorNudge(system("gmail"))).toBe("Connect your calendar so Liber can plan around it");
    expect(connectorNudge(system("gcal"))).toBe("Connect your email so Liber can plan around it");
  });

  it("renders nothing when there is nothing to connect", () => {
    expect(renderToStaticMarkup(<ConnectorNudge system={system("gmail", "gcal")} onConnect={() => undefined} />)).toBe("");
    expect(renderToStaticMarkup(<ConnectorNudge system={system()} onConnect={() => undefined} />)).toContain("Connect");
  });
});

const NOTHING: readonly never[] = [];
const store = {
  subscribe: () => () => undefined,
  list: () => NOTHING,
  threads: () => NOTHING,
  get: () => undefined,
  thread: () => undefined,
  status: () => ({ at: 0 }),
} as unknown as LibertyStore;

const convo = (empty: boolean): Conversation =>
  ({
    stream: { stream: "companion" },
    key: "companion",
    isEmptyChat: empty,
    historyReady: true,
    draft: EMPTY_DRAFT,
    visible: [],
    messages: [],
    hiddenCount: 0,
    proposals: [],
    picking: null,
    plan: false,
    taint: "clean",
    thread: undefined,
    anchorId: null,
    editorRef: { current: null },
    focusPending: false,
    activeTurn: { running: false, steps: [], streamingText: "" },
    turns: { pendingOutcomes: [], failure: null, thoughts: new Map(), messageOutcomes: new Map() },
    compose: { chips: [], files: [], notice: null, removed: false },
  }) as unknown as Conversation;

const layout = (empty: boolean): string =>
  renderToStaticMarkup(
    <LibertyProvider store={store}>
      <ShellProvider>
        <ConversationLayout convo={convo(empty)} openSettings={() => undefined} locked={false} />
      </ShellProvider>
    </LibertyProvider>,
  );

const composers = (html: string): number => html.split('role="textbox"').length - 1;

describe("conversation layout", () => {
  it("centres one composer with the question and starters on a new chat", () => {
    const html = layout(true);
    expect(composers(html)).toBe(1);
    expect(html).toContain("What should we work on?");
    expect(html).toContain("Ways to begin");
    expect(html).toContain("Ask anything. Type / for skills or @ to mention");
  });

  it("docks one composer under a conversation", () => {
    const html = layout(false);
    expect(composers(html)).toBe(1);
    expect(html).toContain('data-placeholder="Ask Liber"');
    expect(html).not.toContain("Tasks, docs and chats");
  });
});
