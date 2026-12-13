import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StreamRef } from "@liberty/domain";
import { createDecisionsApi } from "../liber/decisions/api";
import { DecisionsView } from "../liber/decisions/decisions-view";
import type { DecisionHandlers } from "../liber/decisions/decisions-view";
import { prioritize, streamRefOf } from "../liber/decisions/order";
import { draftAccount, draftIssues, draftRequest, formOf, prefillFromReview } from "../liber/decisions/prefill";
import type { DecisionWire, GrantWire, OfferedAccount } from "../liber/decisions/types";
import { EMPTY, mergeDecision, settle } from "../liber/decisions/use-decisions";
import type { DecisionsModel } from "../liber/decisions/use-decisions";
import { expiryWords, grantWords, refusalWords, stageNote } from "../liber/decisions/words";

const NOW = Date.parse("2026-12-12T10:00:00Z");

function decision(over: Partial<DecisionWire> = {}): DecisionWire {
  return {
    id: "7f3c2f2a-1c1e-4a55-9a58-0c2d2f0b9a11",
    account: { id: "zitemaker:https://crm.test#a1", label: "Zitemaker CRM", provider: "zitemaker" },
    operation: "add_draft",
    target: { kind: "lead", id: "lead-1", revision: "lead:abc" },
    hash: "a".repeat(64),
    revision: 1,
    preview: {
      title: "Submit follow-up draft",
      destination: "Zitemaker CRM · lead lead-1 · review queue (a person approves and sends)",
      recipients: [],
      fields: [
        { key: "subject", label: "Subject", value: "Quick idea", multiline: false, editable: true },
        { key: "body", label: "Body", value: "Hello there.\nSecond line.", multiline: true, editable: true },
      ],
    },
    reason: "The lead went quiet for nine days.",
    evidence: [
      { label: "Last reply", url: "https://crm.test/leads/lead-1", note: "9 days ago" },
      { label: "Bad link", url: "javascript:alert(1)" },
    ],
    origin: { kind: "pipeline", taint: "clean", ref: null },
    risk: "standard",
    status: "pending",
    effect: "none",
    state: { key: "needs_decision", label: "Needs your decision", detail: null, attention: true, terminal: false },
    actions: { approve: true, edit: true, deny: true, retry: false, verify: false, grant: true },
    approval: null,
    receipt: null,
    failure: null,
    createdAt: "2026-12-12T09:00:00Z",
    expiresAt: "2026-12-12T20:00:00Z",
    updatedAt: "2026-12-12T09:00:00Z",
    ...over,
  };
}

const noop = () => undefined;
const handlers: DecisionHandlers = { approve: noop, deny: noop, edit: noop, retry: noop, verify: noop, revoke: noop };
const grant = (over: Partial<GrantWire> = {}): GrantWire => ({
  id: "g1",
  account: { id: "a", label: "Zitemaker CRM" },
  operation: "add_draft",
  scope: { targets: ["lead-1"], recipients: null },
  maxUses: 5,
  uses: 2,
  note: "",
  expiresAt: "2026-12-19T10:00:00Z",
  revokedAt: null,
  active: true,
  ...over,
});

function html(model: Partial<DecisionsModel>, attention: readonly DecisionWire[], busy: ReadonlySet<string> = new Set(), focusedId: string | null = null): string {
  const full: DecisionsModel = { ...EMPTY, loaded: true, ...model };
  return renderToStaticMarkup(<DecisionsView model={full} attention={attention} busy={busy} now={NOW} message={null} handlers={handlers} form={null} canRequest onRequest={noop} focusedId={focusedId} />);
}

describe("the decision card", () => {
  it("shows the exact account, destination and content with allow, skip and edit", () => {
    const out = html({ attention: [decision()] }, [decision()]);
    expect(out).toContain("Zitemaker CRM");
    expect(out).toContain("review queue (a person approves and sends)");
    expect(out).toContain("Hello there.");
    expect(out).toContain(">Allow<");
    expect(out).toContain(">Edit<");
    expect(out).toContain(">Skip<");
    expect(out).toContain("Always allow this");
    expect(out).toContain("only submits the draft for review");
    expect(out).toContain("Prepared by your pipeline");
  });

  it("links only http(s) evidence, and never a javascript link", () => {
    const out = html({ attention: [decision()] }, [decision()]);
    expect(out).toContain('href="https://crm.test/leads/lead-1"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).not.toContain("javascript:");
    expect(out).toContain("Bad link");
  });

  it("offers no standing permission for fresh-only or outside-content requests, and says why", () => {
    const fresh = decision({ risk: "fresh", actions: { approve: true, edit: true, deny: true, retry: false, verify: false, grant: false } });
    const tainted = decision({ origin: { kind: "liber", taint: "tainted" }, actions: { approve: true, edit: true, deny: true, retry: false, verify: false, grant: false } });
    expect(html({}, [fresh])).toContain("Needs you every time");
    expect(html({}, [fresh])).not.toContain("Always allow this");
    expect(html({}, [tainted])).toContain("using outside content");
    expect(html({}, [tainted])).not.toContain("Always allow this");
  });

  it("labels a submitted draft as awaiting review and offers no way to send it", () => {
    const waiting = decision({
      status: "approved",
      effect: "awaiting_review",
      state: { key: "awaiting_review", label: "Awaiting review", detail: "Submitted. A person still has to review it at the destination. Nothing has been sent.", attention: false, terminal: false },
      actions: { approve: false, edit: false, deny: false, retry: false, verify: false, grant: false },
      receipt: { remoteId: "draft-9", observedAt: "2026-12-12T09:05:00Z" },
    });
    const out = html({ recent: [waiting] }, []);
    expect(out).toContain("Awaiting review");
    expect(out).toContain("Receipt draft-9");
    expect(out).toContain("never approves, sends or marks a draft sent");
    expect(out).not.toContain(">Allow<");
    expect(out).not.toMatch(/Mark(ed)? sent<|>Send</);
  });

  it("keeps an ambiguous delivery as needs verification, with check now and no retry", () => {
    const unsure = decision({
      status: "approved",
      effect: "uncertain",
      state: { key: "needs_verification", label: "Needs verification", detail: "It may or may not have gone through. Nothing will be retried until this is checked.", attention: true, terminal: false },
      actions: { approve: false, edit: false, deny: false, retry: false, verify: true, grant: false },
    });
    const out = html({ attention: [unsure] }, [unsure]);
    expect(out).toContain("Needs verification");
    expect(out).toContain("Check now");
    expect(out).not.toContain("Try again");
    expect(out).not.toContain(">Allow<");
  });

  it("shows a changed target as stale with no actions", () => {
    const stale = decision({ status: "stale", state: { key: "stale", label: "Target changed", detail: "The record changed after this was proposed. It needs a new decision.", attention: false, terminal: true }, actions: { approve: false, edit: false, deny: false, retry: false, verify: false, grant: false } });
    const out = html({ recent: [stale] }, []);
    expect(out).toContain("Target changed");
    expect(out).toContain("needs a new decision");
    expect(out).not.toContain(">Allow<");
  });

  it("disables every action while another is running or the server cannot be reached", () => {
    const d = decision();
    const disabled = (markup: string) => (markup.match(/disabled=""/g) ?? []).length;
    expect(disabled(html({ attention: [d] }, [d]))).toBe(0);
    expect(disabled(html({ attention: [d] }, [d], new Set([d.id])))).toBe(4);
    const offline = html({ attention: [d], stale: true }, [d]);
    expect(offline).toContain("Cannot reach the server");
    expect(disabled(offline)).toBe(4);
  });

  it("reads quietly when nothing is waiting, and lists standing permissions with a revoke", () => {
    const out = html({ grants: [grant(), grant({ id: "g2", active: false })] }, []);
    expect(out).toContain("Nothing is waiting on you.");
    expect(out).toContain("lead-1 · 2 of 5 uses");
    expect(out).toContain("Revoke permission for Zitemaker CRM add_draft");
    expect(out.match(/Revoke permission/g)).toHaveLength(1);
    expect(html({ grants: [] }, [])).toContain("Every action asks first");
  });
});

describe("words", () => {
  it("explains each refusal in plain language and never as success", () => {
    expect(refusalWords("changed", [])).toContain("changed after you opened it");
    expect(refusalWords("retarget", [])).toContain("needs a new request");
    expect(refusalWords("unavailable", [])).toContain("nothing was sent");
    expect(refusalWords("invalid", ["subject is required"])).toContain("subject is required");
    expect(refusalWords("zzz", [])).toContain("Nothing was sent");
  });

  it("describes expiry, grants and the draft review stage", () => {
    expect(expiryWords("2026-12-12T10:20:00Z", NOW)).toBe("Expires in 20 min");
    expect(expiryWords("2026-12-12T20:00:00Z", NOW)).toBe("Expires in 10 h");
    expect(expiryWords("2026-12-12T09:00:00Z", NOW)).toBe("Expired");
    expect(grantWords(grant({ maxUses: null, uses: 1 }))).toBe("lead-1 · 1 use so far");
    expect(stageNote(decision({ operation: "send_message", account: { id: "g", label: "Gmail", provider: "gmail" } }))).toBeNull();
  });
});

describe("the api client", () => {
  const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("sends the hash being approved, and reports a second device's win as already done", async () => {
    const seen: { url: string; body: unknown }[] = [];
    const api = createDecisionsApi((url, init) => {
      seen.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return reply(200, { result: "already", decision: decision() });
    });
    const out = await api.approve("abc", "h".repeat(64), { days: 7, maxUses: 3 });
    expect(seen[0]).toEqual({ url: "/api/v1/decisions/abc/approve", body: { hash: "h".repeat(64), grant: { days: 7, maxUses: 3 } } });
    expect(out).toMatchObject({ ok: true, note: "already" });
    expect(settle(out).message).toContain("Already done");
  });

  it("returns the current decision with a refusal so the screen can show what changed", async () => {
    const api = createDecisionsApi(() => reply(409, { error: "retarget", issues: ["the record changed"], decision: decision({ status: "stale" }) }));
    const out = await api.approve("abc", "h");
    expect(out).toMatchObject({ ok: false, error: "retarget", decision: { status: "stale" } });
    expect(settle(out)).toMatchObject({ ok: false, decision: { status: "stale" }, message: expect.stringContaining("needs a new request") });
  });

  it("treats a dead network or an unreadable answer as a refusal, never a success", async () => {
    expect(await createDecisionsApi(() => Promise.reject(new Error("offline"))).approve("a", "h")).toMatchObject({ ok: false, error: "unavailable" });
    expect(await createDecisionsApi(() => Promise.resolve(new Response("<html>", { status: 200 }))).approve("a", "h")).toMatchObject({ ok: false });
    expect(await createDecisionsApi(() => reply(200, { nothing: true })).approve("a", "h")).toMatchObject({ ok: false });
  });

  it("reads lists and fails loudly when the server errors", async () => {
    const api = createDecisionsApi((url) => (url.includes("scope=attention") ? reply(200, { decisions: [decision()] }) : reply(500, {})));
    expect(await api.list("attention")).toHaveLength(1);
    await expect(api.list("recent")).rejects.toThrow("500");
  });
});

describe("keeping the list honest after an action", () => {
  it("moves a decision out of needs-attention once the server says it needs nothing more", () => {
    const pending = decision();
    const model: DecisionsModel = { ...EMPTY, attention: [pending], recent: [pending] };
    const done = decision({ status: "approved", state: { key: "awaiting_review", label: "Awaiting review", detail: null, attention: false, terminal: false } });
    const next = mergeDecision(model, done);
    expect(next.attention).toHaveLength(0);
    expect(next.recent[0]?.state.key).toBe("awaiting_review");
    const back = mergeDecision(next, pending);
    expect(back.attention.map((d) => d.id)).toEqual([pending.id]);
  });
});

describe("starting a CRM draft from a review item", () => {
  it("fills the form from the item and attaches its sources as evidence", () => {
    const prefill = prefillFromReview({ leadId: " lead-9 ", leadName: "Acme Dental", summary: "Booking form is broken", suggestedDraft: { subject: "Your booking page", body: "Hi,\nI noticed…" }, sources: [{ label: "Booking page", url: "https://acme.test/book" }, { label: " " }] });
    expect(prefill).toMatchObject({ leadId: "lead-9", leadName: "Acme Dental", kind: "follow_up", subject: "Your booking page", reason: "Booking form is broken" });
    expect(prefill?.evidence).toEqual([{ label: "Booking page", url: "https://acme.test/book" }]);
    expect(formOf(prefill)).toEqual({ leadId: "lead-9", kind: "follow_up", subject: "Your booking page", body: "Hi,\nI noticed…" });
  });

  it("returns nothing for an item with no lead, because a draft cannot attach to nothing", () => {
    expect(prefillFromReview({ title: "Look at this" })).toBeNull();
    expect(prefillFromReview({ leadId: "  " })).toBeNull();
  });

  it("builds a request that names only the draft fields, and validates before sending", () => {
    const accounts: OfferedAccount[] = [{ id: "z1", label: "Zitemaker CRM", provider: "zitemaker", operations: [{ name: "add_draft", label: "Submit a draft", risk: "standard" }] }];
    const account = draftAccount(accounts);
    expect(account?.id).toBe("z1");
    const prefill = prefillFromReview({ leadId: "lead-9", summary: "Quiet for 9 days" });
    const body = draftRequest({ leadId: "lead-9", kind: "initial", subject: " Hi ", body: " Text " }, account!, "key-1", prefill);
    expect(body).toEqual({ requestId: "key-1", account: "z1", operation: "add_draft", payload: { lead_id: "lead-9", kind: "initial", subject: "Hi", body: "Text" }, reason: "Quiet for 9 days" });
    expect(draftIssues({ leadId: "", kind: "initial", subject: "a\nb", body: " " })).toHaveLength(3);
    expect(draftAccount([{ ...accounts[0]!, operations: [] }])).toBeNull();
    expect(draftAccount([])).toBeNull();
  });
});

describe("ordering by conversation", () => {
  it("puts requests from this conversation first without hiding any other", () => {
    const here: StreamRef = { stream: "companion" };
    const a = decision({ id: "a", origin: { kind: "liber", taint: "tainted", ref: "something-else" } });
    const b = decision({ id: "b", origin: { kind: "liber", taint: "tainted", ref: streamRefOf(here) } });
    expect(prioritize([a, b], here).map((d) => d.id)).toEqual(["b", "a"]);
  });
});

describe("approval deep-link focus", () => {
  it("marks focused attention decision with id and aria-current and retains a focused older recent decision", () => {
    const target = decision({ id: "dec-target" });
    const out = html({ attention: [target] }, [target], new Set(), "dec-target");
    expect(out).toContain('id="decision-dec-target"');
    expect(out).toContain('aria-current="true"');

    const newer = Array.from({ length: 9 }, (_, i) =>
      decision({ id: `recent-${String(i)}`, status: "approved", state: { key: "done", label: "Done", detail: null, attention: false, terminal: true } }),
    );
    const oldTarget = decision({
      id: "dec-old",
      status: "approved",
      preview: { ...decision().preview, title: "Old targeted draft" },
      state: { key: "done", label: "Done", detail: null, attention: false, terminal: true },
    });
    const outOld = html({ recent: [...newer, oldTarget] }, [], new Set(), "dec-old");
    expect(outOld).toContain("Old targeted draft");
    expect(outOld).toContain('id="decision-dec-old"');
    expect(outOld).toContain('aria-current="true"');
  });
});
