import { describe, expect, it } from "vitest";
import { downloadChoices } from "../download";
import { problemWith } from "../editor";
import { artifactFromSearch, conversationKey, importFile, trustLine, withArtifact } from "../model";

const id = "0b6f6b1e-3a0c-4e86-9d3c-0d3d2c5f7a11";

describe("library links", () => {
  it("reads and writes the artifact param without disturbing the rest of the address", () => {
    expect(artifactFromSearch(`?room=liber&panel=library&artifact=${id.toUpperCase()}`)).toBe(id);
    expect(artifactFromSearch("?artifact=not-a-uuid")).toBeNull();
    expect(withArtifact("?room=liber&panel=library", id)).toBe(`?room=liber&panel=library&artifact=${id}`);
    expect(withArtifact(`?room=liber&panel=library&artifact=${id}`, null)).toBe("?room=liber&panel=library");
  });

  it("names a conversation the way the server filters it", () => {
    expect(conversationKey({ stream: "companion" })).toBe("companion");
    expect(conversationKey({ stream: "thread", threadId: id as never, spaceId: null })).toBe(`thread:${id}`);
  });
});

describe("importing a file", () => {
  it("picks the format from the name and checks the words", () => {
    expect(importFile("Plan.md", "# Plan")).toEqual({ kind: "document", title: "Plan", body: "# Plan" });
    expect(importFile("costs.csv", "a,b\n1,2")).toMatchObject({ kind: "table" });
    expect(importFile("calc.html", "<html></html>")).toMatchObject({ kind: "prototype" });
    expect(importFile("book.json", '{"v":1,"rows":[["A"],["1"]]}')).toMatchObject({ kind: "sheet" });
    expect(importFile("chart.json", '{"v":1,"type":"bar","title":"t","yLabel":"","categories":["A"],"series":[{"name":"S","values":[1]}]}')).toMatchObject({ kind: "chart" });
  });

  it("refuses what it cannot open as text or that fails its format", () => {
    expect(importFile("photo.png", "x")).toHaveProperty("error");
    expect(importFile("broken.json", "{")).toHaveProperty("error");
    expect(importFile("nul.md", "a\u0000b")).toHaveProperty("error");
  });
});

describe("downloads and checks", () => {
  it("offers PDF where a page can print, PNG for charts, and nothing printable for a prototype", () => {
    expect(downloadChoices("document").map((c) => c.id)).toEqual(["md", "html", "txt", "pdf"]);
    expect(downloadChoices("chart").map((c) => c.id)).toEqual(["svg", "csv", "json", "pdf", "png"]);
    expect(downloadChoices("prototype").map((c) => c.id)).toEqual(["html"]);
  });

  it("explains the first problem with the words", () => {
    expect(problemWith("document", "  ", "x")).toMatch(/title/i);
    expect(problemWith("sheet", "t", "not json")).not.toBeNull();
    expect(problemWith("document", "t", "fine")).toBeNull();
  });

  it("never counts unread sources as evidence", () => {
    expect(trustLine("external", { read: 1, unread: 2 })).toContain("2 not read and not counted as evidence");
    expect(trustLine("user", { read: 0, unread: 0 })).toBe("Written by you.");
  });
});
