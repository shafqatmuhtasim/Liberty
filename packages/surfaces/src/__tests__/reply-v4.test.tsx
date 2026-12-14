import { LibertyProvider } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { ATTACHED_MARK } from "@liberty/domain";
import type { Item, LedgerId, LedgerMessage, ReplyPart } from "@liberty/domain";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { FormattedReply, isScoredColumn, parseScoreCell } from "../shell/formatted-reply";
import { MessageRow } from "../shell/message-row";
import { buildCitationMap } from "../shell/reply-citations";
import { buildEntityIndex } from "../shell/reply-entities";
import { openRunTrace } from "../shell/reply-sequence";
import { SplitProvider } from "../shell/split-context";
import type { RunTraceRecord, SplitController } from "../shell/split-context";
import { FilePreviews, setArtifactPreviewCache } from "../shell/widgets/file-previews";

const item = <T,>(id: string, kind: string, fields: object): T =>
  ({ id, kind, spaceId: null, version: 1, lifecycle: "live", fields, body: "", labels: {}, needsReview: false }) as unknown as T;

const HABITS = [item<Item<"habit">>("h1", "habit", { title: "Sleep early", direction: "build", perWeek: 5 }), item<Item<"habit">>("h2", "habit", { title: "Walk outside", direction: "build", perWeek: 4 })];

/** A replica that answers reads and refuses every write, so nothing here can change anything. */
function store(items: Readonly<Record<string, readonly unknown[]>> = {}): LibertyStore {
  const lists = new Map(Object.entries(items));
  const none: readonly unknown[] = [];
  const all = () => [...lists.values()].flat() as { id: string }[];
  const status = { link: "live", unsent: 0, at: 1 };
  return {
    subscribe: () => () => undefined,
    list: (kind: string) => lists.get(kind) ?? none,
    get: (id: string) => all().find((each) => each.id === id),
    status: () => status,
    thread: () => undefined,
  } as unknown as LibertyStore;
}

const message = (parts: readonly ReplyPart[], over: object = {}): LedgerMessage =>
  ({ id: "m1" as LedgerId, principal: "assistant", label: "clean", at: "2026-12-12T10:00:00.000Z", parts, evidence: [], interrupted: false, ...over }) as unknown as LedgerMessage;

const text = (words: string): ReplyPart => ({ part: "text", text: words });
const block = (type: string, params: object): ReplyPart => ({ part: "block", block: { type, params } }) as unknown as ReplyPart;

const render = (node: ReactNode, replica = store()) => renderToStaticMarkup(<LibertyProvider store={replica}>{node}</LibertyProvider>);
const row = (value: LedgerMessage, replica = store(), extra: object = {}) => render(<MessageRow message={value} thought={undefined} outcomes={undefined} {...extra} />, replica);

afterEach(() => {
  setArtifactPreviewCache(null);
});

describe("an ordered reply", () => {
  it("draws prose, widgets and prose where they were written, with two habits side by side", () => {
    const out = row(
      message([text("Your habits."), block("habit_rhythm", { habit: "h1", days: 11 }), block("habit_rhythm", { habit: "h2", days: 11 }), text("Keep the streak.")]),
      store({ habit: HABITS }),
    );
    const order = ["Your habits.", "Sleep early", "Walk outside", "Keep the streak."].map((words) => out.indexOf(words));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(out).toContain("grid-cols-3");
  });

  it("offers Copy, and Try again only when the reply can be asked for again", () => {
    expect(row(message([text("Done.")]))).toContain('aria-label="Copy"');
    expect(row(message([text("Done.")]))).not.toContain("Try again");
    expect(row(message([text("Done.")]), store(), { onTryAgain: () => undefined })).toContain('aria-label="Try again"');
  });

  it("opens the run trace only where there is a split view and a conversation to file it under", () => {
    const thought = { seconds: 41, steps: [{ id: "s", label: "Read the list", status: "done" }] };
    const inPlace = row(message([text("Done.")]), store(), { thought });
    expect(inPlace).toContain("aria-expanded");
    // With nowhere to put a trace, pressing the pill must still show the steps.
    expect(row(message([text("Done.")]), store(), { thought, streamKey: "companion" })).toContain("aria-expanded");
    const traced = render(
      <SplitProvider>
        <MessageRow message={message([text("Done.")])} thought={thought as never} outcomes={undefined} streamKey="companion" />
      </SplitProvider>,
    );
    expect(traced).toContain("Worked for 41s");
    expect(traced).not.toContain("aria-expanded");
  });

  it("opens the trace filed when the turn ran, and files one only when there is none", () => {
    const filed = new Map<string, RunTraceRecord>();
    const opened: string[] = [];
    const split = {
      publishRunTrace: (record: RunTraceRecord) => filed.set(record.id, record),
      getRunTrace: (_stream: string, id: LedgerId) => filed.get(id),
      openSplitTab: (target: { id: string }) => opened.push(target.id),
    } as unknown as SplitController;
    const real = { id: "m1" as LedgerId, streamKey: "companion", seconds: 41, title: "Plan my day", steps: [{ label: "Read the list", status: "error" as const }] };
    filed.set(real.id, real);
    const thought = { seconds: 41, steps: [{ id: "s", label: "Read the list", status: "done" as const }] };

    openRunTrace(split, "companion", real.id, thought);
    expect(filed.get("m1")).toBe(real);

    openRunTrace(split, "companion", "m2" as LedgerId, thought);
    expect(filed.get("m2")?.steps).toEqual([{ label: "Read the list", status: "done" }]);
    expect(opened).toEqual(["m1", "m2"]);
  });

  it("names a mention in the owner's message and keeps the attached file line", () => {
    const words = `Check [ref:1] please\n\n${ATTACHED_MARK}\n\n[file] notes.txt`;
    const inline = { version: 1, mentions: [{ start: 6, end: 13, target: { kind: "ref", ref: { kind: "space", id: "s1", label: "Startup" } } }] };
    const out = row(message([{ part: "text", text: words, inline } as unknown as ReplyPart], { principal: "user" }));
    expect(out).toContain("Startup");
    expect(out).not.toContain("[ref:1]");
    expect(out).toContain("please");
    expect(out).toContain("File: notes.txt");
    expect(out).not.toContain(ATTACHED_MARK);
  });

  it("renders user image parts with thumbnails, captions, and right-aligned grouping", () => {
    const out = row(
      message(
        [
          { part: "image", name: "shot.png", mime: "image/png", data: "iVBORw==", size: 4, caption: "Pricing table" },
          text("Check this"),
        ],
        { principal: "user" },
      ),
    );
    expect(out).toContain('src="data:image/png;base64,iVBORw=="');
    expect(out).toContain('alt="shot.png: Pricing table"');
    expect(out).toContain("Pricing table");
    expect(out).toContain("self-end");
    expect(out).toContain("Check this");
  });
});

describe("reply words", () => {
  const space = item<Item<"space">>("s1", "space", { name: "Zitemaker", accentHue: 240, icon: null });
  const index = buildEntityIndex({ spaces: [space], tracks: [], artifacts: [] });

  it("links a known name in prose and bold, never in code or a link, and never while streaming", () => {
    const words = "Zitemaker and **Zitemaker**, but `Zitemaker` and [Zitemaker](https://example.test/x).";
    const out = render(<FormattedReply text={words} entityIndex={index} />);
    expect(out.match(/entity-link-label/g)).toHaveLength(2);
    expect(render(<FormattedReply text={words} entityIndex={index} streaming />)).not.toContain("entity-link-label");
  });

  it("chips a verified citation and leaves any other bracketed number alone", () => {
    const citations = buildCitationMap([{ index: 1, artifactId: "f1", sourceIndex: 0, title: "Clinic site" }]);
    const out = render(<FormattedReply text="Booking is missing [1] on page [4]." citations={citations} />);
    expect(out).toContain('aria-label="Source 1: Clinic site"');
    expect(out).toContain("[4]");
    expect(render(<FormattedReply text="Item [1]." />)).toContain("[1]");
  });

  it("draws meters for a score column out of 100 and none for an unclear scale", () => {
    expect(render(<FormattedReply text={"| Clinic | Fit |\n|---|---|\n| Northside | 82 |\n| Kettle | 8 |"} />)).toContain('aria-label="Fit: 82"');
    expect(render(<FormattedReply text={"| Clinic | Score |\n|---|---|\n| Northside | 8 |\n| Kettle | 6 |"} />)).not.toContain('role="meter"');
    expect(isScoredColumn("%", ["4", "9"])).toBe(true);
    expect(isScoredColumn("Fit", ["80", "high"])).toBe(false);
    expect(parseScoreCell("101")).toBeNull();
  });
});

describe("files made for you", () => {
  it("says plainly when an output is gone or could not be reached", () => {
    setArtifactPreviewCache("gone", { status: "unavailable" });
    setArtifactPreviewCache("offline", { status: "unreachable" });
    const out = render(<FilePreviews artifactIds={["gone", "offline", "gone"]} />);
    expect(out).toContain("Made for you");
    expect(out.match(/Unavailable output/g)).toHaveLength(1);
    expect(out).toContain("Liberty could not be reached.");
    expect(out.match(/disabled=""/g)).toHaveLength(2);
  });
});
