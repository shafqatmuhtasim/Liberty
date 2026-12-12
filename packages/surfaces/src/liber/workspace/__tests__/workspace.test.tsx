import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceApiError, workspaceApi } from "../api";
import { STARTER_SCRIPT, canRun, failureOf, failureWord, formatBytes, newRunId, previewOf, problemsOf, stateHelp, withFile } from "../model";
import type { Limits, RunResult, WorkspaceView } from "../model";
import { runOutcome } from "../use-workspace";
import type { WorkspaceState } from "../use-workspace";
import { WorkspacePanel } from "../workspace-panel";

const MiB = 1024 * 1024;
const limits: Limits = {
  wallMs: 20_000,
  cpuSeconds: 15,
  memoryBytes: 384 * MiB,
  maxInputFiles: 2,
  maxInputBytes: 1024,
  maxScriptBytes: 512,
  maxCsvLines: 3,
  maxOutputFiles: 16,
  maxOutputBytes: 16 * MiB,
  maxLogBytes: 262_144,
};

const view = (state: "ready" | "disabled" | "unavailable" | "untested", running = false): WorkspaceView => ({
  capability: { state, script: { state, reason: state === "ready" ? null : "why not" }, render: { state: "untested", reason: null }, checkedAt: null },
  limits,
  running,
});

const result = (text: string): RunResult => ({
  requestId: null,
  stdout: "ok\n",
  stderr: "",
  durationMs: 1200,
  outputs: [{ name: "total.csv", sha256: "a".repeat(64), size: text.length, base64: btoa(text) }],
});

describe("run checks", () => {
  it("uses the server's ceilings to say what is wrong before anything is sent", () => {
    expect(problemsOf("x", [], limits)).toEqual([]);
    expect(problemsOf("  ", [], limits)).toEqual(["Write a script first"]);
    expect(problemsOf("x".repeat(513), [], limits)).toEqual(["The script is over 512 B"]);
    const many = [{ name: "a.csv", content: "1" }, { name: "b.csv", content: "1" }, { name: "c.csv", content: "1" }];
    expect(problemsOf("x", many, limits)).toContain("At most 2 files");
    expect(problemsOf("x", [{ name: "a.csv", content: "x".repeat(1025) }], limits)).toEqual(["The files are over 1 KB together"]);
    expect(problemsOf("x", [{ name: "../a.csv", content: "1" }], limits)[0]).toMatch(/plain name/);
    expect(problemsOf("x", [{ name: "a.csv", content: "1\n2\n3\n4\n" }], limits)).toEqual(["a.csv has more than 3 lines"]);
    expect(problemsOf("x", [{ name: "a.bin", content: "a\0b" }], limits)).toEqual(["a.bin is not a text file"]);
  });

  it("replaces a file of the same name instead of sending two", () => {
    const next = withFile([{ name: "Sales.csv", content: "old" }, { name: "b.txt", content: "b" }], { name: "sales.csv", content: "new" });
    expect(next).toEqual([{ name: "b.txt", content: "b" }, { name: "sales.csv", content: "new" }]);
  });

  it("offers a starter script that stays inside the sandbox's paths", () => {
    expect(STARTER_SCRIPT).toContain('"/work/in"');
    expect(STARTER_SCRIPT).toContain("/work/out/totals.csv");
    expect(STARTER_SCRIPT).not.toMatch(/child_process|fetch\(|require\("node:net"\)/);
  });

  it("allows a run only while the server says ready and idle", () => {
    expect(canRun(view("ready"))).toBe(true);
    expect(canRun(view("ready", true))).toBe(false);
    for (const state of ["disabled", "unavailable", "untested"] as const) expect(canRun(view(state))).toBe(false);
    expect(canRun(null)).toBe(false);
  });

  it("makes a v4 uuid the server will accept, without randomUUID", () => {
    expect(newRunId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newRunId()).not.toBe(newRunId());
  });
});

describe("wording", () => {
  it("formats sizes and previews only readable text", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(384 * MiB)).toBe("384 MB");
    expect(previewOf({ name: "a", sha256: "", size: 3, base64: btoa("a,b") })).toBe("a,b");
    expect(previewOf({ name: "a", sha256: "", size: 3, base64: btoa("\u0000\u0001") })).toBeNull();
    expect(previewOf({ name: "a", sha256: "", size: 3, base64: btoa("\xff\xfe") })).toBeNull();
    expect(previewOf({ name: "a", sha256: "", size: 1_000_000, base64: "" })).toBeNull();
  });

  it("names why a run stopped, and explains every state", () => {
    expect(failureWord("timeout")).toMatch(/too long/);
    expect(failureWord("resource_limit")).toMatch(/more CPU, memory or disk/);
    expect(failureWord("busy")).toMatch(/Another script/);
    expect(failureWord("anything-else")).toBe("The run could not finish.");
    expect(stateHelp("disabled")).toMatch(/Nothing you enter here is run/);
    expect(failureOf(503, { error: { code: "not_ready", message: "no self-test" } })).toEqual({ code: "not_ready", message: "no self-test" });
    expect(failureOf(400, { error: "body is too large" })).toEqual({ code: "invalid", message: "body is too large" });
    expect(failureOf(401, null).code).toBe("unauthorized");
  });
});

describe("workspace API client", () => {
  it("posts a run with its id and parses the result, and sends cancel to its own route", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const api = workspaceApi((async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify(url.endsWith("/script") ? { result: result("1") } : { cancelled: true }), { status: 200 });
    }) as unknown as typeof fetch);
    const out = await api.run("11111111-1111-4111-8111-111111111111", "x", [{ name: "a.csv", content: "1" }]);
    expect(out.outputs[0]?.name).toBe("total.csv");
    expect(seen[0]?.url).toBe("/api/v1/library/workspace/script");
    expect(JSON.parse(String(seen[0]?.init.body))).toEqual({ requestId: "11111111-1111-4111-8111-111111111111", script: "x", inputs: [{ name: "a.csv", content: "1" }] });
    await api.cancel("11111111-1111-4111-8111-111111111111");
    expect(seen[1]?.url).toBe("/api/v1/library/workspace/script/11111111-1111-4111-8111-111111111111/cancel");
  });

  it("raises the server's code and message for a refused run", async () => {
    const api = workspaceApi((async () => new Response(JSON.stringify({ error: { code: "timeout", message: "the run took longer than its time limit" } }), { status: 422 })) as unknown as typeof fetch);
    const error = await api.run("11111111-1111-4111-8111-111111111111", "x", []).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkspaceApiError);
    expect((error as WorkspaceApiError).failure).toEqual({ code: "timeout", message: "the run took longer than its time limit" });
  });
});

describe("a failed run", () => {
  const apply = (state: WorkspaceState, patch: Partial<WorkspaceState>): WorkspaceState => ({ ...state, ...patch });
  const blank: WorkspaceState = { view: null, loadError: null, checking: false, running: false, failure: null, kept: null };

  it("keeps the last good result and says why the new run failed", async () => {
    const good = workspaceApi((async () => new Response(JSON.stringify({ result: result("total,42") }), { status: 200 })) as unknown as typeof fetch);
    const bad = workspaceApi((async () => new Response(JSON.stringify({ error: { code: "resource_limit", message: "over memory" } }), { status: 422 })) as unknown as typeof fetch);
    const after1 = apply(blank, await runOutcome(good, "id-1", "x", [{ name: "a.csv", content: "1" }], () => new Date("2026-12-12T10:00:00Z")));
    expect(after1.kept).toMatchObject({ at: "2026-12-12T10:00:00.000Z", inputs: ["a.csv"] });
    expect(after1.failure).toBeNull();

    const after2 = apply(after1, await runOutcome(bad, "id-2", "x", []));
    expect(after2.failure).toEqual({ code: "resource_limit", message: "over memory" });
    expect(after2.kept).toBe(after1.kept);

    const after3 = apply(after2, await runOutcome(good, "id-3", "x", []));
    expect(after3.failure).toBeNull();
    expect(after3.kept).not.toBe(after1.kept);
  });

  it("reports a network failure as a failure, not an exception", async () => {
    const down = workspaceApi((async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch);
    expect(await runOutcome(down, "id", "x", [])).toEqual({ failure: { code: "internal", message: "Failed to fetch" } });
  });
});

describe("workspace screen", () => {
  it("renders its first paint with the runner, its limits waiting on the server, and no result yet", () => {
    const html = renderToStaticMarkup(<WorkspacePanel />);
    for (const text of ["Script runner", "Run a script", "Checking the server", "Check again", "Run script"]) expect(html).toContain(text);
    expect(html).not.toContain("Output files");
    expect(html).toMatch(/type="submit" disabled=""/);
  });
});
