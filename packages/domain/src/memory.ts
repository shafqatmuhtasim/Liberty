/**
 * Liber's long-term memory: first-class typed `memory` items (plus legacy "Memory · <topic>" notes
 * during migration), categorized into Executive Core (pinned) and Life Map (unpinned index).
 */
export const MEMORY_MAX_CHARS = 600;

export const MEMORY_CATEGORIES = [
  'core',
  'person',
  'project',
  'preference',
  'commitment',
  'procedure',
  'pattern',
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_CATEGORY_LABEL: Readonly<Record<MemoryCategory, string>> = {
  core: 'Core',
  person: 'Person',
  project: 'Project',
  preference: 'Preference',
  commitment: 'Commitment',
  procedure: 'Procedure',
  pattern: 'Pattern',
};

export const isMemoryCategory = (value: unknown): value is MemoryCategory =>
  typeof value === 'string' && (MEMORY_CATEGORIES as readonly string[]).includes(value);

export type MemoryConfidence = 'stated' | 'observed';

/** Structured checkpoint written only on epoch cuts so KV prompt caches stay intact within an epoch. */
export interface EpochHandoffSummary {
  readonly goal: string;
  readonly decisions: readonly string[];
  readonly constraints: readonly string[];
  readonly activeIds: readonly string[];
  readonly openQuestions: readonly string[];
}

const MEMORY_TITLE = /^Memory\s*[·:]/i;

/** True for a legacy note that is one of Liber's memories, by its title. */
export const isMemoryTitle = (title: unknown): boolean => typeof title === 'string' && MEMORY_TITLE.test(title.trim());
