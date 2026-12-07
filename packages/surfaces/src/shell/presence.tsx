import { useChat, useLockdownStatus, useSyncStatus } from "@liberty/client";
import { Presence as Avatar } from "@liberty/ds";
import type { PresenceSize, PresenceState } from "@liberty/ds";
import type { Presence, StreamRef } from "@liberty/domain";
import { derivePresence } from "@liberty/domain";
import type { PresenceViews } from "./views";

interface Look {
  /** The avatar's own motion. Liber never wears a red dot: what it needs is said in words beside it. */
  readonly avatar: PresenceState;
  readonly line: string;
}

export const PRESENCE_LOOK: Readonly<Record<Presence, Look>> = {
  resting: { avatar: "idle", line: "Here when you need me" },
  listening: { avatar: "listening", line: "Listening" },
  thinking: { avatar: "thinking", line: "Thinking it through" },
  watching: { avatar: "watching", line: "Watching your agents with you" },
  needs_you: { avatar: "watching", line: "An agent is waiting on your answer" },
  careful: { avatar: "idle", line: "Outside words are in this chat, so I ask first" },
  locked: { avatar: "idle", line: "Holding the line with you" },
  offline: { avatar: "idle", line: "Offline. Changes wait on this device" },
};

export function LiberAvatar({ presence, size = "md" }: { presence: Presence; size?: PresenceSize }) {
  return <Avatar state={PRESENCE_LOOK[presence].avatar} size={size} />;
}

/** The avatar and what Liber is doing, in words. */
export function PresenceLine({ presence }: { presence: Presence }) {
  return (
    <span className="inline-flex items-center gap-2 text-caption text-ink-2">
      <LiberAvatar presence={presence} size="sm" />
      {PRESENCE_LOOK[presence].line}
    </span>
  );
}

export const PRESENCE_VIEWS: PresenceViews = {
  resting: () => <PresenceLine presence="resting" />,
  listening: () => <PresenceLine presence="listening" />,
  thinking: () => <PresenceLine presence="thinking" />,
  watching: () => <PresenceLine presence="watching" />,
  needs_you: () => <PresenceLine presence="needs_you" />,
  careful: () => <PresenceLine presence="careful" />,
  locked: () => <PresenceLine presence="locked" />,
  offline: () => <PresenceLine presence="offline" />,
};

/** Liber's presence, derived the one way the domain allows: connectivity, then lock, then its turn, then taint. */
export function useLiberPresence(stream: StreamRef, listening: boolean): Presence {
  const sync = useSyncStatus();
  const lockdown = useLockdownStatus();
  const { activeTurn, taint } = useChat(stream);
  return derivePresence({
    link: sync.link,
    turn: activeTurn.running ? "running" : listening ? "listening" : "idle",
    agent: null,
    taint,
    lock: lockdown === "pc_offline" ? "open" : lockdown.lock.state,
  });
}
