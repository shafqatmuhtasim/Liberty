import { describe, expect, it } from "vitest";
import { MAX_SKILL_FILE_BYTES, parseSkillFile } from "../import-file";
import type { ParseFileResult } from "../import-file";
import { readSkillUpload } from "../skill-upload";

const SPACE = "11111111-1111-4111-8111-111111111111";
const space = { stream: "space", spaceId: SPACE } as never;

const bundleJson = (skill: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: "liberty.skill",
    version: 1,
    skill: { kind: "workflow", title: "Outreach length", summary: "Short emails.", instructions: "Keep outreach under 100 words.", templates: [], examples: [], scope: { global: false, streams: [], spaceIds: [], topics: ["outreach"] }, ...skill },
  });

const draftOf = (result: ParseFileResult) => {
  if (!result.ok) throw new Error(result.why);
  return result.bundle.skill;
};
const why = (result: ParseFileResult) => (result.ok ? "" : result.why);

describe("JSON skill files", () => {
  it("accepts a liberty.skill v1 bundle from .json and .skill.json", () => {
    for (const name of ["a.json", "a.skill.json", "A.SKILL.JSON"]) {
      const result = parseSkillFile(name, bundleJson(), space);
      expect(result.ok && result.bundle).toMatchObject({ format: "liberty.skill", version: 1 });
      expect(draftOf(result).title).toBe("Outreach length");
    }
  });

  it("rejects another format, another version, bad JSON, and unknown fields", () => {
    expect(why(parseSkillFile("a.json", JSON.stringify({ format: "other", version: 1, skill: {} }), space))).toMatch(/liberty\.skill/);
    expect(why(parseSkillFile("a.json", JSON.stringify({ format: "liberty.skill", version: 2, skill: {} }), space))).toMatch(/version 1/);
    expect(why(parseSkillFile("a.json", "{nope", space))).toMatch(/not valid JSON/);
    expect(why(parseSkillFile("a.json", bundleJson({ grants: ["gmail"] }), space))).toMatch(/Unknown field "grants"/);
    expect(why(parseSkillFile("a.json", bundleJson({ scope: { global: false, streams: [], spaceIds: [], topics: [], tools: [] } }), space))).toMatch(/Unknown scope field/);
  });

  it("applies the same limits as the editor", () => {
    expect(why(parseSkillFile("a.json", bundleJson({ title: "" }), space))).toMatch(/title is required/i);
    expect(why(parseSkillFile("a.json", bundleJson({ title: "t".repeat(81) }), space))).toMatch(/over 80/);
  });
});

describe("Markdown and text skill files", () => {
  it("takes the title from the first H1 and removes it from the instructions", () => {
    const draft = draftOf(parseSkillFile("notes.md", "# Friendly replies\n\nAnswer warmly and briefly.\n\n- Greet first\n- Close with a question\n", space));
    expect(draft.title).toBe("Friendly replies");
    expect(draft.instructions).toBe("Answer warmly and briefly.\n\n- Greet first\n- Close with a question");
    expect(draft.summary).toBe("Answer warmly and briefly.");
    expect(draft.kind).toBe("workflow");
  });

  it("scopes to the chat it is uploaded from when no topics are given", () => {
    expect(draftOf(parseSkillFile("a.md", "# T\nDo it.", space)).scope).toEqual({ global: false, streams: [], spaceIds: [SPACE], topics: [] });
  });

  it("reads constrained frontmatter: name, description, plain and list topics", () => {
    const text = ["---", "name: Weekly digest", 'description: "Summarise the week"', "topics:", "  - Digest", "  - 'week ahead'", "---", "# Ignored heading", "", "Summarise open tasks."].join("\n");
    const draft = draftOf(parseSkillFile("x.md", text, space));
    expect(draft).toMatchObject({ title: "Weekly digest", summary: "Summarise the week" });
    expect(draft.scope).toEqual({ global: false, streams: [], spaceIds: [], topics: ["digest", "week ahead"] });
    expect(draft.instructions).toContain("# Ignored heading");
  });

  it("accepts title/summary aliases and inline topic lists", () => {
    const draft = draftOf(parseSkillFile("x.txt", "---\ntitle: T\nsummary: S\ntopics: [one, Two]\n---\nBody text", space));
    expect(draft).toMatchObject({ title: "T", summary: "S", instructions: "Body text" });
    expect(draft.scope.topics).toEqual(["one", "two"]);
  });

  it("falls back to the file name, and the first paragraph as summary", () => {
    const draft = draftOf(parseSkillFile("polite-replies.txt", "Be polite.\nAlways.\n\nSecond paragraph.", space));
    expect(draft.title).toBe("polite replies");
    expect(draft.summary).toBe("Be polite. Always.");
  });

  it("does not take a # inside a code fence as the title", () => {
    const draft = draftOf(parseSkillFile("x.md", "```\n# not a title\n```\n\n# Real title\nBody", space));
    expect(draft.title).toBe("Real title");
  });

  it("strips a BOM and normalizes CRLF", () => {
    const draft = draftOf(parseSkillFile("x.md", "\uFEFF# Title\r\nLine one\r\nLine two", space));
    expect(draft.title).toBe("Title");
    expect(draft.instructions).toBe("Line one\nLine two");
  });

  it("rejects unknown keys, duplicates, nesting, anchors, aliases, tags and unclosed frontmatter", () => {
    const wrap = (fm: string[]) => parseSkillFile("x.md", ["---", ...fm, "---", "# T", "Body"].join("\n"), space);
    expect(why(wrap(["name: T", "tools: [gmail]"]))).toMatch(/Unknown frontmatter field "tools"/);
    expect(why(wrap(["name: A", "title: B"]))).toMatch(/Duplicate/);
    expect(why(wrap(["name: A", "name: B"]))).toMatch(/Duplicate/);
    expect(why(wrap(["name:", "  nested: yes"]))).toMatch(/Nested/);
    expect(why(wrap(["name: &anchor T"]))).toMatch(/anchors, aliases, and tags/);
    expect(why(wrap(["name: *alias"]))).toMatch(/anchors, aliases, and tags/);
    expect(why(wrap(["name: !!str T"]))).toMatch(/anchors, aliases, and tags/);
    expect(why(wrap(["<<: *base"]))).toMatch(/anchors|Unknown|merge/i);
    expect(why(wrap(["name: |", "  block"]))).toMatch(/block scalars|Nested/);
    expect(why(wrap(["topics:", "  - key: value"]))).toMatch(/Nested/);
    expect(why(parseSkillFile("x.md", "---\nname: T\n# no close\nbody", space))).toMatch(/no closing/);
  });

  it("treats a later --- rule as plain content, not frontmatter", () => {
    const draft = draftOf(parseSkillFile("x.md", "# T\n\nOne\n\n---\n\nTwo", space));
    expect(draft.instructions).toContain("---");
  });
});

describe("unsafe files", () => {
  it("rejects empty and whitespace-only files", () => {
    expect(why(parseSkillFile("x.md", "", space))).toMatch(/empty/);
    expect(why(parseSkillFile("x.txt", " \n\t\n", space))).toMatch(/empty/);
    expect(why(parseSkillFile("x.md", "\uFEFF", space))).toMatch(/empty/);
  });

  it("rejects binary content with NUL or control bytes", () => {
    expect(why(parseSkillFile("x.txt", "abc\u0000def", space))).toMatch(/binary/);
    expect(why(parseSkillFile("x.md", "abc\u0001def", space))).toMatch(/binary/);
  });

  it("rejects files over 80,000 bytes, counting bytes not characters", () => {
    expect(why(parseSkillFile("x.txt", "a".repeat(MAX_SKILL_FILE_BYTES + 1), space))).toMatch(/80,000 bytes/);
    expect(why(parseSkillFile("x.txt", "é".repeat(MAX_SKILL_FILE_BYTES / 2 + 1), space))).toMatch(/80,000 bytes/);
  });

  it("rejects instructions over the engine limit even under the file ceiling", () => {
    expect(why(parseSkillFile("x.md", `# T\n${"a".repeat(4001)}`, space))).toMatch(/Instructions is over/i);
  });

  it("rejects other file types", () => {
    expect(why(parseSkillFile("x.exe", "hello", space))).toMatch(/\.json, \.skill\.json, \.md, or \.txt/);
    expect(why(parseSkillFile("noext", "hello", space))).toMatch(/\.json/);
  });

  it("never marks a parsed skill as enabled: the bundle carries no enabled flag", () => {
    const result = parseSkillFile("x.md", "# T\nBody", space);
    expect(result.ok && Object.keys(result.bundle).sort()).toEqual(["format", "skill", "version"]);
    expect(Object.keys(draftOf(result))).not.toContain("enabled");
  });
});

describe("file picker and drop share one reader", () => {
  it("reads a File through parseSkillFile", async () => {
    const file = new File(["# Picked\nDo it."], "picked.md", { type: "text/markdown" });
    const result = await readSkillUpload(file, space);
    expect(draftOf(result).title).toBe("Picked");
  });

  it("refuses an oversized File before reading it", async () => {
    const big = new File(["a".repeat(MAX_SKILL_FILE_BYTES + 1)], "big.txt");
    expect(why(await readSkillUpload(big, space))).toMatch(/80,000 bytes/);
  });
});
