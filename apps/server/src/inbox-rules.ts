import type { ConnectorId, Predicate, UrgencyRule } from '@liberty/domain';
import type { InboxRuleEntry } from './settings';

const splitTokens = (raw: string): string[] =>
  raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s !== '');

const GENERIC_SENDER_TOKENS = new Set(['vip', 'client', 'clients', 'customer', 'customers', '@me', 'me']);

function predicateOf(entry: InboxRuleEntry): Predicate | null {
  const tokens = splitTokens(entry.value);
  switch (entry.matchType) {
    case 'mentions_me': {
      const extra = tokens.filter((t) => !GENERIC_SENDER_TOKENS.has(t.toLowerCase()));
      if (extra.length === 0) return { is: 'mentions_me' };
      return { any: [{ is: 'mentions_me' }, { is: 'keyword_any', words: extra }] };
    }
    case 'sender_vip': {
      const clauses: [Predicate, ...Predicate[]] = [{ is: 'sender_in', list: 'vip' }];
      if (tokens.some((t) => t.toLowerCase() === 'client' || t.toLowerCase() === 'clients')) {
        clauses.push({ is: 'sender_in', list: 'client' });
      }
      const extra = tokens.filter((t) => !GENERIC_SENDER_TOKENS.has(t.toLowerCase()));
      if (extra.length > 0) clauses.push({ is: 'keyword_any', words: extra });
      return clauses.length === 1 ? clauses[0] : { any: clauses };
    }
    case 'sender_client': {
      const clauses: [Predicate, ...Predicate[]] = [{ is: 'sender_in', list: 'client' }];
      const extra = tokens.filter((t) => !GENERIC_SENDER_TOKENS.has(t.toLowerCase()));
      if (extra.length > 0) clauses.push({ is: 'keyword_any', words: extra });
      return clauses.length === 1 ? clauses[0] : { any: clauses };
    }
    case 'keyword':
      return tokens.length > 0 ? { is: 'keyword_any', words: tokens } : null;
    case 'tag':
      return tokens.length > 0 ? { is: 'tag_any', tags: tokens } : null;
    case 'awaiting_me':
      return { is: 'awaiting_me' };
    case 'deadline_hours': {
      const hours = Number(entry.value.trim());
      return Number.isFinite(hours) && hours > 0 ? { is: 'deadline_within', hours } : null;
    }
  }
}

/**
 * Deterministically compiles the user's saved Inbox triage rules for one connector into domain
 * `UrgencyRule[]`. Runs purely on card metadata and never touches an LLM.
 */
export function compileInboxRules(entries: readonly InboxRuleEntry[], connector: ConnectorId): readonly UrgencyRule[] {
  const out: UrgencyRule[] = [];
  for (const entry of entries) {
    if (!entry.enabled) continue;
    if (entry.connector !== 'all' && entry.connector.toLowerCase() !== connector.toLowerCase()) continue;
    const when = predicateOf(entry);
    if (!when) continue;
    out.push({ name: entry.name, when, urgency: entry.urgency });
  }
  return out;
}
