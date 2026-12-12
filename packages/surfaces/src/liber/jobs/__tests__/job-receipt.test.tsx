import type { LedgerId } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { setArtifactPreviewCache } from "../../../shell/widgets/file-previews";
import { JobReceipt, boundJobs } from "../job-receipt";
import { JobsProvider } from "../runtime";
import { createJobsStore } from "../store";
import { THREAD, fakeClient, job } from "./fixtures";

const MESSAGE = "ledger-1" as LedgerId;

/** A finished job whose result was written into `ledgerId`. */
function finished(id: string, ledgerId: string | undefined, artifactId: string | null = null) {
  const made = job({ id, status: "done", result: { title: "Sites report", body: "Three clinics.", artifactId } });
  return { ...made, result: { ...made.result!, ...(ledgerId ? { ledgerId: ledgerId as LedgerId } : {}) } };
}

function render(...jobs: ReturnType<typeof job>[]) {
  const client = fakeClient();
  const store = createJobsStore(client);
  store.open();
  client.follower?.onChanges({ cursor: 1, jobs });
  return renderToStaticMarkup(
    <JobsProvider store={store}>
      <JobReceipt messageId={MESSAGE} stream={THREAD} />
    </JobsProvider>,
  );
}

afterEach(() => {
  setArtifactPreviewCache(null);
});

describe("job receipt", () => {
  it("binds a job to a message only by the ledger id on its result", () => {
    const jobs = [finished("mine", MESSAGE), finished("other", "ledger-2"), finished("unbound", undefined), job({ id: "running" })];
    expect(boundJobs(jobs, MESSAGE).map((each) => each.id)).toEqual(["mine"]);
  });

  it("draws nothing under a message no job wrote", () => {
    expect(render(finished("other", "ledger-2", "art-1"))).toBe("");
  });

  it("offers the run, and the file it made", () => {
    setArtifactPreviewCache("art-1", { status: "unavailable" });
    const out = render(finished("mine", MESSAGE, "art-1"));
    expect(out).toContain("Made for you");
    expect(out).toContain('aria-label="View run: research"');
  });

  it("offers only the run when the result is words", () => {
    const out = render(finished("mine", MESSAGE));
    expect(out).toContain("View run");
    expect(out).not.toContain("Made for you");
  });
});
