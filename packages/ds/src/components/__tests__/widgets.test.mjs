import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Button,
  ChipButton,
  Composer,
  DayTrack,
  DocIcon,
  EntityLink,
  Field,
  FileDrop,
  FileTile,
  IconButton,
  NavItem,
  normalizeDayTrackEvent,
  normalizeScoreMeter,
  normalizeStatBar,
  PermissionCard,
  PermissionReceipt,
  ReplyArrowIcon,
  resolveDayTrackLanes,
  Ring,
  ScoreMeter,
  Select,
  StatBars,
  SuggestionList,
  suggestionOptionId,
  Thought,
  Tile,
  ToneTag,
  WorkspaceTabs,
} from "../../index";

describe("ScoreMeter normalization & rendering", () => {
  it("clamps scores, selects semantic bands, and distinguishes null", () => {
    assert.deepEqual(normalizeScoreMeter(94), { score: 94, lit: 6, band: "high" });
    assert.deepEqual(normalizeScoreMeter(80), { score: 80, lit: 5, band: "high" });
    assert.deepEqual(normalizeScoreMeter(67), { score: 67, lit: 4, band: "mid" });
    assert.deepEqual(normalizeScoreMeter(48), { score: 48, lit: 3, band: "low" });
    assert.deepEqual(normalizeScoreMeter(120), { score: 100, lit: 6, band: "high" });
    assert.deepEqual(normalizeScoreMeter(-5), { score: 0, lit: 0, band: "low" });
    assert.deepEqual(normalizeScoreMeter(null), { score: null, lit: 0, band: "empty" });
  });

  it("renders accessible meter semantics and empty state", () => {
    const filled = renderToStaticMarkup(createElement(ScoreMeter, { value: 94, label: "Clinic fit" }));
    assert.match(filled, /role="meter"/);
    assert.match(filled, /aria-valuenow="94"/);
    assert.match(filled, /bg-score-high/);

    const empty = renderToStaticMarkup(createElement(ScoreMeter, { value: null, label: "Clinic fit", emptyLabel: "N/A" }));
    assert.match(empty, /aria-valuetext="N\/A"/);
    assert.doesNotMatch(empty, /aria-valuenow=/);
  });
});

describe("DayTrack normalization & rendering", () => {
  it("clamps event positions and resolves lane counts for overlapping events", () => {
    assert.deepEqual(
      normalizeDayTrackEvent({
        id: "e1",
        title: "Late block",
        timeLabel: "19:30",
        startPct: 95,
        widthPct: 25,
        lane: -1,
        tone: "blue",
      }),
      {
        id: "e1",
        title: "Late block",
        timeLabel: "19:30",
        startPct: 95,
        widthPct: 5,
        lane: 0,
        tone: "blue",
      },
    );
    assert.equal(
      resolveDayTrackLanes([
        { id: "a", title: "A", timeLabel: "09:00", startPct: 10, widthPct: 20, lane: 0, tone: "blue" },
        { id: "b", title: "B", timeLabel: "09:30", startPct: 15, widthPct: 20, lane: 2, tone: "terra" },
      ]),
      3,
    );
  });

  it("renders multi-lane events, live now indicator, and empty state", () => {
    const html = renderToStaticMarkup(
      createElement(DayTrack, {
        freeLabel: "7h 45m free",
        dayLabel: "Saturday",
        nowPct: 29,
        onEvent: () => undefined,
        events: [
          { id: "1", title: "PDF bug", timeLabel: "09:30", startPct: 12.5, widthPct: 12.5, lane: 0, tone: "blue" },
          { id: "2", title: "Beta call", timeLabel: "13:00", startPct: 41.6, widthPct: 8.3, lane: 1, tone: "terra" },
        ],
      }),
    );
    assert.match(html, /aria-label="PDF bug, 09:30"/);
    assert.match(html, /--lanes:2/);
    assert.match(html, /--now:29/);
    assert.match(html, /08:00/);

    const empty = renderToStaticMarkup(
      createElement(DayTrack, {
        freeLabel: "All day free",
        dayLabel: "Sunday",
        events: [],
        emptyText: "Clear schedule",
      }),
    );
    assert.match(empty, /Clear schedule/);
  });
});

describe("StatBars, FileTile, PermissionCard, EntityLink, SuggestionList, WorkspaceTabs, FileDrop & upgraded primitives", () => {
  it("normalizes StatBars null/off/on states distinctly", () => {
    assert.deepEqual(normalizeStatBar({ key: "a", label: "Mon", value: null }), { heightPct: 20, state: "empty" });
    assert.deepEqual(normalizeStatBar({ key: "b", label: "Tue", value: 0 }), { heightPct: 20, state: "off" });
    assert.deepEqual(normalizeStatBar({ key: "c", label: "Wed", value: 75 }), { heightPct: 75, state: "on" });

    const html = renderToStaticMarkup(
      createElement(StatBars, {
        label: "Practice this week",
        value: "1h 50m",
        detail: "+35m on last week",
        detailTone: "positive",
        summary: "1h 50m practiced across 7 days",
        animate: true,
        bars: [
          { key: "1", label: "Mon", value: 40 },
          { key: "2", label: "Tue", value: null },
        ],
      }),
    );
    assert.match(html, /text-positive-text/);
    assert.match(html, /data-state="empty"/);
    assert.match(html, /bar-grow/);
  });

  it("renders WorkspaceTabs with non-nested tab and close buttons", () => {
    const html = renderToStaticMarkup(
      createElement(WorkspaceTabs, {
        tabs: [
          { key: "doc", title: "Dental sites report" },
          { key: "sheet", title: "Clinic list" },
        ],
        activeKey: "doc",
        onSelect: () => undefined,
        onClose: () => undefined,
        onExpand: () => undefined,
        onCloseAll: () => undefined,
        onBack: () => undefined,
      }),
    );
    assert.match(html, /role="tablist"/);
    assert.match(html, /role="tab" aria-selected="true" tabindex="0"/);
    assert.match(html, /role="tab" aria-selected="false" tabindex="-1"/);
    assert.match(html, /aria-label="Close Dental sites report"/);
    assert.match(html, /aria-label="Open as a page"/);
    assert.match(html, /aria-label="Close panel"/);
    assert.match(html, /aria-label="Back"/);
  });

  it("renders EntityLink variants, SuggestionList, FileTile, PermissionCard, PermissionReceipt, and FileDrop", () => {
    const link = renderToStaticMarkup(createElement(EntityLink, { label: "Zitemaker", variant: "link", icon: createElement(DocIcon) }));
    assert.match(link, /^<button/);
    const editorToken = renderToStaticMarkup(createElement(EntityLink, { label: "Zitemaker", variant: "editor" }));
    assert.match(editorToken, /^<span/);
    const unavailable = renderToStaticMarkup(createElement(EntityLink, { label: "Missing doc", variant: "unavailable" }));
    assert.match(unavailable, /text-ink-3/);

    const menu = renderToStaticMarkup(
      createElement(SuggestionList, {
        id: "menu-slash",
        label: "Skills",
        heading: "Skills",
        activeId: suggestionOptionId("menu-slash", "audit"),
        options: [{ id: "audit", label: "Site audit", description: "Checks mobile speed" }],
        onPick: () => undefined,
      }),
    );
    assert.match(menu, /role="listbox"/);
    assert.match(menu, /id="menu-slash-audit"[^>]*role="option" aria-selected="true"/);

    const tile = renderToStaticMarkup(
      createElement(FileTile, {
        title: "Clinic list",
        kindLabel: "Sheet, 24 rows",
        kindTone: "emerald",
        icon: createElement(DocIcon),
        previewHeading: "Clinic list",
        previewGrid: [["Northside", "94", "No booking"]],
        onOpen: () => undefined,
      }),
    );
    assert.match(tile, /bg-file-sheet/);
    assert.match(tile, /Sheet, 24 rows/);

    const perm = renderToStaticMarkup(
      createElement(PermissionCard, {
        question: "Send this email?",
        consequence: "It goes out immediately",
        fields: [{ key: "to", label: "To", value: "hello@northside.example" }],
        actions: createElement("button", { type: "button" }, "Allow"),
      }),
    );
    assert.match(perm, /Send this email\?/);
    assert.match(perm, /hello@northside\.example/);

    const receipt = renderToStaticMarkup(
      createElement(PermissionReceipt, {
        icon: createElement(DocIcon),
        summary: "Sent to Northside Dental",
      }),
    );
    assert.match(receipt, /Sent to Northside Dental/);

    const drop = renderToStaticMarkup(
      createElement(FileDrop, {
        label: "Upload skill",
        hint: "Drop a skill file here",
        onFile: () => undefined,
      }),
    );
    assert.match(drop, /type="file"/);
    assert.match(drop, /Drop a skill file here/);
  });

  it("preserves backward compatibility on upgraded Composer, Thought, Ring, ChipButton, and Tile", () => {
    const plainComposer = renderToStaticMarkup(createElement(Composer, { label: "Message Liber", onSend: () => undefined }));
    assert.match(plainComposer, /<textarea/);

    const richComposer = renderToStaticMarkup(
      createElement(Composer, {
        rich: true,
        tall: true,
        menuPlacement: "bottom",
        label: "Message Liber",
        segments: [],
        onSegmentsChange: () => undefined,
        renderToken: (t) => String(t),
        onSend: () => undefined,
        menu: createElement("div", null, "Menu"),
      }),
    );
    assert.match(richComposer, /role="textbox"/);
    assert.match(richComposer, /min-h-13/);
    assert.match(richComposer, /top-full/);

    const traceThought = renderToStaticMarkup(
      createElement(Thought, {
        seconds: 88,
        onOpenTrace: () => undefined,
      }),
    );
    assert.match(traceThought, /<button/);
    assert.match(traceThought, /Worked for 1m 28s/);

    const arcRing = renderToStaticMarkup(createElement(Ring, { value: 33, variant: "arc", label: "Priorities" }));
    assert.match(arcRing, /<svg/);
    assert.match(arcRing, /size-5/);

    const followUp = renderToStaticMarkup(
      createElement(ChipButton, { variant: "follow-up", icon: createElement(ReplyArrowIcon) }, "Write email"),
    );
    assert.match(followUp, /data-icon="reply-arrow"/);

    const starter = renderToStaticMarkup(createElement(Tile, { variant: "starter" }, "Plan"));
    assert.match(starter, /rounded-card/);
  });

  it("renders crisp 6px/32px controls, 30px nav rows with 16px icons, and 24px/5px tone tags", () => {
    const smBtn = renderToStaticMarkup(createElement(Button, { size: "sm" }, "Save"));
    const mdBtn = renderToStaticMarkup(createElement(Button, { size: "md" }, "Save"));
    assert.match(smBtn, /\bh-8\b/);
    assert.match(smBtn, /\brounded-control\b/);
    assert.match(mdBtn, /\bh-8\b/);
    assert.match(mdBtn, /\brounded-control\b/);

    const iconBtn = renderToStaticMarkup(createElement(IconButton, { label: "Close", shape: "square", icon: createElement(DocIcon) }));
    assert.match(iconBtn, /\bsize-8\b/);
    assert.match(iconBtn, /\brounded-control\b/);

    const select = renderToStaticMarkup(
      createElement(Select, {
        label: "Mode",
        options: [{ value: "fast", label: "Fast" }],
      }),
    );
    assert.match(select, /\bh-8\b/);
    assert.match(select, /\brounded-control\b/);

    const field = renderToStaticMarkup(createElement(Field, { label: "Name" }));
    assert.match(field, /\bh-8\b/);
    assert.match(field, /\brounded-control\b/);

    const nav = renderToStaticMarkup(createElement(NavItem, { label: "Inbox", icon: createElement(DocIcon) }));
    assert.match(nav, /\bh-7\.5\b/);
    assert.match(nav, /\brounded-nav\b/);
    assert.match(nav, /width="16"/);

    const tag = renderToStaticMarkup(createElement(ToneTag, { tone: "pink" }, "Design"));
    assert.match(tag, /\bh-6\b/);
    assert.match(tag, /\brounded-tag\b/);
    assert.match(tag, /\bbg-tone-pink-bg\b/);
    assert.match(tag, /\btext-tone-pink-fg\b/);
  });
});
