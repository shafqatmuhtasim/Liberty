import type { ChatChannel, ViewContext } from "@liberty/client";
import type { TurnEvent, UserInput } from "@liberty/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTurns } from "../shell/turns";

/** Just enough of React to hold one hook's state between calls, so the hook can be re-run on another conversation. */
const hooks = vi.hoisted(() => {
  const slots: unknown[] = [];
  let at = 0;
  return {
    render<T>(run: () => T): T {
      at = 0;
      return run();
    },
    reset() {
      slots.length = 0;
    },
    useState<T>(initial: T | (() => T)) {
      const i = at++;
      if (!(i in slots)) slots[i] = typeof initial === "function" ? (initial as () => T)() : initial;
      return [
        slots[i] as T,
        (next: T | ((now: T) => T)) => {
          slots[i] = typeof next === "function" ? (next as (now: T) => T)(slots[i] as T) : next;
        },
      ] as const;
    },
    useRef<T>(initial: T) {
      const i = at++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i] as { current: T };
    },
  };
});

vi.mock("react", async (load) => ({ ...(await load<typeof import("react")>()), useState: hooks.useState, useRef: hooks.useRef }));
vi.mock("../shell/context", () => ({ useOptionalShell: () => null }));
vi.mock("../shell/split-context", () => ({ useOptionalSplit: () => ({ publishRunTrace: () => undefined }) }));
vi.mock("../shell/operator-slots", () => ({
  useOperatorSlots: () => ({ submitDelegation: () => Promise.resolve(false), registerAutoOpenJob: () => undefined }),
}));

interface Sent {
  readonly input: UserInput;
  readonly view: ViewContext | undefined;
}

/** A conversation whose sends wait until the test settles them. */
function conversation(threadId: string) {
  const sent: Sent[] = [];
  let settle: (error: Error | null) => void = () => undefined;
  const channel = {
    stream: { stream: "thread", threadId },
    reload: vi.fn(() => Promise.resolve()),
    activeTurn: () => ({ running: false }),
    messages: () => [],
    // eslint-disable-next-line require-yield
    async *send(input: UserInput, view?: ViewContext): AsyncIterable<TurnEvent> {
      sent.push({ input, view });
      const error = await new Promise<Error | null>((resolve) => {
        settle = resolve;
      });
      if (error) throw error;
    },
  } as unknown as ChatChannel;
  return {
    channel,
    sent,
    /** Waits for the send to reach the server, then answers it. */
    async settle(error: Error | null) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      settle(error);
    },
  };
}

const WRITTEN_IN: ViewContext = { room: "liber", docId: "doc-a" } as ViewContext;
const MOVED_TO: ViewContext = { room: "liber", docId: "doc-b" } as ViewContext;

const view = (channel: ChatChannel, context: ViewContext) => hooks.render(() => useTurns(channel, context));

describe("a send that fails after you have left the conversation", () => {
  beforeEach(() => {
    hooks.reset();
  });

  it("is reported where it was written and nowhere else", async () => {
    const a = conversation("a");
    const b = conversation("b");
    const done = view(a.channel, WRITTEN_IN).send("Draft the email");
    view(b.channel, MOVED_TO);
    await a.settle(new Error("Offline"));
    await done;

    expect(view(b.channel, MOVED_TO).failure).toBeNull();
    expect(a.channel.reload).toHaveBeenCalledOnce();
    expect(view(a.channel, WRITTEN_IN).failure?.line).toBe("Offline");
  });

  it("retries into its own conversation with the same id, context and mentions", async () => {
    const a = conversation("a");
    const b = conversation("b");
    const composed = {
      text: "Ask [ref:1]",
      context: WRITTEN_IN,
      attached: false,
      refs: [{ kind: "space" as const, id: "s1", label: "Startup" }],
      inline: { version: 1 as const, mentions: [{ start: 4, end: 11, target: { kind: "ref" as const, ref: { kind: "space" as const, id: "s1", label: "Startup" } } }] },
    };
    const first = view(a.channel, WRITTEN_IN).send("Ask Startup", undefined, composed);
    await a.settle(new Error("Offline"));
    await first;

    // Nothing to retry from the other conversation.
    await view(b.channel, MOVED_TO).retry();
    expect(b.sent).toHaveLength(0);

    const again = view(a.channel, MOVED_TO).retry();
    expect(view(a.channel, MOVED_TO).failure).toBeNull();
    await a.settle(null);
    await again;

    expect(a.sent).toHaveLength(2);
    expect(a.sent[1]).toEqual(a.sent[0]);
    expect(b.sent).toHaveLength(0);
  });

  it("keeps the screen a plain message was sent from when it is retried later", async () => {
    const a = conversation("a");
    const first = view(a.channel, WRITTEN_IN).send("Summarise this page");
    await a.settle(new Error("Offline"));
    await first;

    const again = view(a.channel, MOVED_TO).retry();
    await a.settle(null);
    await again;
    expect(a.sent.map((each) => each.view)).toEqual([WRITTEN_IN, WRITTEN_IN]);
  });

  it("keeps one conversation's failure while another sends", async () => {
    const a = conversation("a");
    const b = conversation("b");
    const first = view(a.channel, WRITTEN_IN).send("one");
    await a.settle(new Error("Offline"));
    await first;

    const second = view(b.channel, MOVED_TO).send("two");
    await b.settle(null);
    await second;

    expect(view(b.channel, MOVED_TO).failure).toBeNull();
    expect(view(a.channel, WRITTEN_IN).failure?.attempt.text).toBe("one");
  });
});
