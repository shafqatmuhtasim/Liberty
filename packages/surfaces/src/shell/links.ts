import type { StreamRef, ThreadId } from "@liberty/domain";
import { isOperatorPage } from "./operator-pages";
import type { OperatorPage } from "./operator-pages";

/** What a link into the app can ask for. A result link takes precedence over the default destination. */
export interface ShellLink {
  readonly room: string | null;
  readonly spotlight: boolean;
  readonly panel: OperatorPage | null;
  readonly job: string | null;
  readonly thread: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (value: string | null): string | null => (value !== null && UUID.test(value) ? value.toLowerCase() : null);

export const LINK_KEYS = ["room", "spotlight", "panel", "job", "thread"] as const;

/**
 * `?room=liber&panel=activity&job=<uuid>` opens that job in Activity, and `?room=liber&thread=<uuid>` opens that thread.
 * Anything malformed is dropped rather than guessed at, and a thread or panel link implies the Liber room.
 */
export function parseLink(search: string): ShellLink {
  const params = new URLSearchParams(search);
  const panel = params.get("panel");
  const thread = uuidOrNull(params.get("thread"));
  const room = params.get("room");
  return {
    room: room ?? (thread !== null || isOperatorPage(panel) ? "liber" : null),
    spotlight: params.get("spotlight") === "1",
    panel: isOperatorPage(panel) ? panel : null,
    job: uuidOrNull(params.get("job")),
    thread,
  };
}

/** The URL that reopens a thread, for copying or for a message that points back at it. */
export function threadLink(threadId: ThreadId | string): string {
  return `/?${new URLSearchParams({ room: "liber", thread: String(threadId) }).toString()}`;
}

/** The URL for one page of the operator surface, optionally focused on one job. */
export function panelLink(panel: OperatorPage, job?: string): string {
  const params = new URLSearchParams({ room: "liber", panel });
  if (job !== undefined && uuidOrNull(job) !== null) params.set("job", job);
  return `/?${params.toString()}`;
}

/** The conversation a link names, or null when it names none. */
export function linkStream(link: ShellLink): StreamRef | null {
  return link.thread === null ? null : { stream: "thread", threadId: link.thread as ThreadId, spaceId: null };
}
