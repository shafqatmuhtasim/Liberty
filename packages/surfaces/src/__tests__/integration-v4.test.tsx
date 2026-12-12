/** The operator slots, runtimes and saved confirm cards as the shell actually plugs them together. */
import type { LedgerId, LedgerMessage, ReplyPart } from "@liberty/domain";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OperatorRuntime,
  OperatorSplitContent,
  registerAutoOpenJob,
  submitDelegation,
} from "../liber/operator-panel";
import { CitedSourceBanner } from "../liber/split-content";
import { forgetAutoOpenJobs } from "../liber/jobs/job-completions";
import { JobsProvider, setAppJobsStore } from "../liber/jobs/runtime";
import { createJobsStore } from "../liber/jobs/store";
import { THREAD, fakeClient, job } from "../liber/jobs/__tests__/fixtures";
import { OperatorSlotsProvider } from "../shell/operator-slots";
import type { OperatorSlots } from "../shell/operator-slots";
import { CitationChip, extractArtifactCitations } from "../shell/reply-citations";
import { ReplySequence, openRunTrace } from "../shell/reply-sequence";
import type { RunTraceRecord, SplitController } from "../shell/split-context";
import { SplitTrace } from "../shell/split-trace";
import { useTurns } from "../shell/turns";

const seen = vi.hoisted(() => ({
  effects: [] as (() => unknown)[],
  buttons: [] as { readonly label: string; readonly press: () => void }[],
  split: null as unknown,
  shell: null as unknown,
  store: {} as Record<string, unknown>,
}));

// Nothing here mounts into a DOM, so effects are collected during the render and run by the test.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => unknown) => {
    seen.effects.push(effect);
  },
}));
vi.mock("@liberty/ds", async (original) => ({
  ...(await original<typeof import("@liberty/ds")>()),
  Button: (props: { readonly children?: ReactNode; readonly onClick?: () => void; readonly "aria-label"?: string }) => {
    seen.buttons.push({ label: props["aria-label"] ?? (typeof props.children === "string" ? props.children : ""), press: () => props.onClick?.() });
    return <span>{props.children}</span>;
  },
}));
vi.mock("@liberty/client", async (original) => ({
  ...(await original<typeof import("@liberty/client")>()),
  useLiberty: () => seen.store,
}));
vi.mock("../shell/chat-widgets", () => ({ CoreBlockWidget: () => <p>widget</p> }));
vi.mock("../shell/split-context", () => ({ useSplit: () => seen.split, useOptionalSplit: () => seen.split }));
vi.mock("../shell/context", async (original) => ({
  ...(await original<typeof import("../shell/context")>()),
  useShell: () => seen.shell,
  useOptionalShell: () => seen.shell,
}));

const runEffects = () => {
  for (const effect of seen.effects.splice(0)) effect();
};
const press = (label: string) => {
  const button = seen.buttons.find((each) => each.label === label);
  if (!button) throw new Error(`no button called ${label}`);
  button.press();
};

function splitSpy() {
  const traces = new Map<string, RunTraceRecord>();
  return {
    tabs: [],
    activeKey: null,
    openSplitTab: vi.fn(),
    closeSplitTab: vi.fn(),
    publishRunTrace: vi.fn((record: RunTraceRecord) => traces.set(`${record.streamKey}:${record.id}`, record)),
    getRunTrace: vi.fn((streamKey: string, id: LedgerId) => traces.get(`${streamKey}:${id}`)),
  };
}

let split = splitSpy();

beforeEach(() => {
  split = splitSpy();
  seen.split = split;
  seen.shell = { room: "liber", focus: { panel: null }, stream: THREAD, openPanel: () => undefined, viewContext: {} };
  seen.effects.length = 0;
  seen.buttons.length = 0;
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("tests never reach the network"))));
});

afterEach(() => {
  forgetAutoOpenJobs();
  setAppJobsStore(null);
  vi.unstubAllGlobals();
});

describe("saved confirm cards", () => {
  const confirm: ReplyPart = { part: "confirm", intent: { do: "trigger.remove", id: "t1" as never } };
  const habit = { part: "block", block: { type: "habit_rhythm", params: {} } } as unknown as ReplyPart;
  const message = {
    id: "ledger-7" as LedgerId,
    principal: "assistant",
    parts: [{ part: "text", text: "Here " }, { part: "text", text: "they are." }, habit, habit, { part: "text", text: "Remove it?" }, confirm],
  } as unknown as LedgerMessage;
  const ref = { ledgerId: "ledger-7", partIndex: 5 };

  it("Allow answers the card at its own place in the message, past grouped widgets and joined prose", async () => {
    const confirmCall = vi.fn(async () => ({ applied: true, status: "confirmed" }));
    seen.store = { confirm: confirmCall, lockdown: { role: "local" } };
    renderToStaticMarkup(<ReplySequence message={message} from="liber" />);
    press("Allow");
    await vi.waitFor(() => expect(confirmCall).toHaveBeenCalled());
    expect(confirmCall).toHaveBeenCalledWith(confirm.part === "confirm" ? confirm.intent : null, ref, "Remove a reminder");
  });

  it("Skip is kept against the same place", async () => {
    const skipConfirm = vi.fn(async () => ({ status: "skipped" }));
    seen.store = { skipConfirm };
    renderToStaticMarkup(<ReplySequence message={message} from="liber" />);
    press("Skip");
    await vi.waitFor(() => expect(skipConfirm).toHaveBeenCalledWith(ref, "Remove a reminder"));
  });
});

describe("operator side panel", () => {
  function render(node: ReactNode) {
    const client = fakeClient();
    const store = createJobsStore(client);
    store.open();
    client.follower?.onChanges({ cursor: 1, jobs: [job({ status: "done", result: { title: "Sites report", body: "Three." } })] });
    const html = renderToStaticMarkup(<JobsProvider store={store}>{node}</JobsProvider>);
    return { client, html };
  }

  it("draws a job tab and marks the finished job seen", async () => {
    const { client, html } = render(<OperatorSplitContent target={{ kind: "job", id: "job-1" }} stream={THREAD} />);
    expect(html).toContain("Sites report");
    // The tab's clock starts a timer as it mounts.
    vi.stubGlobal("window", { setInterval: () => 0, clearInterval: () => undefined });
    runEffects();
    await vi.waitFor(() => expect(client.calls.some((call) => call.name === "seen" && call.args[0] === "job-1")).toBe(true));
  });

  it("draws a saved output, with the cited source kept above it", () => {
    const { html } = render(<OperatorSplitContent target={{ kind: "artifact", id: "a1", sourceIndex: 1 }} stream={THREAD} />);
    expect(html).toContain("@container/horizon");
  });

  it("renders a quiet 1-line role=note callout for CitedSourceBanner", () => {
    const html = renderToStaticMarkup(
      <CitedSourceBanner
        number={2}
        source={{ url: "https://fixture.invalid/B", title: "Fixture source B", observedAt: "2026-12-01", status: "read" }}
      />,
    );
    expect(html).toContain('role="note"');
    expect(html).toContain("Source 2 · ");
    expect(html).toContain('href="https://fixture.invalid/B"');
    expect(html).toContain("Fixture source B");
    expect(html).toContain("border-s-2 border-accent");
  });
});

describe("citations", () => {
  it("opens the cited source by its place among all sources, not its printed number", () => {
    const artifact = {
      id: "a1",
      title: "Sites",
      sources: [
        { url: "https://one.test", title: "One", status: "failed" },
        { url: "https://two.test", title: "Two", status: "read" },
      ],
    } as never;
    const [first] = extractArtifactCitations(artifact);
    renderToStaticMarkup(<CitationChip citation={first!} />);
    press("Source 1: Two");
    expect(split.openSplitTab).toHaveBeenCalledWith({ kind: "artifact", id: "a1", sourceIndex: 1 }, "Sites");
  });
});

describe("run trace", () => {
  it("files the steps under the conversation and draws them from getRunTrace", () => {
    const id = "ledger-3" as LedgerId;
    openRunTrace(split as unknown as SplitController, "thread:thread-1", id, { seconds: 12, steps: [{ id: "s", label: "Read your tasks", status: "done" }] });
    expect(split.openSplitTab).toHaveBeenCalledWith({ kind: "run", id, streamKey: "thread:thread-1" }, "Run trace");
    const html = renderToStaticMarkup(<SplitTrace id={id} streamKey="thread:thread-1" />);
    expect(split.getRunTrace).toHaveBeenCalledWith("thread:thread-1", id);
    expect(html).toContain("Worked for 12s");
    expect(html).toContain("Read your tasks");
  });
});

describe("background work started from this tab", () => {
  /** Renders the real runtime around a jobs store, then reports the job finished with a saved report. */
  function finish(jobId: string) {
    const client = fakeClient();
    const store = createJobsStore(client);
    store.open();
    client.follower?.onChanges({ cursor: 1, jobs: [job({ id: jobId, status: "done", result: { title: "Sites report", body: "Three.", artifactId: "a1" } })] });
    renderToStaticMarkup(
      <JobsProvider store={store}>
        <OperatorRuntime>
          <p>room</p>
        </OperatorRuntime>
      </JobsProvider>,
    );
    runEffects();
  }

  it("opens its report beside the conversation that started it", () => {
    registerAutoOpenJob("job-1", "thread:thread-1");
    finish("job-1");
    expect(split.openSplitTab).toHaveBeenCalledWith({ kind: "artifact", id: "a1" }, "Sites report");
  });

  it("stays shut when another conversation is on screen", () => {
    registerAutoOpenJob("job-1", "thread:thread-2");
    finish("job-1");
    expect(split.openSplitTab).not.toHaveBeenCalled();
  });

  it("reports the job a delegation made", async () => {
    setAppJobsStore(createJobsStore(fakeClient()));
    const onJobStarted = vi.fn();
    const handled = await submitDelegation({ text: "/research dental sites in Manchester", stream: THREAD, clientMessageId: "m1", openDraft: () => undefined, onJobStarted });
    expect(handled).toBe(true);
    expect(onJobStarted).toHaveBeenCalledWith("made");
  });

  it("files a delegation, a plan's Start and a finished turn under the conversation that asked", async () => {
    const register = vi.fn();
    const slots = {
      registerAutoOpenJob: register,
      submitDelegation: async (request: { onJobStarted?: (id: string) => void }) => {
        request.onJobStarted?.("job-delegated");
        return true;
      },
    } as unknown as OperatorSlots;
    const channel = {
      stream: THREAD,
      reload: () => Promise.resolve(),
      async *start(_plan: LedgerId, _context: unknown, _openDraft: unknown, onJobStarted?: (id: string) => void) {
        onJobStarted?.("job-planned");
        yield { ev: "done", message: { id: "ledger-9" } };
      },
    } as never;
    let turns: ReturnType<typeof useTurns> | undefined;
    function Probe() {
      turns = useTurns(channel, {} as never);
      return null;
    }
    renderToStaticMarkup(
      <OperatorSlotsProvider value={slots}>
        <Probe />
      </OperatorSlotsProvider>,
    );

    await turns!.send("/research dental sites");
    await turns!.start("ledger-8" as LedgerId);

    expect(register.mock.calls.map(([jobId, conversation]) => [jobId, conversation])).toEqual([
      ["job-delegated", "thread:thread-1"],
      ["job-planned", "thread:thread-1"],
    ]);
    expect(split.publishRunTrace).toHaveBeenCalledWith(expect.objectContaining({ id: "ledger-9", streamKey: "thread:thread-1" }));
  });
});
