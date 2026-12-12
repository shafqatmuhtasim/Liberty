import { LibertyProvider } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LedgerId, Proposal, ProposalId, ReplyPart } from "@liberty/domain";
import { createDecisionsApi } from "../liber/decisions/api";
import type { DecisionsApi } from "../liber/decisions/api";
import { DecisionCard } from "../liber/decisions/decision-card";
import { DecisionFeed } from "../liber/decisions/decision-feed";
import { DecisionPart } from "../liber/decisions/decision-part";
import { DecisionsRuntime, createDecisionStore } from "../liber/decisions/decision-runtime";
import type { DecisionStore } from "../liber/decisions/decision-runtime";
import { streamRefOf } from "../liber/decisions/order";
import type { DecisionWire, StateKey } from "../liber/decisions/types";
import { receiptWords } from "../liber/decisions/words";
import { setAnswer } from "../shell/answers";
import { ProposalView } from "../shell/proposals";
import { PartView } from "../shell/reply-parts";

const NOW = Date.parse("2026-12-12T10:00:00Z");

function mail(over: Partial<DecisionWire> = {}): DecisionWire {
  return {
    id: "d1",
    account: { id: "gmail:me@example.test", label: "me@example.test", provider: "gmail" },
    operation: "send_message",
    target: { kind: "recipient", id: "sam@example.test", revision: null },
    hash: "a".repeat(64),
    revision: 1,
    preview: {
      title: "Send an email to sam@example.test",
      destination: "Gmail · sent from this mailbox",
      recipients: ["sam@example.test"],
      fields: [
        { key: "to", label: "To", value: "sam@example.test", multiline: false, editable: false },
        { key: "subject", label: "Subject", value: "Thursday", multiline: false, editable: true },
        { key: "body", label: "Body", value: "See you at three.", multiline: true, editable: true },
      ],
    },
    reason: "",
    evidence: [],
    origin: { kind: "liber", taint: "tainted", ref: streamRefOf({ stream: "companion" }) },
    risk: "fresh",
    status: "pending",
    effect: "none",
    state: { key: "needs_decision", label: "Needs your decision", detail: null, attention: true, terminal: false },
    actions: { approve: true, edit: true, deny: true, retry: false, verify: false, grant: false },
    approval: null,
    receipt: null,
    failure: null,
    createdAt: "2026-12-12T09:00:00Z",
    expiresAt: "2026-12-12T20:00:00Z",
    updatedAt: "2026-12-12T09:00:00Z",
    ...over,
  };
}

const state = (key: StateKey, label: string): DecisionWire["state"] => ({ key, label, detail: null, attention: false, terminal: false });
const settled = (key: StateKey, label: string, over: Partial<DecisionWire> = {}) =>
  mail({ status: "approved", state: state(key, label), actions: { approve: false, edit: false, deny: false, retry: false, verify: false, grant: false }, ...over });

const noop = () => undefined;
const card = (decision: DecisionWire) =>
  renderToStaticMarkup(<DecisionCard inline decision={decision} busy={false} now={NOW} onApprove={noop} onDeny={noop} onEdit={noop} onRetry={noop} onVerify={noop} />);

/** A store already holding what a test wants on screen; nothing is fetched while rendering to a string. */
async function loaded(...decisions: DecisionWire[]): Promise<DecisionStore> {
  const api: DecisionsApi = {
    ...createDecisionsApi(() => Promise.reject(new Error("offline"))),
    list: () => Promise.resolve(decisions),
    get: (id) => Promise.resolve(decisions.find((d) => d.id === id) ?? null),
  };
  const store = createDecisionStore(api);
  const release = store.watchFeed();
  await store.refresh();
  release();
  return store;
}

describe("the approval card in a conversation", () => {
  it("shows exactly what will be sent, from where, and asks with Allow, Skip and Edit", () => {
    const out = card(mail());
    for (const text of ["Send an email to sam@example.test", "sam@example.test", "Thursday", "See you at three.", ">Message<", "Sends from your Gmail", ">Allow<", ">Skip<", ">Edit<"]) {
      expect(out).toContain(text);
    }
    expect(out).toContain("Needs you every time");
  });

  it("never offers a standing permission inline, even when the server would allow one", () => {
    const out = card(mail({ risk: "standard", actions: { approve: true, edit: true, deny: true, retry: false, verify: false, grant: true } }));
    expect(out).not.toContain("Always allow");
  });

  it("says Sent only once delivery is confirmed", () => {
    expect(receiptWords(settled("queued", "Approved, waiting to send"))).toBe("Queued to send to sam@example.test");
    expect(receiptWords(settled("sending", "Sending"))).toBe("Sending to sam@example.test…");
    expect(receiptWords(settled("needs_verification", "Needs verification"))).toBe("Needs verification: Send an email to sam@example.test");
    expect(receiptWords(settled("done", "Done"))).toBe("Sent to sam@example.test");
    for (const key of ["queued", "sending", "needs_verification", "not_applied", "failed"] as const) {
      expect(card(settled(key, key))).not.toContain("Sent to");
    }
  });

  it("folds an answered request into one line with no way to undo a sent message", () => {
    const sent = card(settled("done", "Done"));
    expect(sent).toContain("Sent to sam@example.test");
    expect(sent).not.toContain("Undo");
    expect(sent).not.toContain("See you at three.");
    expect(card(mail({ status: "denied", state: state("denied", "Denied") }))).toContain("Skipped, nothing was sent");
    expect(card(mail({ status: "expired", state: state("expired", "Expired") }))).toContain("Expired, nothing was sent");
  });
});

describe("decisions bound to a conversation", () => {
  it("keeps a historical card in place after it leaves the attention list", async () => {
    const store = await loaded(settled("done", "Done"));
    const out = renderToStaticMarkup(
      <DecisionsRuntime store={store}>
        <DecisionPart id="d1" />
      </DecisionsRuntime>,
    );
    expect(out).toContain("Sent to sam@example.test");
  });

  it("feeds only this conversation's requests that no message already shows", async () => {
    const elsewhere = mail({ id: "d2", origin: { kind: "liber", taint: "tainted", ref: "stream:other" }, preview: { ...mail().preview, title: "Elsewhere" } });
    const store = await loaded(mail(), elsewhere);
    const feed = (renderedIds: ReadonlySet<string>) =>
      renderToStaticMarkup(
        <DecisionsRuntime store={store}>
          <DecisionFeed stream={{ stream: "companion" }} renderedIds={renderedIds} />
        </DecisionsRuntime>,
      );
    expect(feed(new Set())).toContain("Send an email to sam@example.test");
    expect(feed(new Set())).not.toContain("Elsewhere");
    expect(feed(new Set(["d1"]))).toBe("");
  });

  it("matches a thread chat whether or not it carries a Space", () => {
    const bare = streamRefOf({ stream: "thread", threadId: "t1", spaceId: null } as never);
    expect(streamRefOf({ stream: "thread", threadId: "t1", spaceId: "s1" } as never)).toBe(bare);
    expect(bare).toBe('stream:{"stream":"thread","threadId":"t1"}');
  });

  it("locks a card after a failed read and adopts what the server said after an action", async () => {
    const api: DecisionsApi = {
      ...createDecisionsApi(() => Promise.reject(new Error("offline"))),
      get: () => Promise.resolve(mail({ status: "stale", state: state("stale", "Target changed"), updatedAt: "2026-12-12T09:30:00Z" })),
    };
    const store = createDecisionStore(api);
    const result = await store.run("d1", () => Promise.resolve({ ok: false, error: "retarget", issues: [], decision: null }));
    expect(result?.ok).toBe(false);
    expect(store.snapshot().byId.get("d1")?.state.key).toBe("stale");
    expect(store.snapshot().notes.get("d1")).toContain("needs a new request");
    expect(store.snapshot().busy.size).toBe(0);
  });
});

const proposal: Proposal = {
  id: "p1" as ProposalId,
  reason: "tainted",
  ops: [{ op: "create", kind: "task", id: "i1", spaceId: null, fields: { title: "Call the bank" }, body: "" }] as unknown as Proposal["ops"],
  preview: [
    {
      itemId: "i1",
      kind: "task",
      op: "create",
      changes: [{ field: "title", spec: { t: "text" }, before: null, after: "Call the bank", label: "external" }],
    },
  ] as unknown as Proposal["preview"],
  sources: [],
  stream: null,
  status: "pending",
} as unknown as Proposal;

const inApp = (node: React.ReactNode) =>
  renderToStaticMarkup(<LibertyProvider store={{ replica: { get: () => undefined }, get: () => undefined, lockdown: { role: "remote" } } as unknown as LibertyStore}>{node}</LibertyProvider>);

describe("changes inside Liberty", () => {
  it("asks with the exact change and lets a single text change be reworded first", () => {
    const out = inApp(<ProposalView proposal={proposal} />);
    for (const text of ["Add task “Call the bank”?", "Nothing changes until you allow it", "From content outside Liberty", ">Allow<", ">Skip<", ">Edit<"]) {
      expect(out).toContain(text);
    }
  });

  it("does not claim a change while the server has not answered, and shows Undo only when there is something to undo", () => {
    setAnswer(proposal, { state: "saving" });
    const saving = inApp(<ProposalView proposal={proposal} />);
    expect(saving).not.toContain("Added task");
    expect(saving).toContain('aria-busy="true"');
    setAnswer(proposal, { state: "added", commandId: "c1" as never });
    expect(inApp(<ProposalView proposal={proposal} />)).toContain("Added task “Call the bank”");
    expect(inApp(<ProposalView proposal={proposal} />)).toContain("Undo");
    setAnswer(proposal, { state: "dismissed", final: true });
    const skipped = inApp(<ProposalView proposal={proposal} />);
    expect(skipped).toContain("Skipped, nothing changed");
    expect(skipped).not.toContain("Undo");
    setAnswer(proposal, null);
  });
});

describe("a confirmation Liber drafted", () => {
  const part: Extract<ReplyPart, { part: "confirm" }> = {
    part: "confirm",
    intent: { do: "outbox.send", message: { text: "Running late" } } as never,
  };

  it("asks before anything privileged, then keeps the server's answer", () => {
    const open = inApp(<PartView part={part} ledgerId={"l1" as LedgerId} partIndex={0} />);
    for (const text of ["Send this message?", "Running late", ">Allow<", ">Skip<"]) expect(open).toContain(text);
    const done = inApp(<PartView part={{ ...part, status: "confirmed", summary: "Send “Running late”" }} />);
    expect(done).toContain("Confirmed: Send “Running late”");
    expect(done).not.toContain(">Allow<");
    expect(inApp(<PartView part={{ ...part, status: "skipped" }} />)).toContain("Skipped, nothing changed");
  });
});
