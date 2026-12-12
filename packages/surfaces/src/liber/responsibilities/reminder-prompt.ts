import { WEEKDAYS, type Repeat } from "./logic";

const weekdays = /\b(on|every) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;
const clock = /\bat (\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/i;

function readTime(match: RegExpExecArray | null): string | null {
  if (!match) return null;
  const hour = Number(match[1]);
  const suffix = match[3]?.toLowerCase();
  if (suffix && (hour < 1 || hour > 12)) return null;
  if (!suffix && (hour > 23 || !match[2])) return null;
  const value = suffix ? (hour % 12) + (suffix === "pm" ? 12 : 0) : hour;
  return String(value).padStart(2, "0") + ":" + (match[2] ?? "00");
}

function dayOfWeek(name: string) {
  return WEEKDAYS.findIndex(day => day.toLowerCase() === name.slice(0, 3).toLowerCase());
}

function dateString(d: Date) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

/** Extract explicit local dates and times for review. Never schedule on a parser guess. */
export function reminderDefaults(input: string, now = new Date()) {
  const date = new Date(now);
  const weekly = weekdays.exec(input);
  const day = weekly ? dayOfWeek(weekly[2]!) : now.getDay();
  const daily = /\b(every day|daily)\b/i;
  const repeat: Repeat = weekly?.[1]?.toLowerCase() === "every" ? "weekly" : daily.test(input) ? "daily" : "once";
  const time = readTime(clock.exec(input));
  if (weekly) date.setDate(date.getDate() + ((day - date.getDay() + 7) % 7));
  else if (/\btomorrow\b/i.test(input)) date.setDate(date.getDate() + 1);
  const subject = input.replace(/^remind me\s*/i, "").replace(weekdays, "").replace(daily, "").replace(/\b(today|tomorrow)\b/i, "");
  const title = (time ? subject.replace(clock, "") : subject).trim().replace(/^to\s+/i, "").replace(/\s+/g, " ");
  return { title, repeat, date: dateString(date), time: time ?? "09:00", days: [day] };
}
