/**
 * Liber's long-term memory: notes titled "Memory · <topic>", every one sent to Liber with every message.
 * Each is held to about a hundred words, so all of them fit in every turn without crowding the chat out.
 */
export const MEMORY_MAX_CHARS = 600;

const MEMORY_TITLE = /^Memory\s*[·:]/i;

/** True for a note that is one of Liber's memories, by its title. */
export const isMemoryTitle = (title: unknown): boolean => typeof title === 'string' && MEMORY_TITLE.test(title.trim());
