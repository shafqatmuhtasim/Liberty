import type { IsoDate } from "@liberty/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { daysBetween, dueLabel, greeting, lastDays, localDay, shiftDay } from "../shell/time";

const day = (iso: string) => iso as IsoDate;
const at = (year: number, month: number, date: number, hour = 12, minute = 0) => new Date(year, month - 1, date, hour, minute).getTime();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("calendar days", () => {
  it("shifts across month and year ends", () => {
    expect(shiftDay(day("2026-01-31"), 1)).toBe("2026-02-01");
    expect(shiftDay(day("2026-03-01"), -1)).toBe("2026-02-28");
    expect(shiftDay(day("2028-03-01"), -1)).toBe("2028-02-29");
    expect(shiftDay(day("2026-12-31"), 1)).toBe("2027-01-01");
    expect(shiftDay(day("2027-01-01"), -1)).toBe("2026-12-31");
  });

  it("counts whole days between two dates", () => {
    expect(daysBetween(day("2026-12-12"), day("2026-12-12"))).toBe(0);
    expect(daysBetween(day("2026-12-31"), day("2027-01-02"))).toBe(2);
    expect(daysBetween(day("2027-01-02"), day("2026-12-31"))).toBe(-2);
    expect(daysBetween(day("2026-02-27"), day("2026-03-02"))).toBe(3);
  });

  it("lists the last days oldest first, ending today, across a year end", () => {
    expect(lastDays(7, at(2027, 1, 3))).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  it("never repeats or skips a day when the clocks change", () => {
    vi.stubEnv("TZ", "America/New_York");
    // Spring forward is 8 March 2026 (a 23 hour day), fall back is 1 November 2026 (a 25 hour day).
    expect(lastDays(4, at(2026, 3, 9, 0, 30))).toEqual(["2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09"]);
    expect(lastDays(4, at(2026, 11, 2, 0, 30))).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(lastDays(3, at(2026, 11, 1, 23, 30))).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(localDay(at(2026, 11, 1, 23, 30))).toBe("2026-11-01");
  });

  it("counts a day across daylight saving as one day", () => {
    vi.stubEnv("TZ", "Europe/London");
    expect(daysBetween(day("2026-03-28"), day("2026-03-30"))).toBe(2);
    expect(daysBetween(day("2026-10-24"), day("2026-10-26"))).toBe(2);
  });
});

describe("due dates in words", () => {
  const now = at(2026, 12, 12, 9, 15); // a Saturday

  it("says Today, Tomorrow and Yesterday", () => {
    expect(dueLabel(day("2026-12-12"), now)).toEqual({ words: "Today", tone: "today" });
    expect(dueLabel(day("2026-12-13"), now)).toEqual({ words: "Tomorrow", tone: "later" });
    expect(dueLabel(day("2026-12-11"), now)).toEqual({ words: "Yesterday", tone: "overdue" });
  });

  it("uses a short weekday from two to six days ahead", () => {
    expect(dueLabel(day("2026-12-14"), now)).toEqual({ words: "Mon", tone: "later" });
    expect(dueLabel(day("2026-12-15"), now)).toEqual({ words: "Tue", tone: "later" });
    expect(dueLabel(day("2026-12-18"), now)).toEqual({ words: "Fri", tone: "later" });
  });

  it("uses the date from a week ahead, and overdue dates are marked overdue", () => {
    expect(dueLabel(day("2026-12-19"), now)).toEqual({ words: "19 Dec", tone: "later" });
    expect(dueLabel(day("2026-12-09"), now)).toEqual({ words: "9 Dec", tone: "overdue" });
    expect(dueLabel(day("2026-01-05"), now)).toEqual({ words: "5 Jan", tone: "overdue" });
  });

  it("adds the year only when it is another year", () => {
    expect(dueLabel(day("2027-01-12"), now)).toEqual({ words: "12 Jan 2027", tone: "later" });
    expect(dueLabel(day("2025-12-31"), now)).toEqual({ words: "31 Dec 2025", tone: "overdue" });
  });

  it("reads the weekday across a month and year end", () => {
    const newYearsEve = at(2026, 12, 30, 23, 50);
    expect(dueLabel(day("2026-12-31"), newYearsEve).words).toBe("Tomorrow");
    expect(dueLabel(day("2027-01-01"), newYearsEve).words).toBe("Fri");
    expect(dueLabel(day("2027-01-05"), newYearsEve).words).toBe("Tue");
    expect(dueLabel(day("2027-01-06"), newYearsEve).words).toBe("6 Jan 2027");
    const leapDay = at(2028, 2, 28, 8, 0);
    expect(dueLabel(day("2028-02-29"), leapDay).words).toBe("Tomorrow");
    expect(dueLabel(day("2028-03-01"), leapDay).words).toBe("Wed");
  });

  it("counts local days, not 24 hour blocks, when the clocks change", () => {
    vi.stubEnv("TZ", "America/New_York");
    // 11:30pm on the night before spring forward: the next day is Tomorrow even though it is only 22.5 hours away.
    const late = at(2026, 3, 7, 23, 30);
    expect(dueLabel(day("2026-03-08"), late).words).toBe("Tomorrow");
    expect(dueLabel(day("2026-03-07"), late).words).toBe("Today");
    // 12:30am on the day after fall back: yesterday is the 25 hour day, still Yesterday.
    const early = at(2026, 11, 2, 0, 30);
    expect(dueLabel(day("2026-11-01"), early)).toEqual({ words: "Yesterday", tone: "overdue" });
    expect(dueLabel(day("2026-11-02"), early).words).toBe("Today");
  });
});

describe("the greeting", () => {
  it("has no full stop", () => {
    expect(greeting(at(2026, 12, 12, 3))).toBe("Still up");
    expect(greeting(at(2026, 12, 12, 9))).toBe("Good morning");
    expect(greeting(at(2026, 12, 12, 15))).toBe("Good afternoon");
    expect(greeting(at(2026, 12, 12, 21))).toBe("Good evening");
  });
});
