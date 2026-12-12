import type { Tone } from "@liberty/ds";
import type { DecisionWire, GrantWire, StateKey } from "./types";

const WAITING: ReadonlySet<StateKey> = new Set(["needs_decision", "needs_verification"]);
const BROKEN: ReadonlySet<StateKey> = new Set(["not_applied", "failed"]);
const SETTLED: ReadonlySet<StateKey> = new Set(["done", "existing"]);
const HANDED_ON: ReadonlySet<StateKey> = new Set(["awaiting_review", "provider_pending"]);

/** The pastel a decision's state wears: amber waits on you, red did not happen, emerald is done, teal is with someone else. */
export function toneOf(decision: Pick<DecisionWire, "state">): Tone {
  const { key } = decision.state;
  if (WAITING.has(key)) return "amber";
  if (BROKEN.has(key)) return "red";
  if (SETTLED.has(key)) return "emerald";
  return HANDED_ON.has(key) ? "teal" : "neutral";
}

const REFUSALS: Readonly<Record<string, string>> = {
  changed: "It changed after you opened it. Look at the new version before deciding.",
  retarget: "The record changed since this was proposed, so it needs a new request.",
  expired: "It was not decided in time. Ask again if you still want it.",
  unavailable: "The destination could not be checked, so nothing was sent. Try again in a moment.",
  not_pending: "This was already decided.",
  not_allowed: "That is not allowed for this action.",
  missing: "This request no longer exists.",
  conflict: "That request key was already used for different content.",
  unknown_account: "That account is not connected.",
  unknown_operation: "That action is not switched on for this account.",
};

export function refusalWords(error: string, issues: readonly string[]): string {
  const base = REFUSALS[error];
  const detail = issues.filter((issue) => issue.trim() !== "").join(" ");
  if (error === "invalid") return detail === "" ? "Some of the details are not valid." : `Check the details: ${detail}`;
  if (base === undefined) return detail === "" ? "Something went wrong. Nothing was sent." : detail;
  return error === "not_allowed" && detail !== "" ? `${base} ${detail}` : base;
}

export function originWords(origin: DecisionWire["origin"]): string {
  const who = origin.kind === "owner_ui" ? "You asked for this" : origin.kind === "pipeline" ? "Prepared by your pipeline" : "Prepared by Liber";
  return origin.taint === "tainted" ? `${who}, using outside content` : who;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function expiryWords(expiresAt: string, now: number): string {
  const left = Date.parse(expiresAt) - now;
  if (!Number.isFinite(left) || left <= 0) return "Expired";
  if (left < HOUR) return `Expires in ${String(Math.max(1, Math.round(left / 60_000)))} min`;
  return left < DAY ? `Expires in ${String(Math.round(left / HOUR))} h` : `Expires in ${String(Math.round(left / DAY))} d`;
}

const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

export function grantWords(grant: GrantWire): string {
  const pins = [...(grant.scope.targets ?? []), ...(grant.scope.recipients ?? [])];
  const uses = grant.maxUses === null ? `${plural(grant.uses, "use")} so far` : `${String(grant.uses)} of ${plural(grant.maxUses, "use")}`;
  return `${pins.join(", ")} · ${uses}`;
}

/** The three things that are never the same: the draft being reviewed, the dashboard's own approval, and delivery. */
export function stageNote(decision: Pick<DecisionWire, "account" | "operation" | "state">): string | null {
  if (decision.account.provider !== "zitemaker" || decision.operation !== "add_draft") return null;
  const key = decision.state.key;
  if (key === "needs_decision") return "Allowing this only submits the draft for review. A person approves it, sends it and marks it sent in the dashboard.";
  return key === "awaiting_review" || key === "needs_verification" ? "Liber never approves, sends or marks a draft sent." : null;
}

export const canGrantNote = "A standing permission covers only this account, action and target, expires, and can be revoked at any time.";
