/**
 * How much of a chat Liber re-reads each turn. Every turn sends the conversation again, so an endless chat
 * would cost more quota every message and in the end overflow the model. Liber reads the newest messages that
 * fit, about 12k tokens, and is told how many older ones were left out. What matters for longer lives in the
 * brief (spaces, tasks, persona and notes), which is sent in full every turn.
 */
export const HISTORY_BUDGET_CHARS = 48_000;

/** The newest lines that fit the budget, oldest first. The newest line always goes, however long. */
export function fitHistory(lines: readonly string[], budget = HISTORY_BUDGET_CHARS): string[] {
  let used = 0;
  let start = lines.length;
  while (start > 0) {
    const size = (lines[start - 1] ?? '').length + 1;
    if (used + size > budget && start < lines.length) break;
    used += size;
    start -= 1;
  }
  if (start === 0) return [...lines];
  const left = start === 1 ? '1 earlier message in this chat was' : `${String(start)} earlier messages in this chat were`;
  return [`os: ${left} left out to save room. Ask the user if you need something from before.`, ...lines.slice(start)];
}
