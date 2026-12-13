import { describe, expect, it } from "vitest";
import type { StreamRef } from "@liberty/domain";
import { NO_FOCUS, addressFor, focusOf, parseLink, shellLinkOf } from "../shell/links";
import { needsLook, targetOf } from "../liber/responsibilities/target";
import type { Briefing, Responsibility, ReviewItem } from "../liber/responsibilities/wire";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [JOB, ART, REM, RESP, BRIEF, ITEM, THREAD, DEC] = [1, 2, 3, 4, 5, 6, 7, 8].map(uuid) as [string, string, string, string, string, string, string, string];
const ORIGIN = "https://liberty.test";

describe("links from notifications", () => {
  it("opens the panel that holds the object, even when the link forgot to name it", () => {
    expect(parseLink(`?room=liber&reminder=${REM}`)).toMatchObject({ room: "liber", panel: "automations", reminder: REM });
    expect(parseLink(`?room=liber&responsibility=${RESP}&briefing=${BRIEF}`)).toMatchObject({ panel: "responsibilities", responsibility: RESP, briefing: BRIEF });
    expect(parseLink(`?room=liber&responsibility=${RESP}&item=${ITEM}`)).toMatchObject({ panel: "responsibilities", item: ITEM });
    expect(parseLink(`?room=liber&artifact=${ART}`)).toMatchObject({ panel: "library", artifact: ART });
    expect(parseLink(`?room=liber&job=${JOB}`)).toMatchObject({ panel: "activity", job: JOB });
    expect(parseLink(`?room=liber&decision=${DEC}`)).toMatchObject({ panel: "activity", decision: DEC });
  });

  it("reads the links the server writes today, panel named", () => {
    expect(parseLink(`?room=liber&panel=automations&reminder=${REM}`)).toMatchObject({ panel: "automations", reminder: REM });
    expect(parseLink(`?room=liber&panel=responsibilities&responsibility=${RESP}&item=${ITEM}`)).toMatchObject({ panel: "responsibilities", responsibility: RESP, item: ITEM });
    expect(parseLink(`?room=liber&panel=responsibilities&responsibility=&item=${ITEM}`)).toMatchObject({ responsibility: null, item: ITEM });
    expect(parseLink(`?room=liber&panel=activity&decision=${DEC}`)).toMatchObject({ panel: "activity", decision: DEC });
  });

  it("drops an id that is not an id, and keeps an object only in the panel that holds it", () => {
    expect(parseLink("?room=liber&reminder=../../x&item=<script>")).toMatchObject({ panel: null, reminder: null, item: null });
    const link = parseLink(`?room=liber&panel=library&artifact=${ART}&job=${JOB}&decision=${DEC}&reminder=${REM}`);
    expect(focusOf(link)).toEqual({ ...NO_FOCUS, panel: "library", artifact: ART });
    expect(focusOf({ ...NO_FOCUS, panel: "activity", job: JOB, decision: DEC, item: ITEM }, "keep my week")).toEqual({ ...NO_FOCUS, panel: "activity", job: JOB, decision: DEC, prompt: "keep my week" });
  });
});

describe("the address follows what is open", () => {
  const stream: StreamRef = { stream: "thread", threadId: THREAD as never, spaceId: null };
  const companion: StreamRef = { stream: "companion" };

  it("keeps the panel, its object and the conversation, so a reload lands on the same thing", () => {
    const focus = { ...NO_FOCUS, panel: "library" as const, artifact: ART };
    const search = addressFor("", { focus, stream });
    expect(parseLink(search)).toMatchObject({ room: "liber", panel: "library", artifact: ART, thread: THREAD });
    expect(addressFor("", { focus, stream: companion })).toBe(`?room=liber&panel=library&artifact=${ART}`);
  });

  it("drops the panel and object once the panel is closed, keeps the open Liber conversation, and leaves non-link params alone", () => {
    const open = addressFor("?prompt=hello", { focus: { ...NO_FOCUS, panel: "activity", job: JOB }, stream });
    expect(open).toContain("prompt=hello");
    const closed = addressFor(open, { focus: NO_FOCUS, stream });
    expect(closed).toContain("prompt=hello");
    expect(parseLink(closed)).toMatchObject({ room: "liber", panel: null, job: null, thread: THREAD });
    expect(addressFor("", { focus: NO_FOCUS, stream: companion })).toBe("?room=liber");
    expect(addressFor(`?room=liber&panel=library&artifact=${ART}&spotlight=1&reminder=${REM}`, null)).toBe("");
    expect(addressFor(`?prompt=hello&room=liber&thread=${THREAD}`, null)).toBe("?prompt=hello");
  });

  it("writes only the objects of the open panel", () => {
    const stale = { ...NO_FOCUS, panel: "automations" as const, reminder: REM, artifact: ART, job: JOB };
    expect(addressFor("", { focus: stale, stream: companion })).toBe(`?room=liber&panel=automations&reminder=${REM}`);
  });

  it("replaces one object with another when a second link arrives", () => {
    const first = addressFor("", { focus: { ...NO_FOCUS, panel: "library", artifact: ART }, stream: companion });
    const second = addressFor(first, { focus: { ...NO_FOCUS, panel: "responsibilities", item: ITEM }, stream: companion });
    expect(second).toBe(`?room=liber&panel=responsibilities&item=${ITEM}`);
  });
});

describe("links the app follows in place", () => {
  it("takes its own links, relative or absolute", () => {
    expect(shellLinkOf(`/?room=liber&panel=library&artifact=${ART}`, ORIGIN)).toMatchObject({ panel: "library", artifact: ART });
    expect(shellLinkOf(`${ORIGIN}/?room=liber&thread=${THREAD}`, ORIGIN)).toMatchObject({ thread: THREAD });
    expect(shellLinkOf("?room=liber&panel=activity", `${ORIGIN}`)).toMatchObject({ panel: "activity" });
    expect(shellLinkOf("/?room=inbox", ORIGIN)).toMatchObject({ room: "inbox" });
  });

  it("leaves every other link to the browser", () => {
    for (const href of ["https://evil.example/?room=liber", "//evil.example/?room=liber", "/admin?room=liber", "/", "/?spotlight=1", "javascript:alert(1)", "mailto:a@b.c"]) {
      expect(shellLinkOf(href, ORIGIN), href).toBeNull();
    }
  });
});

const responsibility = (id: string, status: Responsibility["status"] = "active") => ({ id, status }) as Responsibility;
const item = (id: string, responsibilityId: string, status: ReviewItem["status"] = "open") => ({ id, responsibilityId, status }) as ReviewItem;
const briefing = (id: string) => ({ id }) as Briefing;
const none = { responsibility: null, briefing: null, item: null };

describe("what a responsibilities link points at", () => {
  const shown = [responsibility(RESP)];

  it("prefers the item, then the briefing, then the responsibility", () => {
    const items = [item(uuid(20), RESP), item(ITEM, RESP)];
    expect(targetOf({ responsibility: RESP, briefing: BRIEF, item: ITEM }, shown, items, [briefing(BRIEF)])).toEqual({ key: `item:${ITEM}`, id: `needs-${RESP}`, row: 1 });
    expect(targetOf({ responsibility: RESP, briefing: BRIEF, item: null }, shown, items, [briefing(uuid(21)), briefing(BRIEF)])).toEqual({ key: `briefing:${BRIEF}`, id: "briefings", row: 1 });
    expect(targetOf({ responsibility: RESP, briefing: null, item: null }, shown, items, [])).toEqual({ key: `responsibility:${RESP}`, id: `responsibility-${RESP}`, row: null });
    expect(targetOf(none, shown, items, [])).toBeNull();
  });

  it("says plainly when the thing is gone, instead of landing somewhere else", () => {
    expect(targetOf({ ...none, item: ITEM }, shown, [item(ITEM, RESP, "resolved")], [])).toEqual({ note: "That item is no longer waiting for you." });
    expect(targetOf({ ...none, item: ITEM }, [], [item(ITEM, RESP)], [])).toEqual({ note: "That item is no longer waiting for you." });
    expect(targetOf({ ...none, briefing: BRIEF }, shown, [], [])).toEqual({ note: "That briefing is no longer listed." });
    expect(targetOf({ ...none, responsibility: RESP }, [], [], [])).toEqual({ note: "That responsibility is no longer listed." });
  });

  it("counts only the open items a card lists", () => {
    const items = [item(uuid(30), RESP), item(uuid(31), RESP, "resolved"), item(uuid(32), uuid(99))];
    expect(needsLook(items, RESP).map((i) => i.id)).toEqual([uuid(30)]);
  });
});
