import { describe, expect, it } from "vitest";
import type { Instant, LedgerId, LedgerMessage, ThreadSummary } from "@liberty/domain";
import { canStart, chosenInOrder, dayLabel, newestReadable, suggestTitle, threadName, toggled, unreadAnchor, visibleThreads, withSeparators } from "../shell/conversation-model";
import { linkStream, panelLink, parseLink, threadLink } from "../shell/links";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as LedgerId;
const msg = (n: number, at: string, over: Partial<LedgerMessage> = {}): LedgerMessage => ({
  id: id(n),
  principal: n % 2 ? "user" : "assistant",
  label: n % 2 ? "user" : "assistant",
  at: at as Instant,
  parts: [{ part: "text", text: `message ${String(n)}` }],
  evidence: [],
  interrupted: false,
  ...over,
});

const NOW = new Date(2026, 11, 12, 10, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();

describe("conversation rows", () => {
  it("puts a date separator wherever the day changes", () => {
    const rows = withSeparators([msg(1, at(10)), msg(2, at(10, 11)), msg(3, at(11)), msg(4, at(12))], NOW);
    const shown = rows.map((r) => (r.kind === "day" ? r.label : "·"));
    expect(shown[0]).toContain("10 Dec");
    expect(shown.slice(1)).toEqual(["·", "·", "Yesterday", "·", "Today", "·"]);
  });

  it("labels today, yesterday and an earlier year", () => {
    expect(dayLabel(at(12), NOW)).toBe("Today");
    expect(dayLabel(at(11), NOW)).toBe("Yesterday");
    expect(dayLabel(new Date(2025, 5, 3).toISOString(), NOW)).toContain("2025");
  });

  it("anchors a return on the first unread message only when it is loaded and something is unread", () => {
    const messages = [msg(1, at(10)), msg(2, at(11)), msg(4, at(12))];
    expect(unreadAnchor(messages, { unread: 2, firstUnread: id(2) })).toBe(id(2));
    expect(unreadAnchor(messages, { unread: 0, firstUnread: id(2) })).toBeNull();
    expect(unreadAnchor(messages, { unread: 1, firstUnread: id(99) })).toBeNull();
    expect(unreadAnchor(messages, undefined)).toBeNull();
  });

  it("points a read mark at Liber's newest saved message, never a pending one", () => {
    const messages = [msg(2, at(10)), msg(4, at(11)), msg(6, at(12), { id: "pending-x" as LedgerId })];
    expect(newestReadable(messages)).toBe(id(4));
    expect(newestReadable([msg(1, at(10))])).toBeNull();
  });

  it("shows Start only on a plan nobody has started", () => {
    expect(canStart(msg(2, at(10), { plan: "open" }))).toBe(true);
    expect(canStart(msg(2, at(10), { plan: "started" }))).toBe(false);
    expect(canStart(msg(2, at(10)))).toBe(false);
  });
});

describe("choosing messages to split", () => {
  const messages = [msg(1, at(10)), msg(2, at(10, 10)), msg(3, at(10, 11))];

  it("keeps the picked messages in conversation order and offers a title from the first", () => {
    const chosen = toggled(toggled(new Set<LedgerId>(), id(3)), id(1));
    expect(chosenInOrder(messages, chosen).map((m) => m.id)).toEqual([id(1), id(3)]);
    expect(suggestTitle(messages, chosen)).toBe("message 1");
    expect(suggestTitle(messages, new Set())).toBe("New thread");
  });

  it("toggles without changing the set it was given", () => {
    const before = new Set<LedgerId>([id(1)]);
    const after = toggled(before, id(1));
    expect(before.has(id(1))).toBe(true);
    expect(after.has(id(1))).toBe(false);
  });
});

function thread(key: string, over: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    key,
    stream: { stream: "companion" },
    kind: key === "companion" ? "main" : "thread",
    title: null,
    spaceId: null,
    pinned: false,
    archived: false,
    origin: "new",
    parentKey: null,
    originLedgerId: null,
    createdAt: at(10) as Instant,
    lastAt: null,
    unread: 0,
    firstUnread: null,
    ...over,
  };
}

describe("thread lists", () => {
  const all = [thread("companion"), thread("thread:a", { title: "Pricing review" }), thread("thread:b", { title: "Old", archived: true })];

  it("hides archived threads, keeps Main chat, and filters by name", () => {
    expect(visibleThreads(all, { archived: false, filter: "" }).map((t) => t.key)).toEqual(["companion", "thread:a"]);
    expect(visibleThreads(all, { archived: true, filter: "" }).map((t) => t.key)).toEqual(["companion", "thread:b"]);
    expect(visibleThreads(all, { archived: false, filter: "pric" }).map((t) => t.key)).toEqual(["companion", "thread:a"]);
    expect(visibleThreads(all, { archived: false, filter: "zzz" }).map((t) => t.key)).toEqual(["companion"]);
  });

  it("names an untitled thread by its date", () => {
    expect(threadName(thread("companion"))).toBe("Main chat");
    expect(threadName(thread("thread:c"))).toMatch(/^Chat · /);
  });
});

describe("links into the app", () => {
  const job = "6f1c1f0e-2b7e-4a39-9d41-0a6d5d2f9c11";
  const thread = "0b1e5c7a-3a52-4f6d-9f0e-6c1f4b2d8a77";

  it("opens a job in Activity", () => {
    expect(parseLink(`?room=liber&panel=activity&job=${job}`)).toMatchObject({ room: "liber", panel: "activity", job, thread: null });
  });

  it("opens a thread, and a thread link alone implies the Liber room", () => {
    expect(parseLink(`?room=liber&thread=${thread}`)).toMatchObject({ room: "liber", thread });
    expect(parseLink(`?thread=${thread}`).room).toBe("liber");
    expect(linkStream(parseLink(`?thread=${thread}`))).toEqual({ stream: "thread", threadId: thread, spaceId: null });
  });

  it("drops what is malformed instead of guessing", () => {
    expect(parseLink("?room=liber&panel=nonsense&job=not-a-uuid&thread=nope")).toMatchObject({ panel: null, job: null, thread: null });
    expect(parseLink("?spotlight=1")).toMatchObject({ spotlight: true, room: null });
    expect(parseLink("")).toEqual({ room: null, spotlight: false, panel: null, thread: null, job: null, decision: null, artifact: null, reminder: null, responsibility: null, briefing: null, item: null });
  });

  it("builds links that parse back to the same place", () => {
    expect(parseLink(panelLink("library", job).slice(1))).toMatchObject({ panel: "library", job });
    expect(parseLink(threadLink(thread).slice(1))).toMatchObject({ thread });
    expect(panelLink("activity", "not-a-uuid")).toBe("/?room=liber&panel=activity");
  });
});
