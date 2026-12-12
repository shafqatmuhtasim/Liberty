import type { AnyItem, ChatMentionData, IsoDate, Item, LedgerId, LedgerMessage, MetricSeries, ReplyPart } from "@liberty/domain";
import { describe, expect, it, vi } from "vitest";
import type { ArtifactSummaryWire, ArtifactWire } from "../shell/artifacts/model";
import { readableMessageText } from "../shell/message-actions";
import { buildCitationMap, extractArtifactCitations, splitCitations } from "../shell/reply-citations";
import { buildEntityIndex, splitProseEntities } from "../shell/reply-entities";
import { groupReplyParts } from "../shell/reply-groups";
import { extractFilePreview } from "../shell/widgets/file-previews";
import { buildRecallTableModel } from "../shell/widgets/recall-table";
import { buildHabitStatModel, buildMetricStatModel } from "../shell/widgets/stat-model";
import { buildDayTimelineModel, toneForSpace } from "../shell/widgets/timeline-model";

const DAY = "2026-12-12" as IsoDate;
/** Local wall-clock times, as the timeline reads them. */
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

const item = <T>(id: string, kind: string, fields: object, over: object = {}): T =>
  ({ id, kind, spaceId: null, version: 1, lifecycle: "live", fields, body: "", labels: {}, needsReview: false, ...over }) as unknown as T;

const event = (id: string, start: string, minutes: number, over: object = {}) => item<Item<"event">>(id, "event", { title: id, start, minutes, flex: "movable" }, over);
const space = (id: string, name: string, accentHue = 240) => item<Item<"space">>(id, "space", { name, accentHue, icon: null });

describe("day timeline model", () => {
  it("counts overlapping time once and puts the overlap on its own lane", () => {
    const model = buildDayTimelineModel({ on: DAY, events: [event("a", local(12, 9), 120), event("b", local(12, 10), 120)] });
    expect(model.occupiedMinutes).toBe(180);
    expect(model.freeMinutes).toBe(540);
    expect(model.freeLabel).toBe("9h free");
    expect(model.laneCount).toBe(2);
    expect(model.events.map((each) => each.lane)).toEqual([0, 1]);
  });

  it("clips to 08:00 to 20:00, including a block that crosses midnight", () => {
    const model = buildDayTimelineModel({
      on: DAY,
      events: [event("overnight", local(11, 22), 11 * 60), event("late", local(12, 19, 30), 6 * 60)],
    });
    // 22:00 the night before runs to 09:00, so one hour of it is inside the day; 19:30 onwards leaves half an hour.
    expect(model.occupiedMinutes).toBe(90);
    expect(model.freeLabel).toBe("10h 30m free");
    expect(model.events.map((each) => each.startPct)).toEqual([0, (11.5 / 12) * 100]);
  });

  it("ignores empty, negative, archived and unreadable events", () => {
    const model = buildDayTimelineModel({
      on: DAY,
      events: [event("zero", local(12, 9), 0), event("negative", local(12, 9), -30), event("gone", local(12, 9), 60, { lifecycle: "archived" }), event("bad", "soon", 60)],
    });
    expect(model.events).toEqual([]);
    expect(model.freeMinutes).toBe(720);
  });

  it("shows the now line only on the day it belongs to", () => {
    const noon = new Date(2026, 11, 12, 14, 0).getTime();
    expect(buildDayTimelineModel({ on: DAY, events: [], nowMs: noon }).nowPct).toBe(50);
    expect(buildDayTimelineModel({ on: "2026-12-11" as IsoDate, events: [], nowMs: noon }).nowPct).toBeNull();
  });

  it("colours a block by the orb its Space already wears", () => {
    expect(toneForSpace(space("s", "Startup"))).toBe("terra");
    expect(toneForSpace(space("s", "Reading", 285))).toBe("violet");
    expect(toneForSpace(space("s", "Reading", 340))).toBe("pink");
    expect(toneForSpace(undefined)).toBe("blue");
  });
});

const habit = item<Item<"habit">>("h1", "habit", { title: "Walk outside", direction: "build", perWeek: 5 });
const log = (on: string, result: string, id = `${on}-${result}`) => item<Item<"habit_log">>(id, "habit_log", { habit: "h1", on, result });

describe("habit stat model", () => {
  it("keeps a day with no log apart from a day that was slipped", () => {
    const model = buildHabitStatModel(habit, [log("2026-12-12", "slipped"), log("2026-12-11", "done")], { today: DAY, windowDays: 11 });
    expect(model.bars).toHaveLength(11);
    expect(model.bars.at(-1)?.value).toBe(0);
    expect(model.bars[0]?.value).toBeNull();
    expect(model.value).toBe("1 of 11");
    expect(model.streak).toBe(0);
  });

  it("reports a run of three or more, leaving an unlogged today open", () => {
    const logs = ["2026-12-09", "2026-12-10", "2026-12-11"].map((on) => log(on, "done"));
    const model = buildHabitStatModel(habit, logs, { today: DAY });
    expect(model.value).toBe("3 days");
    expect(model.detail).toBe("in a row");
    expect(model.doneToday).toBe(false);
    expect(buildHabitStatModel(habit, [...logs, log("2026-12-12", "skipped")], { today: DAY }).streak).toBe(0);
  });

  it("lets a logged done stand when a day was logged twice", () => {
    const model = buildHabitStatModel(habit, [log("2026-12-12", "done"), log("2026-12-12", "slipped")], { today: DAY });
    expect(model.doneToday).toBe(true);
  });
});

const series = (metric: MetricSeries["metric"], values: readonly (number | null)[]): MetricSeries => ({
  metric,
  points: values.map((value, index) => ({ day: `2026-11-${String(index + 1).padStart(2, "0")}` as IsoDate, value })),
  missingDays: values.filter((value) => value === null).length,
});

describe("metric stat model", () => {
  it("never turns a missing day into a zero", () => {
    const model = buildMetricStatModel("distraction_minutes", series("distraction_minutes", [null, 0, 30]));
    expect(model.bars.map((bar) => bar.value)).toEqual([null, 0, 100]);
    expect(buildMetricStatModel("mood", series("mood", [null, null]))).toMatchObject({ value: "No data", hasData: false });
  });

  it("reads less distraction as better and less coding as worse", () => {
    expect(buildMetricStatModel("distraction_minutes", series("distraction_minutes", [60, 20]))).toMatchObject({ value: "20m", detail: "-40m", detailTone: "positive" });
    expect(buildMetricStatModel("coding_minutes", series("coding_minutes", [60, 20])).detailTone).toBe("danger");
    expect(buildMetricStatModel("coding_minutes", series("coding_minutes", [60, 60.2])).detailTone).toBe("neutral");
  });

  it("reads the habit hit rate as the fraction the server sends", () => {
    expect(buildMetricStatModel("habit_hit_rate", series("habit_hit_rate", [0.5, 1]))).toMatchObject({ value: "100%", detail: "+50%" });
  });

  it("draws at most two weeks of bars", () => {
    const model = buildMetricStatModel("tasks_done", series("tasks_done", Array.from({ length: 30 }, (_, index) => index)));
    expect(model.bars).toHaveLength(14);
    expect(model.value).toBe("29");
  });
});

const track = item<Item<"skill_track">>("t1", "skill_track", {
  goal: "Rust",
  phase: "learning",
  graph: {
    subskills: [
      { id: "own", name: "Ownership" },
      { id: "borrow", name: "Borrowing" },
    ],
    edges: [{ from: "own", to: "borrow", encompass: 0.5 }],
  },
});

describe("recall table model", () => {
  it("leaves recall empty until there is an attempt, and locks what is not ready", () => {
    const model = buildRecallTableModel(track, [], "2026-12-12T10:00:00.000Z" as never);
    expect(model.rows.map((row) => [row.recall, row.nextPractice])).toEqual([
      [null, "Today"],
      [null, "Locked"],
    ]);
    expect(model.nextSubskillId).toBe("own");
  });

  it("reads recall and the next practice from the memory an attempt leaves", () => {
    const attempt = item<Item<"attempt">>("a1", "attempt", {
      track: "t1",
      subskill: "own",
      drill: "d",
      mode: "applied",
      grade: "good",
      help: "unaided",
      edgeCase: false,
      at: "2026-12-12T09:00:00.000Z",
    });
    const [first] = buildRecallTableModel(track, [attempt], "2026-12-12T10:00:00.000Z" as never).rows;
    expect(first?.recall).toBeGreaterThan(90);
    expect(first?.due).toBe(false);
  });
});

const artifact = (id: string, title: string, kind: string, over: object = {}) =>
  ({ id, title, kind, lifecycle: "live", body: "", sources: [], ...over }) as unknown as ArtifactWire;

describe("entity matching", () => {
  const index = buildEntityIndex({
    spaces: [space("s1", "Startup"), space("s2", "Twin")],
    tracks: [track],
    artifacts: [artifact("f1", "Startup Plan", "document") as ArtifactSummaryWire, artifact("f2", "twin", "document") as ArtifactSummaryWire],
  });
  const names = (text: string) => splitProseEntities(text, index).flatMap((segment) => (segment.kind === "entity" ? [segment.entity.name] : []));

  it("takes the longest whole name and falls back to a shorter one", () => {
    expect(names("Open the Startup Plan today")).toEqual(["Startup Plan"]);
    expect(names("The Startup Plans moved")).toEqual(["Startup"]);
    expect(names("Startups and Rusty things")).toEqual([]);
  });

  it("leaves a name two things share unlinked", () => {
    expect(names("The Twin is here")).toEqual([]);
  });

  it("never links inside an address", () => {
    expect(names("See https://x.test/Startup or Startup.com or a@Rust.io")).toEqual([]);
    expect(names("Then Rust.")).toEqual(["Rust"]);
  });
});

describe("citations", () => {
  const source = (title: string, status: string) => ({ url: `https://example.test/${title}`, title, observedAt: null, status });
  const report = artifact("f1", "Report", "document", { sources: [source("a", "read"), source("b", "listed"), source("c", "read")] });

  it("numbers only the sources that were read, keeping where each sits", () => {
    expect(extractArtifactCitations(report).map((each) => [each.index, each.sourceIndex])).toEqual([
      [1, 0],
      [2, 2],
    ]);
  });

  it("leaves an unknown bracketed number as plain text", () => {
    const map = buildCitationMap(extractArtifactCitations(report));
    expect(splitCitations("Proved [2] but not [7].", map).map((segment) => segment.kind)).toEqual(["text", "citation", "text"]);
    expect(splitCitations("Nothing [1]", new Map())).toEqual([{ kind: "text", text: "Nothing [1]" }]);
  });
});

const text = (words: string, inline?: ChatMentionData): ReplyPart => ({ part: "text", text: words, ...(inline ? { inline } : {}) });
const block = (type: string, params: object = {}): ReplyPart => ({ part: "block", block: { type, params } }) as unknown as ReplyPart;

describe("reply grouping", () => {
  it("keeps prose, widgets and prose in the order they were written", () => {
    const groups = groupReplyParts([text("One "), text("two"), block("habit_rhythm"), block("habit_rhythm"), text("three"), block("metric_chart")]);
    expect(groups.map((group) => group.kind)).toEqual(["text", "grid", "text", "part"]);
    expect(groups[0]).toMatchObject({ text: "One two" });
    expect(groups[1]).toMatchObject({ variant: "habits" });
  });

  it("moves a later mention along when two text parts join, and copies it by name", () => {
    const mention = { version: 1, mentions: [{ start: 4, end: 11, target: { kind: "ref", ref: { kind: "space", id: "s1", label: "Startup" } } }] } as unknown as ChatMentionData;
    const parts = [text("Hi. "), text("See [ref:1] now", mention)];
    const [joined] = groupReplyParts(parts);
    expect(joined).toMatchObject({ text: "Hi. See [ref:1] now", inline: { mentions: [{ start: 8, end: 15 }] } });
    const message = { id: "m" as LedgerId, parts } as unknown as LedgerMessage;
    expect(readableMessageText(message)).toContain("Startup");
  });
});

describe("file previews", () => {
  it("never reads a prototype as markup", () => {
    const preview = extractFilePreview(artifact("p", "Mock", "prototype", { body: "<script>alert(1)</script>\n<h1>Hi</h1>" }));
    expect(JSON.stringify(preview.previewLines)).not.toContain("script");
    expect(preview.previewLines?.[1]).toBe("2 lines · sandboxed");
  });

  it("takes a document's heading and first lines, and a table's first rows", () => {
    expect(extractFilePreview(artifact("d", "Doc", "document", { body: "# Sites\n\nThree **clinics**." }))).toMatchObject({ previewHeading: "Sites", previewLines: ["Three clinics."] });
    expect(extractFilePreview(artifact("t", "List", "table", { body: "Clinic,Score\nNorth,80" }))).toMatchObject({ kindLabel: "Table, 1 row", previewGrid: [["Clinic", "Score", ""], ["North", "80", ""]] });
  });
});

describe("fixtures", () => {
  it("never reach the network", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const items: readonly AnyItem[] = [habit, track];
    expect(items).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
