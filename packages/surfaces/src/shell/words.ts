import type { AnyItem, FieldChange, ItemChange, ItemId, ItemReader, KindName, Rejection } from "@liberty/domain";

const NOUN: Readonly<Partial<Record<KindName, string>>> = {
  space: "space",
  task: "task",
  decision: "decision",
  event: "event",
  note: "note",
  person: "person",
  habit: "habit",
  habit_log: "habit check-in",
  check_in: "energy check-in",
  day_plan: "day plan",
  observation: "observation",
  skill_track: "skill track",
  learn_slots: "learning slots",
  attempt: "practice attempt",
  curiosity: "curiosity",
  roast_kit: "roast kit",
};

export const nounOf = (kind: KindName): string => NOUN[kind] ?? kind.replace(/[/_]/g, " ");

/** The words a person would use for an item: its title, name or goal. */
export function titleOf(item: AnyItem | undefined): string | null {
  if (!item) return null;
  const fields = item.fields as Readonly<Record<string, unknown>>;
  for (const key of ["title", "name", "goal"]) {
    const value = fields[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

function titleInChange(change: ItemChange, read: ItemReader): string | null {
  for (const key of ["title", "name", "goal"]) {
    const field = change.changes.find((each) => each.field === key);
    if (field && typeof field.after === "string" && field.after.trim()) return field.after;
  }
  return titleOf(read.get(change.itemId as ItemId<KindName>) as AnyItem | undefined);
}

export function valueWords(value: unknown): string {
  if (value === null || value === undefined) return "nothing";
  if (typeof value === "string") return value.replace(/_/g, " ");
  if (typeof value === "number") return String(Math.round(value * 100) / 100);
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (Array.isArray(value)) return `${String(value.length)} ${value.length === 1 ? "entry" : "entries"}`;
  return "an update";
}

const fieldWords = (field: string) => field.replace(/_/g, " ");

/** One short line for a field change: "state: todo → done". */
export function changeWords(change: FieldChange, op: ItemChange["op"]): string {
  if (op === "create") return `${fieldWords(change.field)} ${valueWords(change.after)}`;
  return `${fieldWords(change.field)}: ${valueWords(change.before)} → ${valueWords(change.after)}`;
}

/** What a change does, as a person would say it: Add task “Ship the sign fix”. */
export function changeTitle(change: ItemChange, read: ItemReader, mood: "propose" | "did"): string {
  const title = titleInChange(change, read);
  const noun = nounOf(change.kind);
  const named = title ? `${noun} “${title}”` : noun;
  if (change.op === "patch" && change.kind === "task") {
    const state = change.changes.find((each) => each.field === "state");
    if (state?.after === "done") return mood === "propose" ? `Mark ${named} done` : `Done: ${title ?? noun}`;
  }
  const verbs = mood === "propose" ? { create: "Add", patch: "Change", archive: "Archive" } : { create: "Added", patch: "Updated", archive: "Archived" };
  return `${verbs[change.op]} ${named}`;
}

/** Up to three of the other fields a change touches. */
export function changeDetail(change: ItemChange): string | null {
  const skip = new Set(["title", "name", "goal", "graph", "layout"]);
  const lines = change.changes.filter((each) => !skip.has(each.field)).slice(0, 3);
  return lines.length > 0 ? lines.map((each) => changeWords(each, change.op)).join(" · ") : null;
}

export function rejectionWords(rejection: Rejection): string {
  switch (rejection.why) {
    case "invalid":
      return rejection.issues[0];
    case "source_forgotten":
      return "Its source was forgotten, so it can’t land.";
    case "session_cut":
      return "That conversation was reset, so this didn’t land.";
    case "undo_unavailable":
      return "That can’t be undone any more.";
    case "needs_ui_confirmation":
      return "This needs you to confirm it here first.";
  }
}
