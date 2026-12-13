import type { JobWrite } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Limits, WorkspaceView } from "../model";
import { ScriptJobSection } from "../workspace-panel";
import type { WorkspaceArtifactTarget } from "../workspace-panel";

const MiB = 1024 * 1024;
const limits: Limits = {
  wallMs: 20_000,
  cpuSeconds: 15,
  memoryBytes: 384 * MiB,
  maxInputFiles: 2,
  maxInputBytes: 1024,
  maxScriptBytes: 512,
  maxCsvLines: 100,
  maxOutputFiles: 16,
  maxOutputBytes: 16 * MiB,
  maxLogBytes: 262_144,
};

const readyView: WorkspaceView = {
  capability: {
    state: "ready",
    script: { state: "ready", reason: null },
    render: { state: "untested", reason: null },
    checkedAt: "2026-12-13T10:00:00Z",
  },
  limits,
  running: false,
};

const untestedView: WorkspaceView = {
  ...readyView,
  capability: { ...readyView.capability, state: "untested", script: { state: "untested", reason: "Run self-test" } },
};

const STREAM: StreamRef = { stream: "thread", threadId: "0198c1f2-0000-7000-8000-000000000001" as never, spaceId: null };

const ARTIFACT: WorkspaceArtifactTarget = {
  id: "0198c1f2-0000-7000-8000-000000000002",
  kind: "table",
  title: "Q4 Expenses",
  headRev: 4,
  lifecycle: "live",
  needsReview: false,
  files: [
    { id: "file-csv", name: "expenses.csv", size: 2048 },
    { id: "file-png", name: "receipt.png", size: 4096 },
  ],
};

describe("ScriptJobSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gates submission strictly on script capability readiness", () => {
    const onSubmit = vi.fn(async (): Promise<JobWrite> => ({ job: { id: "job-1" } as never, replay: false }));
    const disabledHtml = renderToStaticMarkup(
      <ScriptJobSection view={untestedView} artifact={ARTIFACT} stream={STREAM} onSubmit={onSubmit} />,
    );
    expect(disabledHtml).toContain("Queue a script job");
    expect(disabledHtml).toContain("safety check has passed");
    expect(disabledHtml).toMatch(/disabled=""/);

    const readyHtml = renderToStaticMarkup(
      <ScriptJobSection view={readyView} artifact={ARTIFACT} stream={STREAM} onSubmit={onSubmit} />,
    );
    // Only CSV/JSON files appear in the Input file picker, never PNG images.
    expect(readyHtml).toContain("expenses.csv (2 KB)");
    expect(readyHtml).not.toContain("receipt.png");
    expect(readyHtml).toContain("Update this output as a new revision");
    expect(readyHtml).toContain("Rev 4");
  });

  it("hides Update-as-new-revision switch for prototype or archived artifacts", () => {
    const onSubmit = vi.fn(async (): Promise<JobWrite> => ({ job: { id: "job-1" } as never, replay: false }));
    const html = renderToStaticMarkup(
      <ScriptJobSection
        view={readyView}
        artifact={{ ...ARTIFACT, kind: "prototype" }}
        stream={STREAM}
        onSubmit={onSubmit}
      />,
    );
    expect(html).not.toContain("Update this output as a new revision");
  });
});
