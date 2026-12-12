import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentProse, parseDocumentBlocks, plainMarkdownText } from "../document-prose";

describe("DocumentProse", () => {
  it("renders Markdown natively in React with Inter tokens and no iframe", () => {
    const markdown = [
      "## Summary",
      "",
      "A **strong** paragraph with *emphasis*, `inlineCode`, and [a link](https://example.com/report).",
      "",
      "- Bullet one",
      "- Bullet two",
      "",
      "1. First step",
      "2. Second step",
      "",
      "- [x] Completed check",
      "- [ ] Open check",
      "",
      "> Quoted insight from source",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "---",
      "",
      "| Metric | Value |",
      "| :--- | ---: |",
      "| Clinics | 14 |",
    ].join("\n");

    const html = renderToStaticMarkup(<DocumentProse markdown={markdown} />);
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("srcdoc");
    expect(html).toContain("max-w-prose");
    expect(html).toContain("text-lead");
    expect(html).toContain("text-body");
    expect(html).toContain("<strong");
    expect(html).toContain("<em");
    expect(html).toContain("<code");
    expect(html).toContain('href="https://example.com/report"');
    expect(html).toContain("rel=\"noopener noreferrer\"");
    expect(html).toContain("<ul");
    expect(html).toContain("<ol");
    expect(html).toContain("Done: ");
    expect(html).toContain("To do: ");
    expect(html).toContain("<blockquote");
    expect(html).toContain("<pre");
    expect(html).toContain("<hr");
    expect(html).toContain("<table");
    expect(html).toContain("text-end");
    expect(html).toContain("Clinics");
  });

  it("suppresses a duplicate leading H1 matching the artifact title", () => {
    const html = renderToStaticMarkup(
      <DocumentProse
        title="Dental Sites in Manchester"
        markdown={"# Dental Sites in Manchester\n\n## Overview\n\nBody text."}
      />,
    );
    expect(html).not.toContain("Dental Sites in Manchester");
    expect(html).toContain("Overview");
    expect(html).toContain("Body text.");
  });

  it("suppresses a duplicate leading H1 even with inline formatting or casing differences", () => {
    const html = renderToStaticMarkup(
      <DocumentProse
        title="Dental Sites"
        markdown={"# **dental sites**\n\nContent."}
      />,
    );
    expect(html).not.toContain("dental sites");
    expect(html).toContain("Content.");
  });

  it("keeps a leading H1 when it differs from the artifact title", () => {
    const html = renderToStaticMarkup(
      <DocumentProse
        title="Dental Sites"
        markdown={"# Executive Brief\n\nContent."}
      />,
    );
    expect(html).toContain("Executive Brief");
    expect(html).toContain("text-title-sm");
  });

  it("escapes raw HTML and strips unsafe link protocols", () => {
    const html = renderToStaticMarkup(
      <DocumentProse
        markdown={'<script>alert(1)</script> [bad](javascript:alert(1)) [data](data:text/html,hi) [ok](mailto:hi@example.com)'}
      />,
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).toContain("<span>bad</span>");
    expect(html).toContain("<span>data</span>");
    expect(html).toContain('href="mailto:hi@example.com"');
  });

  it("shows a quiet empty state when there is no content", () => {
    expect(renderToStaticMarkup(<DocumentProse markdown={"   \n\n "} />)).toContain("Nothing written yet.");
  });

  it("strips inline markdown when computing plain heading text and parses nested lists", () => {
    expect(plainMarkdownText("**Hello** `world` [link](https://x.test)")).toBe("Hello world link");
    const blocks = parseDocumentBlocks("- Top\n  - Nested");
    expect(blocks).toEqual([
      {
        kind: "list",
        ordered: false,
        items: [
          { text: "Top", check: null, level: 0 },
          { text: "Nested", check: null, level: 1 },
        ],
      },
    ]);
  });
});
