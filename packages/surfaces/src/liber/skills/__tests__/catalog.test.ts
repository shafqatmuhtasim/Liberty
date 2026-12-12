import { describe, expect, it } from "vitest";
import { CATALOG_SKILLS, availableCatalogSkills, catalogById, skillIcon } from "../catalog";
import { buildCatalogDraft, liveConnectorIds, matchPreferredSpace, resolveCatalogAttribution, resolveSkillAttribution } from "../catalog-scope";
import { SKILL_CATALOG_IDS, emptyDraft, problemsOf } from "../model";
import type { Skill } from "../model";

const stream = { stream: "companion" } as never;
const MC = "44444444-4444-4444-8444-444444444444";
const space = (id: string, name: string, lifecycle = "live") => ({ id, lifecycle, fields: { name } }) as never;
const none = new Set<string>();

const installed = (catalogId: Skill["catalogId"], patch: Partial<Skill> = {}): Skill => ({
  ...emptyDraft(stream),
  title: "Renamed by owner",
  instructions: "x",
  id: "33333333-3333-4333-8333-333333333333",
  enabled: false,
  origin: "owner",
  revision: 1,
  needsReview: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  catalogId,
  ...patch,
});

describe("ready-made catalog", () => {
  it("ships exactly the six engine catalog ids", () => {
    expect(CATALOG_SKILLS.map((s) => s.id)).toEqual([...SKILL_CATALOG_IDS]);
    expect(CATALOG_SKILLS.map((s) => s.title)).toEqual(["Weekly review", "Teach me", "Cold outreach", "Release checklist", "Redstone helper", "Meeting prep"]);
  });

  it.each(CATALOG_SKILLS.map((s) => [s.id, s] as const))("%s builds a valid, real draft", (_id, entry) => {
    const draft = buildCatalogDraft(entry, [], none);
    expect(problemsOf(draft)).toEqual([]);
    expect(draft.scope.global).toBe(false);
    expect(draft.scope.topics).toEqual([...entry.topics]);
    expect(draft.instructions.split("\n").length).toBeGreaterThanOrEqual(3);
    expect(draft.instructions).not.toMatch(/placeholder|lorem/i);
  });

  it("encodes each skill's safety rules in its instructions", () => {
    expect(catalogById("weekly-review")?.instructions).toMatch(/Ask before changing/i);
    expect(catalogById("teach-me")?.instructions).toMatch(/real owner answers/i);
    expect(catalogById("cold-outreach")?.instructions).toMatch(/explicit owner approval/i);
    expect(catalogById("release-checklist")?.instructions).toMatch(/without direct evidence/i);
    expect(catalogById("redstone-helper")?.instructions).toMatch(/edition/i);
    expect(catalogById("meeting-prep")?.instructions).toMatch(/not accessible|unavailable/i);
  });

  it("finds an entry by id and rejects unknown ids", () => {
    expect(catalogById("teach-me")?.title).toBe("Teach me");
    expect(catalogById("nope")).toBeNull();
    expect(catalogById(null)).toBeNull();
  });
});

describe("catalog scope", () => {
  const redstone = catalogById("redstone-helper");

  it("never invents a Space: no live match means topic-only scope", () => {
    if (!redstone) throw new Error("missing");
    const draft = buildCatalogDraft(redstone, [space("a", "Zitemaker")], none);
    expect(draft.scope).toEqual({ global: false, streams: [], spaceIds: [], topics: ["redstone", "minecraft"] });
  });

  it("scopes to a real Space only when exactly one live Space matches, ignoring case", () => {
    if (!redstone) throw new Error("missing");
    expect(buildCatalogDraft(redstone, [space(MC, "Minecraft")], none).scope.spaceIds).toEqual([MC]);
    expect(buildCatalogDraft(redstone, [space(MC, " MINECRAFT ")], none).scope.spaceIds).toEqual([MC]);
    expect(matchPreferredSpace("minecraft", [space("a", "Minecraft"), space("b", "minecraft")])).toBeNull();
    expect(matchPreferredSpace("minecraft", [space("a", "Minecraft", "archived")])).toBeNull();
    expect(matchPreferredSpace(undefined, [space("a", "Minecraft")])).toBeNull();
  });

  it("shows the real Space, a live connector, or a quiet area, in that honest order", () => {
    const outreach = catalogById("cold-outreach");
    const meeting = catalogById("meeting-prep");
    const weekly = catalogById("weekly-review");
    if (!redstone || !outreach || !meeting || !weekly) throw new Error("missing");
    expect(resolveCatalogAttribution(redstone, [space(MC, "Minecraft")], none)).toMatchObject({ kind: "space", label: "Minecraft" });
    expect(resolveCatalogAttribution(redstone, [], none)).toEqual({ kind: "area", label: "Builds and mechanisms" });
    expect(resolveCatalogAttribution(outreach, [], none)).toEqual({ kind: "area", label: "Drafting" });
    expect(resolveCatalogAttribution(outreach, [], new Set(["gmail"]))).toMatchObject({ kind: "connector", connector: "gmail" });
    expect(resolveCatalogAttribution(meeting, [], new Set(["gmail"]))).toMatchObject({ kind: "area" });
    expect(resolveCatalogAttribution(meeting, [], new Set(["gcal"]))).toMatchObject({ kind: "connector", connector: "gcal" });
    expect(resolveCatalogAttribution(weekly, [], new Set(["gmail", "gcal"]))).toEqual({ kind: "area", label: "Your tasks and habits" });
  });

  it("only counts connectors that are live", () => {
    const status = { connectors: [{ id: "gmail", mode: "live" }, { id: "gcal", mode: "demo" }] } as never;
    expect([...liveConnectorIds(status)]).toEqual(["gmail"]);
    expect(liveConnectorIds(null).size).toBe(0);
  });

  it("attributes an installed skill to its own scope first", () => {
    const scoped = installed("redstone-helper", { scope: { global: false, streams: [], spaceIds: [MC], topics: [] } });
    expect(resolveSkillAttribution(scoped, [space(MC, "Minecraft")], none)).toMatchObject({ kind: "space", label: "Minecraft" });
    expect(resolveSkillAttribution(scoped, [], none)).toEqual({ kind: "area", label: "Builds and mechanisms" });
    expect(resolveSkillAttribution(installed(null), [], none).kind).toBe("area");
  });
});

describe("Ready-made vs Yours", () => {
  it("lists all six when nothing is installed", () => {
    expect(availableCatalogSkills([])).toHaveLength(6);
  });

  it("hides an installed skill by its durable catalogId, even after the owner renamed it", () => {
    const left = availableCatalogSkills([installed("teach-me")]);
    expect(left.map((s) => s.id)).not.toContain("teach-me");
    expect(left).toHaveLength(5);
  });

  it("does not match by title, and brings the entry back once the skill is deleted", () => {
    expect(availableCatalogSkills([installed(null, { title: "Teach me" })])).toHaveLength(6);
    expect(availableCatalogSkills([installed("teach-me")])).toHaveLength(5);
    expect(availableCatalogSkills([])).toHaveLength(6);
  });

  it("hides the whole section when all six are installed", () => {
    const all = SKILL_CATALOG_IDS.map((id) => installed(id, { id }));
    expect(availableCatalogSkills(all)).toHaveLength(0);
  });

  it("picks the catalog icon for installed catalog skills and a wand for the rest", () => {
    expect(skillIcon(installed("teach-me"))).toBe(catalogById("teach-me")?.icon);
    expect(skillIcon(installed(null))).not.toBe(catalogById("teach-me")?.icon);
  });
});
