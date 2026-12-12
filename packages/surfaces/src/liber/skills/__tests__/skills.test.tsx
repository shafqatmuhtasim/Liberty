import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SkillsApiError, skillsApi } from "../api";
import { bundleFileName, draftFromSuggestion, emptyDraft, failureMessage, parseBundleText, parseTopics, problemsOf, scopeSummary, skillState } from "../model";
import type { Skill, Suggestion } from "../model";
import { SkillEditor } from "../skill-editor";
import { SkillsPanel } from "../skills-panel";

const SPACE = "11111111-1111-4111-8111-111111111111";
const space = { stream: "space", spaceId: SPACE } as never;
const thread = { stream: "thread", threadId: "22222222-2222-4222-8222-222222222222", spaceId: null } as never;

const skill = (patch: Partial<Skill> = {}): Skill => ({
  ...emptyDraft(space),
  title: "Outreach length",
  instructions: "Keep outreach under 100 words.",
  id: "33333333-3333-4333-8333-333333333333",
  enabled: true,
  origin: "owner",
  revision: 1,
  needsReview: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...patch,
});

describe("skill drafts", () => {
  it("scopes a new skill to the chat it is made in, never everywhere", () => {
    expect(emptyDraft(space).scope).toEqual({ global: false, streams: [], spaceIds: [SPACE], topics: [] });
    expect(emptyDraft(thread).scope).toEqual({ global: false, streams: ["thread"], spaceIds: [], topics: [] });
    expect(emptyDraft({ stream: "companion" }).scope.global).toBe(false);
  });

  it("names what is missing or over a limit before anything is sent", () => {
    expect(problemsOf(emptyDraft(space))).toEqual(["A title is required", "Instructions is required"]);
    const long = { ...emptyDraft(space), title: "t".repeat(81), instructions: "x" };
    expect(problemsOf(long)).toEqual(["The title is over 80 characters"]);
    const nowhere = { ...emptyDraft(space), title: "t", instructions: "x", scope: { global: false, streams: [], spaceIds: [], topics: [] } };
    expect(problemsOf(nowhere)[0]).toMatch(/Choose where this applies/);
    expect(problemsOf({ ...nowhere, scope: { ...nowhere.scope, topics: ["a".repeat(41)] } })).toContain("A topic is over 40 characters");
  });

  it("reads topics as a clean, unique, lowercase list", () => {
    expect(parseTopics("Outreach, pricing,\n outreach ,, ")).toEqual(["outreach", "pricing"]);
  });

  it("starts a skill from a suggestion with a title and a note, but no instructions", () => {
    const suggestion = { title: "Draft intro email", count: 4, days: 3 } as Suggestion;
    const draft = draftFromSuggestion(suggestion, space);
    expect(draft).toMatchObject({ title: "Draft intro email", summary: "Seen 4 times over 3 days.", instructions: "" });
  });
});

describe("skill wording", () => {
  it("says where a skill applies and what state it is in", () => {
    expect(scopeSummary({ global: true, streams: [], spaceIds: [], topics: [] })).toBe("Everywhere");
    expect(scopeSummary({ global: false, streams: ["thread"], spaceIds: [SPACE], topics: ["outreach"] })).toBe("threads · 1 space · when talking about outreach");
    expect(scopeSummary({ global: false, streams: [], spaceIds: [], topics: [] })).toBe("Nowhere yet");
    expect(skillState(skill())).toBe("On · Written by you");
    expect(skillState(skill({ enabled: false, origin: "imported" }))).toBe("Off · Imported");
    expect(skillState(skill({ needsReview: true }))).toMatch(/Needs review/);
  });

  it("names the export file safely", () => {
    expect(bundleFileName(skill({ title: "Outreach / length!" }))).toBe("outreach-length.skill.json");
    expect(bundleFileName(skill({ title: "???" }))).toBe("skill.skill.json");
  });

  it("explains a refusal in the server's own words, or a plain fallback", () => {
    expect(failureMessage(400, { error: "invalid", issues: ["title is required", "unknown field tools"] })).toBe("title is required. unknown field tools");
    expect(failureMessage(403, { error: "auto_memory_off" })).toMatch(/Automatic memory is off/);
    expect(failureMessage(500, null)).toBe("The server refused this (500)");
  });

  it("reads a pasted bundle or says why not", () => {
    expect(parseBundleText("  ")).toEqual({ ok: false, why: "Paste a skill bundle first" });
    expect(parseBundleText("{nope")).toEqual({ ok: false, why: "That is not valid JSON" });
    expect(parseBundleText('{"a":1}')).toEqual({ ok: true, bundle: { a: 1 } });
  });
});

describe("skills API client", () => {
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("sends writes as JSON to the owner routes", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const api = skillsApi((async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ skill: skill() }), { status: 200 });
    }) as unknown as typeof fetch);
    await api.setEnabled("a/b", false);
    expect(seen[0]?.url).toBe("/api/v1/skills/a%2Fb/enabled");
    expect(seen[0]?.init).toMatchObject({ method: "POST", body: '{"enabled":false}' });
    await api.list().catch(() => undefined);
    expect(seen[1]?.init.body).toBeUndefined();
  });

  it("raises the current skill with a conflict so the owner can reload it", async () => {
    const api = skillsApi(reply(409, { error: "conflict", current: skill({ revision: 2 }) }));
    const error = await api.update("x", emptyDraft(space), 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SkillsApiError);
    expect(error).toMatchObject({ status: 409, message: "Someone edited this skill first" });
    expect((error as SkillsApiError).current?.revision).toBe(2);
  });

  it("carries the server's issues for an invalid skill", async () => {
    const api = skillsApi(reply(400, { error: "invalid", issues: ["unknown field grants"] }));
    await expect(api.create(emptyDraft(space))).rejects.toThrow("unknown field grants");
  });
});

describe("skills screen", () => {
  it("renders the editor with Save blocked until the draft is valid", () => {
    const html = renderToStaticMarkup(<SkillEditor initial={emptyDraft(space)} existing={null} busy={false} onSave={() => undefined} onCancel={() => undefined} />);
    expect(html).toContain("A title is required");
    expect(html).toMatch(/type="submit" disabled=""/);
    expect(html).toContain("Create skill");
    // scripts/check-liber.mjs drives the form by these names.
    expect(html).toContain('aria-label="New skill"');
    expect(html).toContain('placeholder="Outreach length"');
    expect(html).toContain('placeholder="One line on what it does"');
    expect(html).toContain("Instructions");
    expect(html).toContain("cannot grant a tool, a connector, a permission or a schedule");
  });

  it("renders the panel's first paint with a way to add a skill and its sections", () => {
    const html = renderToStaticMarkup(<SkillsPanel stream={space} />);
    for (const text of ["Upload", "Create with Liber", "Yours", "Loading", "Upload skill file", "Ready-made", "New skill", "Paste JSON bundle", "In this chat", "Try a message", "Suggestions"]) {
      expect(html).toContain(text);
    }
    for (const title of ["Weekly review", "Teach me", "Cold outreach", "Release checklist", "Redstone helper", "Meeting prep"]) {
      expect(html).toContain(`aria-label="Add ${title}"`);
    }
  });
});
