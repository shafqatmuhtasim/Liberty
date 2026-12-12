import { describe, expect, it } from "vitest";
import { completions, reportTitle } from "../job-completions";
import { createJobsStore } from "../store";
import { fakeClient, instant, job } from "./fixtures";

const report = { title: "Price research", body: "…", artifactId: "a1" };
const followed = new Map([["job-1", "companion"]]);

describe("opening a finished report", () => {
  it("opens it once it is done, in the conversation that asked for it", () => {
    const out = completions(followed, [job({ status: "done", result: report })], "companion");
    expect(out).toEqual({ finished: ["job-1"], open: [{ artifactId: "a1", title: "Price research" }] });
  });

  it("waits while the job is still working or not yet listed", () => {
    expect(completions(followed, [job({ status: "running" })], "companion")).toEqual({ finished: [], open: [] });
    expect(completions(followed, [], "companion")).toEqual({ finished: [], open: [] });
  });

  it("opens nothing from another conversation, from outside Liber, or without a saved report", () => {
    const done = [job({ status: "done", result: report })];
    expect(completions(followed, done, "space:s1")).toEqual({ finished: ["job-1"], open: [] });
    expect(completions(followed, done, null)).toEqual({ finished: ["job-1"], open: [] });
    expect(completions(followed, [job({ status: "done", result: { title: "Words", body: "…" } })], "companion").open).toEqual([]);
    expect(completions(followed, [job({ status: "failed" })], "companion")).toEqual({ finished: ["job-1"], open: [] });
  });

  it("never opens a job this visit did not start, however new or unread it is", () => {
    const other = job({ id: "job-2", status: "done", seen: false, result: report });
    expect(completions(followed, [other], "companion")).toEqual({ finished: [], open: [] });
    expect(completions(new Map(), [other], "companion").open).toEqual([]);
  });

  it("names a report without a title plainly, and keeps a long title to one short line", () => {
    expect(reportTitle(job({ result: { title: "  ", body: "" } }))).toBe("Report");
    expect(reportTitle(job({ result: { title: `${"long ".repeat(40)}\nend`, body: "" } })).length).toBeLessThanOrEqual(60);
  });

  it("gets the accepted job back from the store, so it can be followed", async () => {
    const store = createJobsStore(fakeClient(), { sleep: instant });
    const write = await store.submit({ kind: "research", text: "Look into it", stream: { stream: "companion" }, spaceId: null, clientMessageId: "m1" });
    expect(write).toMatchObject({ job: { id: "made" }, replay: false });
  });
});
