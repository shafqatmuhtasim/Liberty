import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { draftRevision } from "../api";
import { ArtifactDetailLoaded, ReviseForm } from "../detail";
import type { ArtifactWire } from "../model";
import { PreviewFrame } from "../preview";

function makeArtifact(over: Partial<ArtifactWire> = {}): ArtifactWire {
  return {
    id: "art-1",
    kind: "document",
    title: "Market Report",
    spaceId: null,
    stream: { stream: "thread", threadId: "t-1" as never, spaceId: null },
    headRev: 2,
    lifecycle: "live",
    needsReview: false,
    origin: "job",
    label: "external",
    createdAt: "2026-12-13T10:00:00.000Z",
    updatedAt: "2026-12-13T10:00:00.000Z",
    link: "?room=liber&panel=library&artifact=art-1",
    body: "# Market Report\n\n## Key Findings\n\nThree findings.",
    author: "assistant",
    sources: [
      { url: "https://one.example/", title: "Source One", observedAt: "2026-12-13", status: "read" },
      { url: "https://two.example/", title: "Source Two", observedAt: null, status: "failed" },
    ],
    trust: { read: 1, unread: 1 },
    files: [],
    ...over,
  };
}

describe("PreviewFrame", () => {
  it("renders document artifacts natively without an iframe and suppresses duplicate H1", () => {
    const html = renderToStaticMarkup(
      <PreviewFrame
        kind="document"
        title="Market Report"
        body={"# Market Report\n\n## Key Findings\n\nThree findings."}
        label="external"
        version="art-1:2"
      />,
    );
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("Market Report");
    expect(html).toContain("Key Findings");
    expect(html).toContain("Three findings.");
  });

  it("keeps sandboxed iframe for table artifacts and RunGate for prototypes", () => {
    const tableHtml = renderToStaticMarkup(
      <PreviewFrame kind="table" title="Costs" body={"item,cost\nA,10"} label="user" version="art-2:1" />,
    );
    expect(tableHtml).toContain("<iframe");
    expect(tableHtml).toContain('sandbox=""');

    const protoHtml = renderToStaticMarkup(
      <PreviewFrame kind="prototype" title="Demo" body={"<html></html>"} label="external" version="art-3:1" />,
    );
    expect(protoHtml).toContain("Run preview");
    expect(protoHtml).not.toContain("<iframe");
  });
});

describe("ArtifactDetailLoaded", () => {
  it("renders a clean single header, compact metadata with collapsed sources, and native document body", () => {
    const html = renderToStaticMarkup(
      <ArtifactDetailLoaded initial={makeArtifact()} showBack={false} onClose={() => undefined} onChanged={() => undefined} />,
    );

    expect(html).toContain('aria-label="Market Report"');
    expect(html).not.toContain(">Library<");
    expect(html).toContain('aria-label="Ask Liber to revise"');
    expect(html).toContain(">Revise<");
    expect(html).toContain('aria-label="Download"');
    expect(html).toContain('aria-label="More actions"');

    expect(html).toContain("Document");
    expect(html).toContain("Rev 2");
    expect(html).toContain("2 sources · 1 unread");

    // Source list and trust prose are collapsed behind the disclosure button by default.
    expect(html).not.toContain("Source One");
    expect(html).not.toContain("Made from outside text.");

    // Tabs preserve exact accessible labels.
    for (const label of ["Preview", "Source", "Edit", "History", "Files"]) {
      expect(html).toContain(`>${label}<`);
    }

    // Native document prose renders without an iframe and without duplicating the title.
    expect(html).not.toContain("<iframe");
    expect(html).toContain("Key Findings");
    expect(html).toContain("Three findings.");
  });

  it("renders mobile Library back button when showBack is true and shows needsReview alert when flagged", () => {
    const html = renderToStaticMarkup(
      <ArtifactDetailLoaded initial={makeArtifact({ needsReview: true })} showBack={true} onClose={() => undefined} onChanged={() => undefined} />,
    );
    expect(html).toContain(">Library<");
    expect(html).toContain("Keep it");
  });
});

describe("draftRevision & ReviseForm expectedRevision", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("includes expectedRevision in the revise request and parses 409 head conflicts", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const currentHead = makeArtifact({ headRev: 5 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ code: "conflict", currentRevision: 5, currentUpdatedAt: currentHead.updatedAt, currentBody: currentHead.body, error: "conflict", headRev: 5, head: currentHead }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const outcome = await draftRevision("art-1", "Add summary", 2);
    expect(calls[0]?.url).toBe("/api/v1/artifacts/art-1/revise");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ instruction: "Add summary", expectedRevision: 2 });
    expect(outcome).toMatchObject({ ok: false, status: 409, head: currentHead });

    const html = renderToStaticMarkup(<ReviseForm art={makeArtifact({ headRev: 2 })} onCancel={() => undefined} onDraft={() => undefined} onConflict={() => undefined} />);
    expect(html).toContain("What should change");
    expect(html).toContain("Draft revision");
  });
});
