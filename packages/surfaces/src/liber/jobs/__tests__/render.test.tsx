import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityPanel } from "../activity-panel";
import { JobFeed } from "../job-feed";
import { ResultView } from "../job-parts";
import { JobsProvider, setAppJobsStore, submitJob } from "../runtime";
import { createJobsStore } from "../store";
import type { JobsStore } from "../store";
import { kindLabel } from "../view";
import { OTHER, THREAD, fakeClient, job } from "./fixtures";

const NOW = Date.now();
const recent = (ms = 60_000) => new Date(NOW - ms).toISOString();

function loaded(...jobs: ReturnType<typeof job>[]) {
  const client = fakeClient();
  const store = createJobsStore(client);
  store.open();
  client.follower?.onLink("live");
  client.follower?.onChanges({ cursor: 1, jobs });
  return store;
}
const html = (store: JobsStore, node: ReactNode) => renderToStaticMarkup(<JobsProvider store={store}>{node}</JobsProvider>);

const HOSTILE = '<script>alert(1)</script> <img src=x onerror=alert(1)> [pwn](javascript:alert(1)) https://evil.example.net/x http://169.254.169.254/latest';

describe("ActivityPanel", () => {
  it("lists every job with its progress and the actions that fit its state", () => {
    const store = loaded(
      job({ id: "w", progress: "Read page 3 of 9", updatedAt: recent(5_000) }),
      job({ id: "f", status: "failed", error: "The site refused us", updatedAt: recent(10_000) }),
      job({ id: "d", status: "done", seen: true, result: { title: "Pricing brief", body: "Done." }, updatedAt: recent(20_000) }),
      job({ id: "s", status: "stopped", stream: OTHER, updatedAt: recent(30_000) }),
    );
    const out = html(store, <ActivityPanel stream={THREAD} />);
    expect(out).toContain("Read page 3 of 9");
    expect(out).toContain("The site refused us");
    expect(out).toContain("Steer");
    expect(out).toContain("Stop");
    expect(out).toContain("Retry");
    expect(out).toContain("View result");
    expect(out.match(/This chat/g)).toHaveLength(3);
    expect(out.match(/Retry/g)).toHaveLength(1);
    expect(out.match(/>Stop</g)).toHaveLength(1);
    expect(out).not.toContain("Pricing brief");
  });

  it("says so when nothing has ever run, and not before the first answer arrives", () => {
    expect(html(loaded(), <ActivityPanel stream={THREAD} />)).toContain("Nothing running");
    expect(html(createJobsStore(fakeClient()), <ActivityPanel stream={THREAD} />)).not.toContain("Nothing running");
  });

  it("never renders what a job wrote as markup or as a link, and labels sources by their real host", () => {
    const store = loaded(
      job({ id: "bad", progress: HOSTILE, error: null, kind: "<script>x</script>", updatedAt: recent(1_000) }),
    );
    const out = html(store, <ActivityPanel stream={THREAD} />);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("Background job");
    expect(out).not.toContain("href=\"javascript:");
  });

  it("opens a result as quoted outside words with safe source chips, even when the body is hostile", () => {
    const store = loaded(job({ id: "d", status: "done", seen: true, result: { title: HOSTILE, body: HOSTILE, artifactId: "art-1" } }));
    // Results start closed in the panel; the open view is the same ResultView the row shows.
    expect(html(store, <ActivityPanel stream={THREAD} />)).not.toContain("evil.example.net");
    const [only] = store.snapshot().jobs;
    const out = html(store, <ResultView job={only as ReturnType<typeof job>} />);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out.match(/<a /g)).toHaveLength(2);
    expect(out).toContain('href="https://evil.example.net/x"');
    expect(out).toContain('rel="noopener noreferrer nofollow ugc"');
    expect(out).toMatch(/referrerpolicy="no-referrer"/i);
    expect(out).toContain('href="/?room=liber&amp;panel=library&amp;artifact=art-1"');
    expect(out).not.toMatch(/href="[^"]*(?:169\.254|javascript:)/);
    expect(out).toContain("Written from outside content");
  });
});

describe("JobFeed", () => {
  it("draws nothing when nothing is working or waiting to be read in this conversation", () => {
    expect(html(loaded(), <JobFeed stream={THREAD} />)).toBe("");
    expect(html(loaded(job({ id: "x", stream: OTHER })), <JobFeed stream={THREAD} />)).toBe("");
    expect(html(loaded(job({ id: "old", status: "done", seen: true, result: { title: "t", body: "b" } })), <JobFeed stream={THREAD} />)).toBe("");
  });

  it("shows working jobs with a Stop, then the latest finished one with a way to open it", () => {
    const store = loaded(
      job({ id: "w", progress: "Reading sources" }),
      job({ id: "d", status: "done", finishedAt: recent(5 * 60_000), updatedAt: recent(5 * 60_000), result: { title: "Pricing brief", body: "b", artifactId: "art-2" } }),
    );
    const out = html(store, <JobFeed stream={THREAD} />);
    expect(out).toContain("Reading sources");
    expect(out).toContain('aria-label="Stop research"');
    expect(out).toContain("Research ready");
    expect(out).toContain("Pricing brief");
    expect(out).toContain('href="/?room=liber&amp;panel=library&amp;artifact=art-2"');
    expect(out).toContain('aria-label="Dismiss"');
  });

  it("drops a finished job that is stale or already seen", () => {
    const stale = loaded(job({ id: "d", status: "done", finishedAt: recent(7 * 3_600_000), updatedAt: recent(7 * 3_600_000), result: { title: "t", body: "b" } }));
    expect(html(stale, <JobFeed stream={THREAD} />)).toBe("");
  });
});

describe("script job labeling & submission", () => {
  it("labels script jobs as Script and forwards OperatorJobOptions through submitJob", async () => {
    expect(kindLabel("script")).toBe("Script");
    const client = fakeClient();
    const store = createJobsStore(client);
    setAppJobsStore(store);
    try {
      await submitJob({
        kind: "script",
        text: "Summarize monthly totals",
        stream: THREAD,
        clientMessageId: "cid-1",
        artifactId: "art-9",
        expectedRevision: 3,
        inputFile: { artifactId: "art-9", fileId: "file-2" },
      });
      const submitted = client.calls.find((c) => c.name === "submit")?.args[0];
      expect(submitted).toMatchObject({
        kind: "script",
        text: "Summarize monthly totals",
        clientMessageId: "cid-1",
        artifactId: "art-9",
        expectedRevision: 3,
        inputFile: { artifactId: "art-9", fileId: "file-2" },
      });
    } finally {
      setAppJobsStore(null);
    }
  });
});
