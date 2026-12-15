/**
 * The Skills page, the Split View pane and the chat draft card against one fixed session. Nothing here touches a
 * server: the shell, the Split View controller and the pressable parts of the design system are recorded, so a
 * test renders the markup and then presses what it found.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillsApi } from "../api";
import { CATALOG_SKILLS } from "../catalog";
import { emptyDraft } from "../model";
import type { Skill } from "../model";
import { SkillDetail } from "../skill-detail";
import { SkillDraftCard } from "../skill-draft-card";
import { SkillMarkdown } from "../skill-markdown";
import { SkillsPanel } from "../skills-panel";
import { SkillsRuntimeContext } from "../skills-runtime";
import type { SkillsActions, SkillsState } from "../use-skills";

const seen = vi.hoisted(() => ({
  press: new Map<string, () => void>(),
  files: [] as ((file: File) => void)[],
  startChatWithDraft: vi.fn(async () => undefined),
  openSplitTab: vi.fn(),
  closeSplitTab: vi.fn(),
}));

vi.mock(import("../../../shell/context"), async (original) => ({
  ...(await original()),
  useOptionalShell: () => ({ startChatWithDraft: seen.startChatWithDraft }) as never,
}));

vi.mock(import("../../../shell/split-context"), async (original) => ({
  ...(await original()),
  useOptionalSplit: () => ({ openSplitTab: seen.openSplitTab, closeSplitTab: seen.closeSplitTab }) as never,
}));

vi.mock(import("@liberty/ds"), async (original) => {
  const ds = await original();
  const text = (node: ReactNode): string => {
    if (typeof node === "string") return node;
    return Array.isArray(node) ? node.map(text).join("") : "";
  };
  const record = (name: string, onClick: unknown) => {
    if (typeof onClick === "function") seen.press.set(name, onClick as () => void);
  };
  return {
    ...ds,
    Button: (props: Parameters<typeof ds.Button>[0]) => {
      if (!props.disabled) record(text(props.children), props.onClick);
      return <ds.Button {...props} />;
    },
    IconButton: (props: Parameters<typeof ds.IconButton>[0]) => {
      if (!props.disabled) record(props.label, props.onClick);
      return <ds.IconButton {...props} />;
    },
    Tile: (props: Parameters<typeof ds.Tile>[0]) => {
      record(props["aria-label"] ?? "", props.onClick);
      return <ds.Tile {...props} />;
    },
    Switch: (props: Parameters<typeof ds.Switch>[0]) => {
      if (!props.disabled) record(props.label, () => props.onCheckedChange?.(!props.checked));
      return <ds.Switch {...props} />;
    },
    FileDrop: (props: Parameters<typeof ds.FileDrop>[0]) => {
      seen.files.push(props.onFile);
      return <ds.FileDrop {...props} />;
    },
  };
});

const stream = { stream: "companion" } as never;

const skill = (patch: Partial<Skill> = {}): Skill => ({
  ...emptyDraft(stream),
  title: "Outreach length",
  summary: "Short emails.",
  instructions: "Keep outreach under 100 words.",
  id: "33333333-3333-4333-8333-333333333333",
  catalogId: null,
  enabled: true,
  origin: "owner",
  revision: 1,
  needsReview: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...patch,
});

function session(patch: Partial<SkillsState> = {}, actions: Partial<SkillsActions> = {}) {
  const state: SkillsState = { loading: false, skills: [], report: null, selection: null, autoMemory: false, error: null, notice: null, conflict: null, busy: false, ...patch };
  const spies = {
    reload: vi.fn(async () => undefined),
    setEnabled: vi.fn(async () => undefined),
    installCatalog: vi.fn(async () => skill({ id: "new-id", catalogId: "teach-me", title: "Teach me" })),
    importBundle: vi.fn(async () => skill({ id: "imported-id", title: "From a file", origin: "imported", enabled: false })),
    save: vi.fn(async () => true),
    saveSkill: vi.fn(async () => null),
    exportBundle: vi.fn(async () => null),
    remove: vi.fn(async () => true),
    review: vi.fn(async () => null),
    pause: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
    setProgram: vi.fn(async () => null),
    clearProgram: vi.fn(async () => null),
    approveProgram: vi.fn(async () => null),
    runProgram: vi.fn(async () => null),
    setError: vi.fn(),
    clearConflict: vi.fn(),
    ...actions,
  };
  return { value: [state, spies as unknown as SkillsActions] as const, spies };
}

const render = (value: readonly [SkillsState, SkillsActions], node: ReactNode): string =>
  renderToStaticMarkup(<SkillsRuntimeContext value={value}>{node}</SkillsRuntimeContext>);

const press = (name: string): void => {
  const run = seen.press.get(name);
  if (!run) throw new Error(`Nothing pressable called "${name}". Found: ${[...seen.press.keys()].join(" | ")}`);
  run();
};

beforeEach(() => {
  seen.press.clear();
  seen.files.length = 0;
  vi.clearAllMocks();
});

describe("Skills page", () => {
  it("starts a chat that asks Liber to write a skill", () => {
    render(session().value, <SkillsPanel stream={stream} />);
    press("Create with Liber");
    expect(seen.startChatWithDraft).toHaveBeenCalledWith([{ type: "text", text: "Create a skill that " }]);
  });

  it("keeps the New skill button and names each installed switch after its skill", () => {
    const { value, spies } = session({ skills: [skill()] });
    const html = render(value, <SkillsPanel stream={stream} />);
    expect(html).toContain("New skill");
    expect(html).toContain('aria-label="Use Outreach length"');
    expect(html).toContain('role="switch"');
    press("Use Outreach length");
    expect(spies.setEnabled).toHaveBeenCalledWith(expect.objectContaining({ id: skill().id }), false);
  });

  it("opens an installed skill and a ready-made one in Split View", () => {
    render(session({ skills: [skill()] }).value, <SkillsPanel stream={stream} />);
    press("Open Outreach length");
    expect(seen.openSplitTab).toHaveBeenLastCalledWith({ kind: "skill", id: skill().id, source: "installed" }, "Outreach length");
    press("Open Teach me");
    expect(seen.openSplitTab).toHaveBeenLastCalledWith({ kind: "skill", id: "teach-me", source: "catalog" }, "Teach me");
  });

  it("adds a ready-made skill under its catalog id", () => {
    const { value, spies } = session();
    render(value, <SkillsPanel stream={stream} />);
    press("Add Teach me");
    expect(spies.installCatalog).toHaveBeenCalledWith(expect.objectContaining({ title: "Teach me" }), "teach-me");
  });

  it("drops the Ready-made section once all six are yours", () => {
    const all = CATALOG_SKILLS.map((entry) => skill({ id: entry.id, catalogId: entry.id, title: entry.title }));
    const html = render(session({ skills: all }).value, <SkillsPanel stream={stream} />);
    expect(html).not.toContain("Ready-made");
  });

  it("imports a dropped file through the bundle route and opens it for review, still off", async () => {
    const { value, spies } = session();
    render(value, <SkillsPanel stream={stream} />);
    seen.files[0]?.(new File(["# From a file\nBe brief."], "from-a-file.md"));
    await vi.waitFor(() => {
      expect(seen.openSplitTab).toHaveBeenCalledWith({ kind: "skill", id: "imported-id", source: "installed" }, "From a file");
    });
    expect(spies.importBundle).toHaveBeenCalledWith(expect.objectContaining({ format: "liberty.skill", version: 1 }));
    expect(spies.save).not.toHaveBeenCalled();
    expect(spies.setEnabled).not.toHaveBeenCalled();
  });

  it("says why a file was refused and sends nothing", async () => {
    const { value, spies } = session();
    render(value, <SkillsPanel stream={stream} />);
    seen.files[0]?.(new File(["hello"], "tool.exe"));
    await vi.waitFor(() => {
      expect(spies.setError).toHaveBeenCalledWith(expect.stringMatching(/\.skill\.json/));
    });
    expect(spies.importBundle).not.toHaveBeenCalled();
  });
});

describe("skill in Split View", () => {
  const pane = (s: Skill, patch: Partial<SkillsState> = {}) => {
    const held = session({ skills: [s], ...patch });
    return { ...held, html: render(held.value, <SkillDetail id={s.id} source="installed" stream={stream} />) };
  };

  it("shows what Liber follows and puts the skill in a new chat", () => {
    const { html } = pane(skill());
    expect(html).toContain("What Liber follows");
    expect(html).toContain("Keep outreach under 100 words.");
    press("Use in a chat");
    expect(seen.startChatWithDraft).toHaveBeenCalledWith([
      { type: "text", text: "Use " },
      expect.objectContaining({ type: "token", token: { kind: "skill", id: skill().id, label: "Outreach length" } }),
      { type: "text", text: " to " },
    ]);
  });

  it("will not use a skill that is off", () => {
    const { html } = pane(skill({ enabled: false }));
    expect(html).toContain("Disabled");
    expect(seen.press.has("Use in a chat")).toBe(false);
  });

  it("asks to keep or delete a skill whose source was forgotten, and locks its switch", () => {
    const { spies } = pane(skill({ needsReview: true, enabled: false }));
    expect(seen.press.has("Use Outreach length")).toBe(false);
    press("Keep it");
    expect(spies.review).toHaveBeenCalledWith(expect.anything(), "keep");
  });

  it("previews a ready-made skill, then adds it and swaps to the installed tab", async () => {
    const { value, spies } = session();
    const html = render(value, <SkillDetail id="teach-me" source="catalog" stream={stream} />);
    expect(html).toContain("Ready-made");
    expect(html).toContain("real owner answers");
    press("Add to Yours");
    await vi.waitFor(() => {
      expect(seen.openSplitTab).toHaveBeenCalledWith({ kind: "skill", id: "new-id", source: "installed" }, "Teach me");
    });
    expect(spies.installCatalog).toHaveBeenCalledWith(expect.objectContaining({ title: "Teach me" }), "teach-me");
    expect(seen.closeSplitTab).toHaveBeenCalledWith("skill:catalog:teach-me");
  });

  it("shows the installed skill when a ready-made tab is already yours", () => {
    const { value } = session({ skills: [skill({ catalogId: "teach-me", title: "My tutor" })] });
    const html = render(value, <SkillDetail id="teach-me" source="catalog" stream={stream} />);
    expect(html).toContain("My tutor");
    expect(html).not.toContain("Add to Yours");
  });

  it("says so when the skill is gone", () => {
    const { value } = session();
    expect(render(value, <SkillDetail id="missing" source="installed" stream={stream} />)).toContain("This skill no longer exists.");
  });

  it("renders frontmatter properties, formatted markdown instructions, templates, and examples", () => {
    const rich = skill({
      kind: "correction",
      origin: "imported",
      revision: 3,
      scope: { global: false, streams: ["thread"], spaceIds: [], topics: ["outreach", "follow-up"] },
      instructions: [
        "# Main Rule",
        "",
        "Keep emails **short** and _focused_ using `plain` prose.",
        "",
        "## Steps",
        "",
        "- Start with one observation",
        "- End with one question",
        "",
        "> Never invent metrics.",
        "",
        "```text",
        "# literal inside code block",
        "```",
      ].join("\n"),
      templates: [{ name: "Intro note", body: "Hi **there**, quick question on `{{topic}}`." }],
      examples: [{ input: "Write a 300-word pitch", output: "Trim to **80 words** with one ask." }],
    });
    const { html, spies } = pane(rich);
    expect(html).toContain('aria-label="Outreach length"');
    expect(html).toContain('aria-label="Skill properties"');
    expect(html).toContain("Status");
    expect(html).toContain("Yours");
    expect(html).toContain("Imported");
    expect(html).toContain("Applies to");
    expect(html).toContain("Threads");
    expect(html).toContain("Type");
    expect(html).toContain("Correction");
    expect(html).toContain("Topics");
    expect(html).toContain("outreach");
    expect(html).toContain("follow-up");
    expect(html).toContain("Dec 1, 2026");
    expect(html).toContain("v3");
    expect(html).toContain("<h2");
    expect(html).toContain("Main Rule</h2>");
    expect(html).toContain("<h3");
    expect(html).toContain("Steps</h3>");
    expect(html).toContain("<strong");
    expect(html).toContain("<em");
    expect(html).toContain("<code");
    expect(html).toContain("<blockquote");
    expect(html).toContain("<pre");
    expect(html).toContain("# literal inside code block");
    expect(html).toContain("Templates");
    expect(html).toContain("Intro note");
    expect(html).toContain("Examples");
    expect(html).toContain("80 words");
    expect(seen.press.has("Edit")).toBe(true);
    expect(seen.press.has("Delete")).toBe(true);
    press("Export");
    expect(spies.exportBundle).toHaveBeenCalledWith(expect.objectContaining({ id: rich.id }));
    press("Use Outreach length");
    expect(spies.setEnabled).toHaveBeenCalledWith(expect.objectContaining({ id: rich.id }), false);
  });

  it("shows All chats when global scope is set and omits Topics when empty", () => {
    const globalSkill = skill({ scope: { global: true, streams: [], spaceIds: [], topics: [] } });
    const { html } = pane(globalSkill);
    expect(html).toContain("All chats");
    expect(html).not.toContain("<dt class=\"w-24 shrink-0 text-caption text-ink-3 max-sheet:w-20\">Topics</dt>");
  });

  it("installs a ready-made skill and starts a chat when Try in a chat is pressed", async () => {
    const { value, spies } = session();
    const html = render(value, <SkillDetail id="release-checklist" source="catalog" stream={stream} />);
    expect(html).toContain("Ready-made");
    expect(html).toContain("Matching topics");
    expect(html).toContain("Readiness checks");
    expect(html).toContain("To do: ");
    press("Try in a chat");
    await vi.waitFor(() => {
      expect(seen.startChatWithDraft).toHaveBeenCalledWith([
        { type: "text", text: "Use " },
        expect.objectContaining({ type: "token", token: { kind: "skill", id: "new-id", label: "Teach me" } }),
        { type: "text", text: " to " },
      ]);
    });
    expect(spies.installCatalog).toHaveBeenCalledWith(expect.objectContaining({ title: "Release checklist" }), "release-checklist");
  });

  it("shows Needs approval and lets owner approve an unapproved instant shortcut", () => {
    const { html, spies } = pane(
      skill({
        program: {
          runtime: "node",
          script: "console.log('ok');",
          sha256: "a".repeat(64),
          approvedSha256: null,
          approved: false,
          capabilities: ["vfs.read"],
        },
      }),
    );
    expect(html).toContain("Instant shortcut ($0)");
    expect(html).toContain("Needs approval");
    expect(html).toContain("Read workspace");
    press("Approve shortcut");
    expect(spies.approveProgram).toHaveBeenCalledWith(expect.objectContaining({ id: skill().id }));
  });

  it("shows Ready · $0 and runs an approved instant shortcut", () => {
    const { html, spies } = pane(
      skill({
        program: {
          runtime: "python",
          script: "print('hi')",
          sha256: "b".repeat(64),
          approvedSha256: "b".repeat(64),
          approved: true,
          capabilities: ["vfs.read", "artifact.write"],
        },
      }),
    );
    expect(html).toContain("Ready · $0");
    expect(html).toContain("Python");
    expect(html).toContain("Write Library docs");
    press("Run now ($0)");
    expect(spies.runProgram).toHaveBeenCalledWith(expect.objectContaining({ id: skill().id }));
  });
});

describe("SkillMarkdown", () => {
  it("renders headings, lists, checklists, tables, rules, and safe links without raw HTML", () => {
    const md = [
      "# Top",
      "## Mid",
      "### Sub",
      "",
      "Check `foo_bar and baz_qux` with [docs](https://example.com) and [bad](javascript:alert(1)).",
      "",
      "1. First item",
      "2. Second item",
      "",
      "- [x] Done task",
      "- [ ] Open task",
      "",
      "| Col A | Col B |",
      "| --- | --- |",
      "| **One** | `two` |",
      "",
      "---",
      "",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");
    const html = renderToStaticMarkup(<SkillMarkdown text={md} />);
    expect(html).toContain("<h2");
    expect(html).toContain("<h3");
    expect(html).toContain("<h4");
    expect(html).toContain("foo_bar and baz_qux");
    expect(html).not.toContain("<em");
    expect(html).toContain('href="https://example.com/"');
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<ol");
    expect(html).toContain("Done: ");
    expect(html).toContain("To do: ");
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("<hr");
    expect(html).toContain(">ts</div>");
    expect(html).toContain("const x = 1;");
  });
});

describe("Liber's skill draft in chat", () => {
  const payload = { title: "Tidy inbox", summary: "Sort mail.", instructions: "Group by sender.", topics: ["inbox"] };

  it("only offers a review: nothing is created from the card itself", () => {
    const { value, spies } = session();
    const html = render(value, <SkillDraftCard draft={payload} stream={stream} />);
    expect(html).toContain("Review &amp; save skill");
    expect(html).toContain("when talking about inbox");
    expect(spies.saveSkill).not.toHaveBeenCalled();
  });

  it("shows a draft that is already saved as saved, following its current switch", () => {
    const stored = skill({ title: "Tidy inbox", instructions: "Group by sender.", enabled: false });
    const html = render(session({ skills: [stored] }).value, <SkillDraftCard draft={payload} stream={stream} />);
    expect(html).toContain("Saved “Tidy inbox”");
    expect(html).not.toContain("Review &amp; save skill");
    expect(seen.press.has("Use in a chat")).toBe(false);
    press("Open skill");
    expect(seen.openSplitTab).toHaveBeenCalledWith({ kind: "skill", id: stored.id, source: "installed" }, "Tidy inbox");
  });
});

describe("shared session", () => {
  it("is not replaced when a test hands the page its own calls", () => {
    const { value } = session({ skills: [skill()] });
    const html = render(value, <SkillsPanel stream={stream} api={{} as SkillsApi} />);
    expect(html).not.toContain("Use Outreach length");
  });
});
