import type { StreamRef } from "@liberty/domain";
import type { Health, TimeRule, Usage } from "./wire";

/** Where the owner was when they asked, kept as plain provenance on what they created. */
export function streamOrigin(stream: StreamRef): Record<string, string> {
  if (stream.stream === "companion") return { stream: "companion" };
  if (stream.stream === "space") return { stream: "space", spaceId: stream.spaceId };
  return { stream: "thread", threadId: stream.threadId };
}

/** The text a person typed in the composer and sent here as `?prompt=`. A preset to review, never an action. */
export function presetPrompt(search: string): string {
  const raw = new URLSearchParams(search).get("prompt") ?? "";
  return raw.replace(/\s+/g, " ").trim().slice(0, 400);
}

export type Repeat = "once" | "daily" | "weekly" | "monthly";

export interface ReminderForm {
  readonly repeat: Repeat;
  readonly date: string;
  readonly time: string;
  readonly days: readonly number[];
  readonly day: number;
  readonly tz: string;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds the typed rule the server stores. Free text is never turned into a time here or anywhere. */
export function ruleOfForm(form: ReminderForm): { readonly rule: TimeRule } | { readonly error: string } {
  if (!CLOCK.test(form.time)) return { error: "Pick a time." };
  const { tz, time } = form;
  if (form.repeat === "once") return DATE.test(form.date) ? { rule: { kind: "once", date: form.date, time, tz } } : { error: "Pick a date." };
  if (form.repeat === "daily") return { rule: { kind: "daily", times: [time], tz } };
  if (form.repeat === "weekly") return form.days.length > 0 ? { rule: { kind: "weekly", days: [...form.days].sort(), times: [time], tz } } : { error: "Pick at least one day." };
  return Number.isInteger(form.day) && form.day >= 1 && form.day <= 31 ? { rule: { kind: "monthly", day: form.day, times: [time], tz } } : { error: "Pick a day from 1 to 31." };
}

export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** A moment as the viewer reads it: "Mon 14 Dec, 09:00". */
export function formatWhen(iso: string | null): string {
  if (iso === null) return "Not scheduled";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "Not scheduled";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
}

export function ago(iso: string | null, nowMs: number): string {
  if (iso === null) return "never";
  const minutes = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${String(hours)}h ago` : `${String(Math.round(hours / 24))}d ago`;
}

export interface HealthWords {
  readonly tone: "plain" | "accent" | "attention";
  readonly text: string;
}

/** Never claims a read it did not make: a failed or overdue read says so, in words. */
export function healthWords(health: Health, nowMs: number): HealthWords {
  switch (health.state) {
    case "never":
      return { tone: "plain", text: "Not read yet" };
    case "fresh":
      return { tone: "accent", text: `Read ${ago(health.lastSuccessAt, nowMs)}` };
    case "stale":
      return { tone: "attention", text: `Out of date: last read ${ago(health.lastSuccessAt, nowMs)}` };
    case "failed":
      return { tone: "attention", text: `Can’t read Zitemaker${health.lastFailure ? `: ${health.lastFailure}` : ""}. Last good read ${ago(health.lastSuccessAt, nowMs)}` };
  }
}

const METRIC: Readonly<Record<Usage["metric"], string>> = {
  checks: "reads",
  notifications: "alerts",
  followUps: "follow-ups",
  prospect_runs: "prospect runs",
};

export const usageWords = (usage: readonly Usage[]): string => usage.map((u) => `${String(u.used)} of ${String(u.limit)} ${METRIC[u.metric]}`).join(" · ");

/** A draft is both a subject and a body, or nothing: the lead alone goes over with no draft. */
export function draftError(subject: string, body: string): string | null {
  const s = subject.trim() !== "";
  const b = body.trim() !== "";
  if (s !== b) return "Write both a subject and a message, or leave both empty.";
  return subject.length > 200 || body.length > 10_000 ? "That draft is too long." : null;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
