import { sealExternalText } from "@liberty/domain";
import { describe, expect, it } from "vitest";
import { activityHref, libraryHref, readJobLink, resultHref, sourceLinks } from "../links";
import { THREAD, job } from "./fixtures";

describe("deep links", () => {
  it("builds the links a notification carries", () => {
    expect(activityHref(job({ id: "j1" }))).toBe("/?room=liber&panel=activity&job=j1&thread=thread-1");
    expect(activityHref(job({ id: "j1", stream: { stream: "companion" } }))).toBe("/?room=liber&panel=activity&job=j1");
    expect(libraryHref("art-9")).toBe("/?room=liber&panel=library&artifact=art-9");
    expect(resultHref(job({ id: "j1", status: "done", result: { title: "t", body: "b", artifactId: "art-9" } }))).toBe("/?room=liber&panel=library&artifact=art-9");
    expect(resultHref(job({ id: "j1", status: "done", result: { title: "t", body: "b" } }))).toBe(`/?room=liber&panel=activity&job=j1&thread=${THREAD.stream === "thread" ? THREAD.threadId : ""}`);
  });

  it("reads them back, with or without the room the shell has already consumed, and ignores anything that is not a plain id", () => {
    expect(readJobLink("?room=liber&panel=activity&job=j1&thread=t1")).toEqual({ panel: "activity", job: "j1", thread: "t1", artifact: null });
    expect(readJobLink("?panel=activity&job=j1")).toEqual({ panel: "activity", job: "j1", thread: null, artifact: null });
    expect(readJobLink("?room=liber&panel=library&artifact=art-9")).toEqual({ panel: "library", job: null, thread: null, artifact: "art-9" });
    expect(readJobLink("?room=liber&panel=settings").panel).toBeNull();
    expect(readJobLink("?room=liber&panel=activity&job=../../etc&thread=<script>").job).toBeNull();
    expect(readJobLink("?room=liber&panel=activity&job=../../etc&thread=<script>").thread).toBeNull();
    expect(readJobLink("")).toEqual({ panel: null, job: null, thread: null, artifact: null });
  });
});

describe("source links", () => {
  const found = (text: string) => sourceLinks(sealExternalText(text));

  it("keeps public web links, labelled by their real host, and trims the punctuation around them", () => {
    expect(found("See https://docs.example.com/a/b?x=1, and (http://news.example.org/story).")).toEqual([
      { href: "https://docs.example.com/a/b?x=1", host: "docs.example.com" },
      { href: "http://news.example.org/story", host: "news.example.org" },
    ]);
  });

  it("drops anything that is not a plain public web address", () => {
    const hostile = [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@evil.example.com/",
      "https://trusted.com@evil.example.com/",
      "http://localhost:3000/admin",
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://192.168.1.1/",
      "http://172.20.0.4/",
      "http://[::1]/",
      "https://printer.local/",
      "https://intranet/",
      "file:///etc/passwd",
    ].join(" ");
    expect(found(hostile)).toEqual([]);
  });

  it("shows the host the browser will really use, not the words around the link", () => {
    // A markdown label that looks like one site and points at another: both are listed, each under its own real host.
    expect(found("[https://bank.com](https://evil.example.net/login)")).toEqual([
      { href: "https://bank.com/", host: "bank.com" },
      { href: "https://evil.example.net/login", host: "evil.example.net" },
    ]);
    expect(found("https://xn--pple-43d.example/")).toEqual([{ href: "https://xn--pple-43d.example/", host: "xn--pple-43d.example" }]);
  });

  it("lists each address once and no more than the limit", () => {
    const text = Array.from({ length: 12 }, (_, i) => `https://s${String(i % 8)}.example.com/`).join(" ");
    const links = sourceLinks(sealExternalText(text), 6);
    expect(links).toHaveLength(6);
    expect(new Set(links.map((l) => l.href)).size).toBe(6);
  });
});
