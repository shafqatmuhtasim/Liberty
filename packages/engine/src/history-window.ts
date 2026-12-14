import type { EpochHandoffSummary, Label } from '@liberty/domain';

/**
 * How much of a chat Liber re-reads each turn. Every turn sends the conversation again, so an endless chat
 * would cost more quota every message and in the end overflow the model. Liber reads the newest messages that
 * fit, and prepends a cache-safe Epoch Handoff when an epoch cut has been committed.
 */
export const HISTORY_BUDGET_CHARS = 48_000;
export const EPOCH_HANDOFF_BUDGET_CHARS = 160_000;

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

export function formatEpochHandoff(summary: EpochHandoffSummary, coveredCount: number, label: Label = 'assistant'): string {
  const parts: string[] = [`goal: ${summary.goal}`];
  if (summary.decisions.length > 0) parts.push(`decisions: ${summary.decisions.join('; ')}`);
  if (summary.constraints.length > 0) parts.push(`constraints: ${summary.constraints.join('; ')}`);
  if (summary.activeIds.length > 0) parts.push(`active ids: ${summary.activeIds.join(', ')}`);
  if (summary.openQuestions.length > 0) parts.push(`open questions: ${summary.openQuestions.join('; ')}`);
  const tag = label === 'external' ? ' [external]' : '';
  return `os${tag}: [Epoch handoff covering ${String(coveredCount)} earlier messages] ${parts.join(' | ')}`;
}

/** Keeps the epoch handoff line anchored first (if present) and fits uncovered turns within `budget`. */
export function fitHistoryWithHandoff(lines: readonly string[], handoffLine: string | null, budget = EPOCH_HANDOFF_BUDGET_CHARS): string[] {
  if (!handoffLine) return fitHistory(lines, budget);
  const reserve = handoffLine.length + 2;
  const tailBudget = Math.max(4_000, budget - reserve);
  const fitted = fitHistory(lines, tailBudget);
  return [handoffLine, ...fitted];
}
