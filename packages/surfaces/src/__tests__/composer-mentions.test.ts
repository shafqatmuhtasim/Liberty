import { describe, expect, it } from "vitest";
import { detectTrigger } from "../shell/composer-mentions";

describe("composer / and @ trigger detection", () => {
  it("detects a leading slash command or skill query", () => {
    expect(detectTrigger("/")).toEqual({ mode: "/", query: "", start: 0 });
    expect(detectTrigger("/res")).toEqual({ mode: "/", query: "res", start: 0 });
    expect(detectTrigger("please /art")).toEqual({ mode: "/", query: "art", start: 7 });
  });

  it("detects an @ mention query at start or after whitespace", () => {
    expect(detectTrigger("@")).toEqual({ mode: "@", query: "", start: 0 });
    expect(detectTrigger("check @zite")).toEqual({ mode: "@", query: "zite", start: 6 });
  });

  it("ignores slashes and @ symbols embedded inside words or URLs", () => {
    expect(detectTrigger("email foo@bar.com")).toBeNull();
    expect(detectTrigger("https://example.com/path")).toBeNull();
    expect(detectTrigger("/research done ")).toBeNull();
  });
});
