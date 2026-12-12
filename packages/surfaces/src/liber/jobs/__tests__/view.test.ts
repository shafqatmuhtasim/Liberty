import { describe, expect, it } from "vitest";
import { ago, canRetry, canSteer, canStop, kindLabel, needsSeen, partition, pendingSeen, stepNote, toneOf, until } from "../view";
import { job } from "./fixtures";

const NOW = Date.parse("2026-12-12T12:00:00.000Z");

describe("labels and tones", () => {
  it("never shows a kind the app does not know as the server wrote it", () => {
    expect(kindLabel("research")).toBe("Research");
    expect(kindLabel("<img src=x onerror=alert(1)>")).toBe("Background job");
  });

  it("marks a finished job as new until it has been seen", () => {
    expect(toneOf(job({ status: "done", seen: false }))).toBe("attention");
    expect(toneOf(job({ status: "done", seen: true }))).toBe("positive");
    expect(toneOf(job({ status: "running" }))).toBe("live");
    expect(toneOf(job({ status: "waiting_capacity" }))).toBe("accent");
    expect(toneOf(job({ status: "stopped" }))).toBe("quiet");
  });

  it("tells time plainly", () => {
    expect(ago("2026-12-12T11:59:40.000Z", NOW)).toBe("just now");
    expect(ago("2026-12-12T11:55:00.000Z", NOW)).toBe("5m ago");
    expect(ago("2026-12-12T09:00:00.000Z", NOW)).toBe("3h ago");
    expect(ago("garbage", NOW)).toBe("");
    expect(until("2026-12-12T12:05:00.000Z", NOW)).toBe("in 5m");
    expect(until("2026-12-12T11:00:00.000Z", NOW)).toBe("soon");
  });
});

describe("what can be done", () => {
  it("steers and stops working jobs, retries only failed ones, and never revives a stopped one", () => {
    for (const status of ["queued", "running", "waiting_capacity"] as const) {
      expect([canSteer({ status }), canStop({ status }), canRetry({ status })]).toEqual([true, true, false]);
    }
    expect(canRetry({ status: "failed" })).toBe(true);
    for (const status of ["done", "stopped", "forgotten"] as const) expect([canSteer({ status }), canStop({ status }), canRetry({ status })]).toEqual([false, false, false]);
  });

  it("says when a steering note has not been applied yet, and when a step is being retried", () => {
    expect(stepNote(job({ stepsDone: 3 }), NOW)).toBe("step 3");
    expect(stepNote(job({ revision: 2, checkpointRevision: 1, stepsDone: 3, attempt: 2 }), NOW)).toBe("step 3 · applying your note · attempt 2");
    expect(stepNote(job({ status: "waiting_capacity", runAfter: "2026-12-12T12:10:00.000Z" }), NOW)).toBe("next try in 10m");
    expect(stepNote(job({ status: "done", stepsDone: 4 }), NOW)).toBe("");
  });
});

describe("marking seen", () => {
  const done = job({ id: "a", status: "done" });
  const seen = job({ id: "b", status: "done", seen: true });
  const running = job({ id: "c" });

  it("asks once per job, only for finished unseen jobs that are on screen", () => {
    const wanted = new Set(["a", "b", "c", "gone"]);
    expect(pendingSeen([done, seen, running], wanted, new Set())).toEqual(["a"]);
    expect(pendingSeen([done, seen, running], wanted, new Set(["a"]))).toEqual([]);
    expect(pendingSeen([done], new Set(), new Set())).toEqual([]);
    expect(needsSeen(job({ status: "failed" }))).toBe(true);
    expect(needsSeen(job({ status: "stopped" }))).toBe(false);
  });

  it("splits working jobs from the rest and keeps their order", () => {
    const { working, finished } = partition([running, done, seen]);
    expect(working.map((j) => j.id)).toEqual(["c"]);
    expect(finished.map((j) => j.id)).toEqual(["a", "b"]);
  });
});
