import type { LedgerId, ProvenanceSource } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtifactWire } from "../../../shell/artifacts/model";
import { extractArtifactCitations, primeCitationArtifact, refreshCitationArtifact, useOpenCitation } from "../../../shell/reply-citations";
import { setArtifactPreviewCache } from "../../../shell/widgets/file-previews";
import { JobReceipt } from "../job-receipt";
import { JobsProvider } from "../runtime";
import { createJobsStore } from "../store";
import { THREAD, fakeClient, job } from "./fixtures";

const split = vi.hoisted(() => ({ tabs: [] as const, openSplitTab: vi.fn() }));
vi.mock("../../../shell/split-context", () => ({ useOptionalSplit: () => split }));

const MESSAGE = "ledger-1" as LedgerId;

const source = (name: string, status: ProvenanceSource["status"] = "read"): ProvenanceSource => ({ url: `https://${name}.test/`, title: `${name} page`, observedAt: status === "read" ? "2026-12-12" : null, status });
const artifact = (sources: readonly ProvenanceSource[]) => ({ id: "art-1", title: "Sites report", lifecycle: "live", sources }) as unknown as ArtifactWire;
const interleaved = artifact([source("alpha"), source("broken", "failed"), source("beta"), source("queued", "unread"), source("gamma")]);

function receipt(kind = "research") {
  const client = fakeClient();
  const store = createJobsStore(client);
  store.open();
  const made = job({ id: "mine", kind, status: "done", result: { title: "Sites report", body: "Fixed [1].", artifactId: "art-1" } });
  client.follower?.onChanges({ cursor: 1, jobs: [{ ...made, result: { ...made.result!, ledgerId: MESSAGE } }] });
  return renderToStaticMarkup(
    <JobsProvider store={store}>
      <JobReceipt messageId={MESSAGE} stream={THREAD} />
    </JobsProvider>,
  );
}

const named = (html: string) => [...html.matchAll(/Source (\d+): <\/span>([^<]*)/g)].map((m) => `${m[1]!} ${m[2]!}`);

const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  setArtifactPreviewCache("art-1", { status: "unavailable" });
  primeCitationArtifact(interleaved, true);
});

afterEach(() => {
  setArtifactPreviewCache(null);
  primeCitationArtifact(null, true);
  split.openSplitTab.mockClear();
  vi.unstubAllGlobals();
});

describe("sources under a research receipt", () => {
  it("numbers only the pages that were read", () => {
    const out = receipt();
    expect(named(out)).toEqual(["1 alpha page", "2 beta page", "3 gamma page"]);
    expect(out).not.toContain("Source 4");
    expect(out).not.toContain("broken page");
    expect(out).not.toContain("queued page");
  });

  it("opens the source's real position in the saved list, past the failed ones", () => {
    function Probe() {
      const open = useOpenCitation();
      extractArtifactCitations(interleaved).forEach(open);
      return null;
    }
    renderToStaticMarkup(<Probe />);
    expect(split.openSplitTab.mock.calls.map(([target]) => (target as { sourceIndex: number }).sourceIndex)).toEqual([0, 2, 4]);
  });

  it("shows the first four and says how many more there are", () => {
    primeCitationArtifact(artifact(["a", "b", "c", "d", "e", "f"].map((name) => source(name))), true);
    const out = receipt();
    expect(named(out)).toEqual(["1 a page", "2 b page", "3 c page", "4 d page"]);
    expect(out).toContain("Show all 6 sources");
  });

  it("lists none for a file another kind of job wrote, or when nothing was read", () => {
    expect(receipt("artifact")).not.toContain("Sources");
    primeCitationArtifact(artifact([source("broken", "failed")]), true);
    expect(receipt()).not.toContain("Sources");
  });

  it.each([
    ["was deleted", 404, { error: "gone" }],
    ["was archived", 200, { artifact: { ...interleaved, lifecycle: "archived" } }],
  ])("drops the sources once the file %s", async (_what, status, body) => {
    answer(status, body);
    expect(await refreshCitationArtifact("art-1")).toBeNull();
    expect(named(receipt())).toEqual([]);
  });

  it("keeps the last copy when the read merely fails", async () => {
    answer(500, { error: "busy" });
    expect(await refreshCitationArtifact("art-1")).not.toBeNull();
    expect(named(receipt())[0]).toBe("1 alpha page");
  });
});
