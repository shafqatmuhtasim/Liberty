import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SpaceId } from "@liberty/domain";
import {
  EMPTY_DRAFT,
  draftFromInline,
  draftToWire,
  extractSelectedRefs,
  extractSelectedSkill,
  textDraft,
  tokenKey,
} from "../shell/chat-draft";
import type { ChatDraft, ComposerToken } from "../shell/chat-draft";
import { EntityReference, InlineEntityToken, artifactBadgeAppearance } from "../shell/entity-navigation";

describe("chat-draft conversions and helpers", () => {
  it("builds empty and plain-text drafts with normalized whitespace", () => {
    expect(EMPTY_DRAFT).toEqual([]);
    expect(textDraft("")).toEqual([]);
    expect(textDraft("hello\r\nworld\u00a0today")).toEqual([{ type: "text", text: "hello\nworld today" }]);
  });

  it("generates distinct stable occurrence keys for repeated inline tokens", () => {
    const keys = new Set(Array.from({ length: 10 }, () => tokenKey("ref")));
    expect(keys.size).toBe(10);
    for (const key of keys) expect(key.startsWith("ref:")).toBe(true);
  });

  it("round-trips skill and repeated ref tokens across draftToWire and draftFromInline", () => {
    const skillToken: ComposerToken = { kind: "skill", id: "site-audit", label: "Site Audit" };
    const spaceToken: ComposerToken = {
      kind: "ref",
      ref: { kind: "space", id: "sp-zite", label: "Zitemaker" },
    };
    const artifactToken: ComposerToken = {
      kind: "ref",
      ref: { kind: "artifact", id: "art-q4", label: "Clinic list 📊" },
    };

    const draft: ChatDraft = [
      { type: "text", text: "  🚀 Run " },
      { type: "token", key: tokenKey("skill"), token: skillToken },
      { type: "text", text: " for " },
      { type: "token", key: tokenKey("ref"), token: spaceToken },
      { type: "text", text: " using " },
      { type: "token", key: tokenKey("ref"), token: artifactToken },
      { type: "text", text: " and compare with " },
      { type: "token", key: tokenKey("ref"), token: spaceToken },
      { type: "text", text: "  " },
    ];

    const wire = draftToWire(draft);
    expect(wire.text).toBe("🚀 Run [skill] for [ref:1] using [ref:2] and compare with [ref:1]");
    expect(wire.skillId).toBe("site-audit");
    expect(wire.refs).toEqual([
      { kind: "space", id: "sp-zite", label: "Zitemaker" },
      { kind: "artifact", id: "art-q4", label: "Clinic list 📊" },
    ]);
    expect(wire.inline?.mentions).toHaveLength(4);

    // Distinct refs deduplicated in first-seen order; single skill extracted cleanly.
    expect(extractSelectedRefs(draft)).toEqual([
      { kind: "space", id: "sp-zite", label: "Zitemaker" },
      { kind: "artifact", id: "art-q4", label: "Clinic list 📊" },
    ]);
    expect(extractSelectedSkill(draft)).toEqual({ id: "site-audit", label: "Site Audit" });
    expect(extractSelectedSkill(textDraft("plain"))).toBeNull();

    // Hydrating persisted message recreates ordered segments and round-trips cleanly back to wire.
    const hydrated = draftFromInline(wire.text, wire.inline);
    expect(hydrated.map((seg) => (seg.type === "text" ? seg.text : seg.token))).toEqual([
      "🚀 Run ",
      skillToken,
      " for ",
      spaceToken,
      " using ",
      artifactToken,
      " and compare with ",
      spaceToken,
    ]);
    expect(draftToWire(hydrated)).toEqual(wire);
  });

  it("handles missing labels and skips stale inline spans safely", () => {
    const hydrated = draftFromInline("Check [ref:1] and [ref:2]", {
      version: 1,
      mentions: [
        { start: 6, end: 13, target: { kind: "ref", ref: { kind: "thread", id: "th-9" } } },
        { start: 17, end: 24, target: { kind: "ref", ref: { kind: "space", id: "stale" } } }, // misaligned span
      ],
    });
    expect(hydrated).toEqual([
      { type: "text", text: "Check " },
      {
        type: "token",
        key: "inline:6:ref:thread:th-9",
        token: { kind: "ref", ref: { kind: "thread", id: "th-9", label: "th-9" } },
      },
      { type: "text", text: " and [ref:2]" },
    ]);
  });
});

describe("entity-navigation and appearance helpers", () => {
  it("maps artifact kinds to consistent FileTile tones and labels", () => {
    expect(artifactBadgeAppearance("document")).toMatchObject({ label: "Doc", tone: "blue" });
    expect(artifactBadgeAppearance("sheet")).toMatchObject({ label: "Sheet", tone: "emerald" });
    expect(artifactBadgeAppearance("chart")).toMatchObject({ label: "Chart", tone: "violet" });
    expect(artifactBadgeAppearance("pdf")).toMatchObject({ label: "PDF", tone: "neutral" });
  });

  it("renders InlineEntityToken and EntityReference safely in SSR without providers", () => {
    const editorChip = renderToStaticMarkup(
      createElement(InlineEntityToken, {
        variant: "editor",
        token: { kind: "skill", id: "audit", label: "Site audit" },
      }),
    );
    expect(editorChip).toMatch(/^<span/);
    expect(editorChip).toContain("Site audit");

    const spaceLink = renderToStaticMarkup(
      createElement(EntityReference, {
        target: { kind: "space", id: "sp-1" as SpaceId },
        label: "Zitemaker",
      }),
    );
    expect(spaceLink).toMatch(/^<button/);
    expect(spaceLink).toContain("Zitemaker");
  });
});
