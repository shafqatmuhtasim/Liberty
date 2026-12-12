/** The Skills slots the shell is handed: the page, the Split View pane, the chat card and the session they share. */
import { use } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorPanel, OperatorRuntime, OperatorSkillDraftPart, OperatorSplitContent } from "../../operator-panel";
import type { SkillsPanelProps } from "../skills-panel";
import { SkillsRuntimeContext } from "../skills-runtime";

const seen = vi.hoisted(() => ({ openPanel: vi.fn(), page: undefined as SkillsPanelProps | undefined }));

vi.mock(import("../../../shell/context"), async (original) => ({
  ...(await original()),
  useShell: () => ({ openPanel: seen.openPanel, focus: {} }) as never,
}));

vi.mock(import("../skills-panel"), () => ({
  SkillsPanel: (props: SkillsPanelProps) => {
    seen.page = props;
    return <section aria-label="Skills" />;
  },
}));

const stream = { stream: "companion" } as never;

beforeEach(() => {
  vi.clearAllMocks();
  seen.page = undefined;
});

describe("Skills in the operator surface", () => {
  it("gives the Skills page its own layout and hands a routine suggestion to Responsibilities", () => {
    expect(renderToStaticMarkup(<OperatorPanel page="skills" stream={stream} />)).toBe('<section aria-label="Skills"></section>');
    seen.page?.onResponsibility?.("Weekly pipeline check");
    expect(seen.openPanel).toHaveBeenCalledWith("responsibilities", null, "Weekly pipeline check");
  });

  it("shares one skills session with everything inside the runtime", () => {
    function Probe() {
      return <p>{use(SkillsRuntimeContext) ? "shared" : "alone"}</p>;
    }
    expect(renderToStaticMarkup(<OperatorRuntime><Probe /></OperatorRuntime>)).toBe("<p>shared</p>");
  });

  it("draws an editable draft card for a skill_draft reply part, saving nothing", () => {
    const html = renderToStaticMarkup(<OperatorSkillDraftPart draft={{ title: "Tidy inbox", summary: "Sort mail.", instructions: "Group by sender." }} stream={stream} />);
    expect(html).toContain("Tidy inbox");
    expect(html).toContain("Review &amp; save skill");
  });

  it("opens skill split targets in the skill pane and leaves the other kinds alone", () => {
    const skill = renderToStaticMarkup(<OperatorSplitContent target={{ kind: "skill", id: "teach-me", source: "catalog" }} stream={stream} />);
    expect(skill).toContain("What Liber follows");
    expect(renderToStaticMarkup(<OperatorSplitContent target={{ kind: "job", id: "j1" }} stream={stream} />)).toBe("");
  });
});
