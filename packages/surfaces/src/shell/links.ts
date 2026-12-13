import type { StreamRef, ThreadId } from "@liberty/domain";
import { isOperatorPage } from "./operator-pages";
import type { OperatorPage } from "./operator-pages";

/** The things a link can point at inside a panel. Each belongs to exactly one panel. */
export const OBJECT_PANEL = {
  job: "activity",
  decision: "activity",
  artifact: "library",
  reminder: "automations",
  responsibility: "responsibilities",
  briefing: "responsibilities",
  item: "responsibilities",
} as const satisfies Readonly<Record<string, OperatorPage>>;

export type ObjectKey = keyof typeof OBJECT_PANEL;

export const OBJECT_KEYS = Object.keys(OBJECT_PANEL) as readonly ObjectKey[];

export type LinkObjects = Readonly<Record<ObjectKey, string | null>>;

/** Which operator page is open in the Liber room, and which object in it (from a link) it should show. */
export interface LiberFocus extends LinkObjects {
  readonly prompt?: string;
  readonly panel: OperatorPage | null;
}

export const NO_FOCUS: LiberFocus = { panel: null, job: null, decision: null, artifact: null, reminder: null, responsibility: null, briefing: null, item: null };

/** What a link into the app can ask for. A result link takes precedence over the default destination. */
export interface ShellLink extends LinkObjects {
  readonly room: string | null;
  readonly spotlight: boolean;
  readonly panel: OperatorPage | null;
  readonly thread: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (value: string | null): string | null => (value !== null && UUID.test(value) ? value.toLowerCase() : null);

export const LINK_KEYS = ["room", "spotlight", "panel", "thread", ...OBJECT_KEYS] as const;

/**
 * `?room=liber&panel=activity&job=<uuid>` opens that job in Activity, `?room=liber&thread=<uuid>` opens that thread,
 * and `?room=liber&reminder=<uuid>` (or `responsibility`, `briefing`, `item`, `artifact`) opens the panel that holds
 * that object even when the link forgot to name it. Anything malformed is dropped rather than guessed at, and a
 * thread or panel link implies the Liber room.
 */
export function parseLink(search: string): ShellLink {
  const params = new URLSearchParams(search);
  const objects = Object.fromEntries(OBJECT_KEYS.map((key) => [key, uuidOrNull(params.get(key))])) as unknown as LinkObjects;
  const named = params.get("panel");
  const implied = OBJECT_KEYS.find((key) => objects[key] !== null);
  const panel = isOperatorPage(named) ? named : implied === undefined ? null : OBJECT_PANEL[implied];
  const thread = uuidOrNull(params.get("thread"));
  return {
    ...objects,
    room: params.get("room") ?? (thread !== null || panel !== null ? "liber" : null),
    spotlight: params.get("spotlight") === "1",
    panel,
    thread,
  };
}

/** Only the objects that live in the open panel: a link that mixes pages never leaves a stray id behind. */
function ownObjects(panel: OperatorPage | null, from: LinkObjects): LinkObjects {
  return Object.fromEntries(OBJECT_KEYS.map((key) => [key, panel !== null && OBJECT_PANEL[key] === panel ? from[key] : null])) as unknown as LinkObjects;
}

/** The panel state a link asks for. `prompt` is the words handed to a draft form, and only a person's own action sets it. */
export function focusOf(link: LinkObjects & { readonly panel: OperatorPage | null }, prompt?: string): LiberFocus {
  return { ...ownObjects(link.panel, link), panel: link.panel, ...(prompt ? { prompt } : {}) };
}

/**
 * The address for what is open now: its link keys replaced, everything else (such as `?prompt=`) kept. While in
 * Liber, the room and active conversation stay in the address alongside any open panel and its object, so a reload
 * lands on the same place; closing a panel drops its panel and object keys so it never reopens by itself, and leaving
 * Liber drops the Liber link keys.
 */
export function addressFor(search: string, open: { readonly focus: LiberFocus; readonly stream: StreamRef } | null): string {
  const params = new URLSearchParams(search);
  for (const key of LINK_KEYS) params.delete(key);
  if (open !== null) {
    params.set("room", "liber");
    const panel = open.focus.panel;
    if (panel !== null) {
      params.set("panel", panel);
      for (const key of OBJECT_KEYS) {
        const id = ownObjects(panel, open.focus)[key];
        if (id !== null) params.set(key, id);
      }
    }
    if (open.stream.stream === "thread") params.set("thread", open.stream.threadId);
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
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

/** The URL for an operator page focused on one typed object (such as an artifact in Library or a job in Activity). */
export function objectLink(panel: OperatorPage, object: ObjectKey, id: string): string {
  const params = new URLSearchParams({ room: "liber", panel });
  if (OBJECT_PANEL[object] === panel && uuidOrNull(id) !== null) params.set(object, id.toLowerCase());
  return `/?${params.toString()}`;
}

/** The conversation a link names, or null when it names none. */
export function linkStream(link: Pick<ShellLink, "thread">): StreamRef | null {
  return link.thread === null ? null : { stream: "thread", threadId: link.thread as ThreadId, spaceId: null };
}

/**
 * A link into this app, as the shell would read it, or null for anything else: another site, another path, or an
 * address that names no room, panel or thread. Only these are followed in place; the rest is left to the browser.
 */
export function shellLinkOf(href: string, origin: string): ShellLink | null {
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || url.pathname !== "/") return null;
    const link = parseLink(url.search);
    return link.room !== null || link.thread !== null ? link : null;
  } catch {
    return null;
  }
}
