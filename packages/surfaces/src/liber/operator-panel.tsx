import type { StreamRef } from "@liberty/domain";
import { Empty, RoomBody } from "../shell/parts";

/**
 * Integration seam. The shell owns navigation, the Liber room, the mobile drawer and deep links, and mounts these three
 * exports. The operator work replaces this file and keeps the signatures.
 *
 * Where to read the link: `useShell().focus` is `{ panel, job }`, set from `?room=liber&panel=activity&job=<uuid>`,
 * and `useShell().stream` is the conversation the panel sits beside. Page names live in `shell/operator-pages.ts`.
 */

const NAMES = { activity: "Activity", responsibilities: "Responsibilities", automations: "Automations", library: "Library", skills: "Skills" } as const;

/** One page of the operator surface, beside the conversation on a desktop and filling the screen on a phone. */
export function OperatorPanel({ page }: { page: "activity" | "responsibilities" | "automations" | "library" | "skills"; stream: StreamRef }) {
  return (
    <RoomBody>
      <Empty title={NAMES[page]} line="Nothing here yet." />
    </RoomBody>
  );
}

/** Mounted in the conversation after the messages: progress cards and decisions for work that is running. Draws nothing until the operator fills it in. */
export function OperatorFeed(_props: { stream: StreamRef }): null {
  return null;
}

/**
 * Called with every ordinary owner message before it is sent as chat. Resolves true when the operator took the message
 * (for example it became a background assignment), and the shell then sends nothing. A retry passes the same
 * `clientMessageId`, so the same request is never made twice. Never called in Plan mode or a temporary chat. A rejection
 * is shown as a delivery failure with a Retry that calls this again with the same id.
 */
export async function submitDelegation(_request: { text: string; stream: StreamRef; clientMessageId: string }): Promise<boolean> {
  return false;
}
