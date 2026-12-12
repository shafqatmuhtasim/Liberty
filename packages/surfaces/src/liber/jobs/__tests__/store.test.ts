import { describe, expect, it } from "vitest";
import { createJobsStore } from "../store";
import { SPACE, THREAD, down, fakeClient, instant, job, refused } from "./fixtures";

const ID = "11111111-1111-4111-8111-111111111111";
const make = () => {
  const client = fakeClient();
  let n = 0;
  const store = createJobsStore(client, { sleep: instant, newId: () => `note-${String(++n)}` });
  return { client, store };
};
const request = { kind: "research", text: "find the pricing pages", stream: THREAD, spaceId: null, clientMessageId: ID } as const;

describe("following", () => {
  it("shows the newest job first and keeps the newer copy when an older one arrives late", () => {
    const { client, store } = make();
    store.open();
    client.follower?.onLink("live");
    client.follower?.onChanges({ cursor: 3, jobs: [job({ id: "a", updatedAt: "2026-12-12T10:01:00.000Z" }), job({ id: "b", updatedAt: "2026-12-12T10:03:00.000Z" })] });
    client.follower?.onChanges({ cursor: 4, jobs: [job({ id: "a", status: "done", updatedAt: "2026-12-12T10:05:00.000Z" })] });
    client.follower?.onChanges({ cursor: 5, jobs: [job({ id: "a", status: "running", updatedAt: "2026-12-12T10:02:00.000Z" })] });
    const snap = store.snapshot();
    expect(snap.jobs.map((j) => [j.id, j.status])).toEqual([["a", "done"], ["b", "running"]]);
    expect(snap).toMatchObject({ loaded: true, link: "live" });
  });

  it("opens one stream for any number of screens and closes it with the last, resuming from the cursor", () => {
    const { client, store } = make();
    const first = store.open();
    const second = store.open();
    expect(client.calls.filter((c) => c.name === "follow")).toHaveLength(1);
    client.follower?.onChanges({ cursor: 9, jobs: [job()] });
    first();
    first();
    expect(client.stopped).toBe(0);
    second();
    expect(client.stopped).toBe(1);
    store.open();
    expect(client.calls.filter((c) => c.name === "follow").map((c) => c.args[0])).toEqual([0, 9]);
  });

  it("never stops a job just because the screen is closed", () => {
    const { client, store } = make();
    store.open()();
    expect(client.calls.some((c) => c.name === "stop")).toBe(false);
  });

  it("tells subscribers when something changes", () => {
    const { client, store } = make();
    let hits = 0;
    const off = store.subscribe(() => (hits += 1));
    store.open();
    client.follower?.onChanges({ cursor: 1, jobs: [job()] });
    off();
    client.follower?.onChanges({ cursor: 2, jobs: [job({ id: "x" })] });
    expect(hits).toBe(1);
  });
});

describe("submitting", () => {
  it("sends the same client message id again after a lost answer, and adds the job once", async () => {
    const { client, store } = make();
    client.script("submit", down(), refused("slow", 502));
    await store.submit(request);
    const sent = client.calls.filter((c) => c.name === "submit").map((c) => (c.args[0] as { clientMessageId: string }).clientMessageId);
    expect(sent).toEqual([ID, ID, ID]);
    expect(store.snapshot().jobs).toHaveLength(1);
  });

  it("gives up after the waits are used, and does not retry what retrying cannot fix", async () => {
    const { client, store } = make();
    client.script("submit", down(), down(), down());
    await expect(store.submit(request)).rejects.toMatchObject({ status: 0 });
    expect(client.calls.filter((c) => c.name === "submit")).toHaveLength(3);
    client.calls.length = 0;
    client.script("submit", refused("background jobs are paused on this server", 503));
    await expect(store.submit(request)).rejects.toMatchObject({ message: "background jobs are paused on this server", retryable: false });
    expect(client.calls.filter((c) => c.name === "submit")).toHaveLength(1);
  });

  it("refuses empty, oversized and id-less requests before they leave the device", async () => {
    const { client, store } = make();
    await expect(store.submit({ ...request, text: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(store.submit({ ...request, text: "x".repeat(20_001) })).rejects.toMatchObject({ status: 400 });
    await expect(store.submit({ ...request, clientMessageId: " " })).rejects.toMatchObject({ status: 400 });
    expect(client.calls).toHaveLength(0);
  });

  it("carries the Space of the conversation it was asked in", async () => {
    const { client, store } = make();
    await store.submit({ ...request, stream: SPACE, spaceId: "space-1" });
    expect(client.calls[0]?.args[0]).toMatchObject({ stream: SPACE, spaceId: "space-1" });
  });
});

describe("acting on a job", () => {
  it("steers with one id per note and reuses it when the send is retried", async () => {
    const { client, store } = make();
    client.script("steer", down());
    expect(await store.steer("job-1", "  focus on 2025  ")).toBe(true);
    expect(await store.steer("job-1", "and prices")).toBe(true);
    const steers = client.calls.filter((c) => c.name === "steer").map((c) => c.args);
    expect(steers).toEqual([
      ["job-1", { clientMessageId: "note-1", text: "focus on 2025" }],
      ["job-1", { clientMessageId: "note-1", text: "focus on 2025" }],
      ["job-1", { clientMessageId: "note-2", text: "and prices" }],
    ]);
    expect(await store.steer("job-1", "   ")).toBe(false);
  });

  it("stops only when asked, and shows the stopped job", async () => {
    const { client, store } = make();
    store.open();
    client.follower?.onChanges({ cursor: 1, jobs: [job()] });
    expect(await store.stop("job-1")).toBe(true);
    expect(client.calls.filter((c) => c.name === "stop")).toHaveLength(1);
    expect(store.snapshot().jobs[0]?.status).toBe("stopped");
  });

  it("ignores a second press while the first is in flight", async () => {
    const { client, store } = make();
    const first = store.retry("job-1");
    expect(store.snapshot().busy.has("job-1")).toBe(true);
    expect(await store.retry("job-1")).toBe(false);
    expect(await first).toBe(true);
    expect(client.calls.filter((c) => c.name === "retry")).toHaveLength(1);
    expect(store.snapshot().busy.size).toBe(0);
  });

  it("says why an action failed, takes the job the server returned, and can dismiss the notice", async () => {
    const { client, store } = make();
    client.script("steer", Object.assign(refused("finished", 409), { job: job({ status: "done" }) }));
    expect(await store.steer("job-1", "too late")).toBe(false);
    expect(store.snapshot().notice).toBe("finished");
    expect(store.snapshot().jobs[0]?.status).toBe("done");
    store.dismissNotice();
    expect(store.snapshot().notice).toBeNull();
  });

  it("never lets a raw error through as the notice", async () => {
    const { client, store } = make();
    client.script("stop", new Error("ECONNRESET 10.0.0.5:5432 secret"));
    await store.stop("job-1");
    expect(store.snapshot().notice).toBe("Something went wrong. Try again.");
  });

  it("marks seen without bothering the person when it fails", async () => {
    const { client, store } = make();
    client.script("seen", down());
    expect(await store.seen("job-1")).toBe(false);
    expect(store.snapshot().notice).toBeNull();
  });

  it("fetches a job it does not hold, once", async () => {
    const { client, store } = make();
    client.script("get", job({ id: "old", status: "done" }));
    await store.load("old");
    await store.load("old");
    expect(client.calls.filter((c) => c.name === "get")).toHaveLength(1);
    expect(store.snapshot().jobs.map((j) => j.id)).toEqual(["old"]);
  });
});
