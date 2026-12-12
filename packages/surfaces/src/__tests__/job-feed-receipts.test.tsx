/** A finished job's receipt under its reply and the conversation's job feed, as the shell plugs them together. */
import { LibertyProvider } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import type { LedgerId, LedgerMessage } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JobFeed } from "../liber/jobs/job-feed";
import { JobReceipt } from "../liber/jobs/job-receipt";
import { JobsProvider } from "../liber/jobs/runtime";
import { createJobsStore } from "../liber/jobs/store";
import { OTHER, THREAD, fakeClient, job } from "../liber/jobs/__tests__/fixtures";
import { ShellProvider } from "../shell/context";
import { ConversationBody } from "../shell/conversation";
import type { Conversation } from "../shell/conversation";
import { OperatorSlotsProvider } from "../shell/operator-slots";
import type { OperatorSlots } from "../shell/operator-slots";

const NOTHING: readonly never[] = [];
const liberty = {
  subscribe: () => () => undefined,
  list: () => NOTHING,
  threads: () => NOTHING,
  get: () => undefined,
  thread: () => undefined,
  status: () => ({ at: 0 }),
} as unknown as LibertyStore;

const slots = {
  Feed: JobFeed,
  JobReceipt,
  DecisionFeed: () => null,
  DecisionPart: () => null,
  SkillDraftPart: () => null,
} as unknown as OperatorSlots;

const RECENT = new Date(Date.now() - 60_000).toISOString();
const EARLIER = new Date(Date.now() - 5 * 60_000).toISOString();

function message(id: string, principal: "user" | "assistant" = "assistant"): LedgerMessage {
  return { id: id as LedgerId, principal, label: "owner", at: RECENT, parts: [], evidence: [], interrupted: false } as unknown as LedgerMessage;
}

/** A finished research job whose result was written into `ledgerId`. */
function finished(id: string, title: string, ledgerId?: string, over: Parameters<typeof job>[0] = {}) {
  const made = job({ id, status: "done", finishedAt: RECENT, updatedAt: RECENT, result: { title, body: "b" }, ...over });
  return { ...made, result: { ...made.result!, ...(ledgerId ? { ledgerId: ledgerId as LedgerId } : {}) } };
}

/** The conversation body as drawn with these messages on screen and these jobs known. */
function render(visible: readonly LedgerMessage[], jobs: readonly ReturnType<typeof job>[]) {
  const client = fakeClient();
  const store = createJobsStore(client);
  store.open();
  client.follower?.onChanges({ cursor: 1, jobs });
  const convo = {
    stream: THREAD,
    key: "thread:thread-1",
    historyReady: true,
    visible,
    messages: visible,
    hiddenCount: 0,
    proposals: [],
    picking: null,
    taint: "clean",
    thread: undefined,
    anchorId: null,
    activeTurn: { running: false, steps: [], streamingText: "" },
    turns: { pendingOutcomes: [], failure: null, thoughts: new Map(), messageOutcomes: new Map() },
  } as unknown as Conversation;
  const html = renderToStaticMarkup(
    <LibertyProvider store={liberty}>
      <ShellProvider>
        <OperatorSlotsProvider value={slots}>
          <JobsProvider store={store}>
            <ConversationBody convo={convo} openSettings={() => undefined} />
          </JobsProvider>
        </OperatorSlotsProvider>
      </ShellProvider>
    </LibertyProvider>,
  );
  return { html, calls: client.calls.map((call) => call.name) };
}

describe("job feed beside receipts", () => {
  it("leaves a finished job to the receipt under its reply, without marking it seen", () => {
    const { html, calls } = render([message("m-1")], [finished("a", "Sites report", "m-1")]);
    expect(html).toContain('aria-label="View run: research"');
    expect(html).not.toContain("Research ready");
    expect(html).not.toContain('aria-label="Background work"');
    expect(calls).not.toContain("seen");
  });

  it("offers the next unseen job when the newest one already has its receipt", () => {
    const older = { finishedAt: EARLIER, updatedAt: EARLIER };
    const { html } = render([message("m-1")], [finished("a", "Shown above", "m-1"), finished("b", "Still unread", undefined, older)]);
    expect(html).toContain("Research ready");
    expect(html).toContain("Still unread");
    expect(html).not.toContain("Shown above");
  });

  it("keeps the feed row when the receipt's message is not on screen", () => {
    const { html } = render([message("m-2")], [finished("a", "Sites report", "m-1")]);
    expect(html).toContain("Research ready");
  });

  it("keeps the feed row when the message is one that draws no receipt", () => {
    for (const unreceipted of [message("m-1", "user"), message("pending-1")]) {
      const { html } = render([unreceipted], [finished("a", "Sites report", String(unreceipted.id))]);
      expect(html).not.toContain("View run");
      expect(html).toContain("Research ready");
    }
  });

  it("keeps progress and failures, and leaves other conversations out", () => {
    const { html } = render(
      [message("m-1")],
      [
        job({ id: "w", progress: "Reading sources" }),
        finished("f", "Unused", "m-1", { status: "failed" }),
        finished("o", "Elsewhere", undefined, { stream: OTHER }),
      ],
    );
    expect(html).toContain("Reading sources");
    expect(html).toContain('aria-label="Stop research"');
    expect(html).toContain("Research failed");
    expect(html).not.toContain("Elsewhere");
  });
});
