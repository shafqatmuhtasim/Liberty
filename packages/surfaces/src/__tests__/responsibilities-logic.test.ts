import { describe, expect, it } from "vitest";
import { draftError, healthWords, presetPrompt, ruleOfForm, streamOrigin, usageWords } from "../liber/responsibilities/logic";

describe("composer preset", () => {
  it("reads ?prompt= as bounded plain text and nothing else", () => {
    expect(presetPrompt("?prompt=Keep%20my%20pipeline%20%20healthy")).toBe("Keep my pipeline healthy");
    expect(presetPrompt("?room=liber")).toBe("");
    expect(presetPrompt(`?prompt=${"x".repeat(900)}`)).toHaveLength(400);
  });
});

describe("reminder rules", () => {
  const base = { repeat: "once", date: "2026-12-14", time: "09:00", days: [1], day: 1, tz: "Europe/London" } as const;
  it("builds typed rules and never parses free text", () => {
    expect(ruleOfForm(base)).toEqual({ rule: { kind: "once", date: "2026-12-14", time: "09:00", tz: "Europe/London" } });
    expect(ruleOfForm({ ...base, repeat: "weekly", days: [5, 1] })).toEqual({ rule: { kind: "weekly", days: [1, 5], times: ["09:00"], tz: "Europe/London" } });
    expect(ruleOfForm({ ...base, repeat: "monthly", day: 31 })).toMatchObject({ rule: { kind: "monthly", day: 31 } });
    expect(ruleOfForm({ ...base, repeat: "daily" })).toMatchObject({ rule: { kind: "daily" } });
  });
  it("names what is missing", () => {
    expect(ruleOfForm({ ...base, time: "" })).toEqual({ error: "Pick a time." });
    expect(ruleOfForm({ ...base, date: "friday" })).toEqual({ error: "Pick a date." });
    expect(ruleOfForm({ ...base, repeat: "weekly", days: [] })).toEqual({ error: "Pick at least one day." });
    expect(ruleOfForm({ ...base, repeat: "monthly", day: 40 })).toEqual({ error: "Pick a day from 1 to 31." });
  });
});

describe("what the panel claims", () => {
  const now = Date.parse("2026-12-14T10:00:00Z");
  const health = { lastSuccessAt: "2026-12-14T09:50:00Z", lastFailure: null, consecutiveFailures: 0, expectedBy: null } as const;
  it("says a failed or overdue read is exactly that", () => {
    expect(healthWords({ ...health, state: "fresh" }, now)).toEqual({ tone: "accent", text: "Read 10 min ago" });
    expect(healthWords({ ...health, state: "stale" }, now).tone).toBe("attention");
    expect(healthWords({ ...health, state: "failed", lastFailure: "offline" }, now).text).toContain("Can’t read Zitemaker: offline");
    expect(healthWords({ ...health, state: "never", lastSuccessAt: null }, now).text).toBe("Not read yet");
  });
  it("summarises usage", () => {
    expect(usageWords([{ metric: "checks", used: 3, limit: 24 }, { metric: "followUps", used: 1, limit: 10 }])).toBe("3 of 24 reads · 1 of 10 follow-ups");
  });
  it("needs a whole draft or none", () => {
    expect(draftError("", "")).toBeNull();
    expect(draftError("Hi", "Checking in")).toBeNull();
    expect(draftError("Hi", "")).toContain("both");
  });
  it("keeps stream provenance as plain strings", () => {
    expect(streamOrigin({ stream: "companion" })).toEqual({ stream: "companion" });
  });
});
