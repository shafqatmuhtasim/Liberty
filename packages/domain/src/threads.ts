import type { Instant, LedgerId, SpaceId, ThreadId } from './ids';
import type { StreamRef } from './blocks';

/** The three kinds of conversation Liber keeps. `main` is the companion stream, so its history and id never change. */
export type ThreadKind = 'main' | 'space' | 'thread';

/** How a thread came to be: started empty, split from chosen messages, or branched from a point in another thread. */
export type ThreadOrigin = 'new' | 'split' | 'branch' | 'saved';

/**
 * One row of the thread registry. It carries no message text, so it can sit in a device's memory and in the
 * change feed without ever outliving a forgotten message. `unread` and `firstUnread` are for the device asking.
 */
export interface ThreadSummary {
  /** `companion`, `space:<id>` or `thread:<id>`: the same key the session and ledger tables use. */
  readonly key: string;
  readonly stream: StreamRef;
  readonly kind: ThreadKind;
  /** Null until someone names it. The room shows the Space's name or a dated fallback. */
  readonly title: string | null;
  readonly spaceId: SpaceId | null;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly origin: ThreadOrigin;
  /** The conversation this one was split or branched from, and the message to return to. */
  readonly parentKey: string | null;
  readonly originLedgerId: LedgerId | null;
  readonly createdAt: Instant;
  readonly lastAt: Instant | null;
  readonly unread: number;
  /** The oldest message from Liber this device has not read: where a return to the thread lands. */
  readonly firstUnread: LedgerId | null;
}

export interface ThreadPatch {
  readonly title?: string | null;
  readonly pinned?: boolean;
  readonly archived?: boolean;
}

export interface NewThread {
  /** Chosen by the client so a retried request cannot make a second thread. */
  readonly id: ThreadId;
  readonly title: string;
  readonly spaceId: SpaceId | null;
}

export interface SplitRequest {
  readonly id: ThreadId;
  readonly title: string;
  readonly from: StreamRef;
  /** `selected` copies exactly these messages. `branch` copies everything up to and including the last one. */
  readonly mode: 'selected' | 'branch';
  readonly ledgerIds: readonly LedgerId[];
}

export interface DecisionDraft {
  readonly id: string;
  readonly stream: StreamRef;
  readonly title: string;
  readonly body: string;
  readonly sources: readonly LedgerId[];
}

export interface DecisionRecord {
  readonly id: string;
  readonly streamKey: string;
  readonly spaceId: SpaceId | null;
  readonly title: string;
  readonly body: string;
  readonly at: Instant;
}

export type RecallHit =
  | { readonly kind: 'decision'; readonly decision: DecisionRecord }
  | { readonly kind: 'message'; readonly streamKey: string; readonly ledgerId: LedgerId; readonly excerpt: string; readonly at: Instant }
  | { readonly kind: 'thread'; readonly streamKey: string };

/** One line of a temporary chat as the client sends it. The server keeps none of it. */
export interface TemporaryLine {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

/** What a temporary chat streams back. There is no message id because nothing is stored. */
export type TemporaryEvent =
  | { readonly ev: 'text'; readonly delta: string }
  | { readonly ev: 'done' }
  | { readonly ev: 'interrupted'; readonly why: 'cancelled' | 'backend_lost' };

export const TEMPORARY_LINES_MAX = 40;
export const TEMPORARY_TEXT_MAX = 8_000;

export const TITLE_MAX = 80;

/** A title as it is stored: trimmed, one line, clipped. Null when nothing is left. */
export function cleanTitle(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const one = raw.replace(/\s+/g, ' ').trim();
  if (one === '') return null;
  return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX - 1)}…` : one;
}

/** The registry key for a stream. Mirrors the engine's session key, which is what existing histories hang off. */
export function threadKey(stream: StreamRef): string {
  switch (stream.stream) {
    case 'companion':
      return 'companion';
    case 'space':
      return `space:${stream.spaceId}`;
    case 'thread':
      return `thread:${stream.threadId}`;
  }
}

/** The stream a registry key names, or null when the key is not one of ours. */
export function streamOfKey(key: string, spaceId: SpaceId | null = null): StreamRef | null {
  if (key === 'companion') return { stream: 'companion' };
  if (key.startsWith('space:')) return { stream: 'space', spaceId: key.slice(6) as SpaceId };
  if (key.startsWith('thread:')) return { stream: 'thread', threadId: key.slice(7) as ThreadId, spaceId };
  return null;
}
