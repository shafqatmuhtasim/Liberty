import type { LedgerId, LedgerMessage, ThreadSummary } from "@liberty/domain";

/** One row of a conversation as it is drawn: a date label between days, or a message. */
export type Row =
  | { readonly kind: "day"; readonly key: string; readonly label: string }
  | { readonly kind: "message"; readonly key: string; readonly message: LedgerMessage };

const dayOf = (at: string): string => {
  const date = new Date(at);
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/** "Today", "Yesterday", or the date. The year shows only when it is not this one. */
export function dayLabel(at: string, now: Date = new Date()): string {
  const date = new Date(at);
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** Messages with a date separator wherever the day changes. A message still being sent has no day of its own yet. */
export function withSeparators(messages: readonly LedgerMessage[], now: Date = new Date()): readonly Row[] {
  const rows: Row[] = [];
  let last = "";
  for (const message of messages) {
    const day = dayOf(message.at);
    if (day !== last) {
      rows.push({ kind: "day", key: `day-${day}`, label: dayLabel(message.at, now) });
      last = day;
    }
    rows.push({ kind: "message", key: message.id, message });
  }
  return rows;
}

/** The message a return to this conversation lands on: Liber's oldest unread line, if it is among those loaded. */
export function unreadAnchor(messages: readonly LedgerMessage[], thread: Pick<ThreadSummary, "firstUnread" | "unread"> | undefined): LedgerId | null {
  if (!thread || thread.unread === 0 || thread.firstUnread === null) return null;
  return messages.some((m) => m.id === thread.firstUnread) ? thread.firstUnread : null;
}

/** The newest message Liber wrote that has an id the server knows, which is what a read mark can point at. */
export function newestReadable(messages: readonly LedgerMessage[]): LedgerId | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as LedgerMessage;
    if (m.principal === "assistant" && !String(m.id).startsWith("pending-")) return m.id;
  }
  return null;
}

/** Only a reply written in Plan mode that nobody has started yet shows Start. */
export const canStart = (message: LedgerMessage): boolean => message.plan === "open";

/** The plain words of a message, for a title, a decision or an excerpt. */
export function wordsOf(message: LedgerMessage): string {
  return message.parts
    .map((part) => (part.part === "text" ? part.text : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** A title to offer for a thread made from these messages: the first words of the first one. */
export function suggestTitle(messages: readonly LedgerMessage[], chosen: ReadonlySet<LedgerId>): string {
  const first = messages.find((m) => chosen.has(m.id));
  const words = first ? wordsOf(first) : "";
  if (words === "") return "New thread";
  return words.length > 48 ? `${words.slice(0, 47).trimEnd()}…` : words;
}

/** The messages picked, oldest first, so a split reads in order whatever order they were ticked in. */
export function chosenInOrder(messages: readonly LedgerMessage[], chosen: ReadonlySet<LedgerId>): readonly LedgerMessage[] {
  return messages.filter((m) => chosen.has(m.id));
}

/** Toggles a message in a selection without touching the set it was given. */
export function toggled(chosen: ReadonlySet<LedgerId>, id: LedgerId): ReadonlySet<LedgerId> {
  const next = new Set(chosen);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Threads for a list: archived ones only when asked, and a filter by words in the title. Main chat always shows. */
export function visibleThreads(threads: readonly ThreadSummary[], opts: { readonly archived: boolean; readonly filter: string }): readonly ThreadSummary[] {
  const needle = opts.filter.trim().toLowerCase();
  return threads.filter((t) => {
    if (t.kind === "main") return true;
    if (t.archived !== opts.archived) return false;
    return needle === "" || threadName(t).toLowerCase().includes(needle);
  });
}

/** What a conversation is called in a list: its title, Main chat, or a dated fallback. */
export function threadName(thread: Pick<ThreadSummary, "kind" | "title" | "createdAt">): string {
  if (thread.kind === "main") return "Main chat";
  if (thread.title) return thread.title;
  return `Thread · ${new Date(thread.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}
