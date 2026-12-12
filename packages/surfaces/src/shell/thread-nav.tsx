import { useLiberty, useThreads } from "@liberty/client";
import { Field, IconButton, NavItem, PinIcon, SearchIcon, XIcon } from "@liberty/ds";
import type { RecallHit, ThreadSummary } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import { useShell } from "./context";
import { threadName, visibleThreads } from "./conversation-model";
import { streamKey } from "./conversation";

/** What a search finds, as one line each: a decision, a message from a conversation, or a conversation by name. */
function useRecall(query: string): readonly RecallHit[] {
  const store = useLiberty();
  const [hits, setHits] = useState<readonly RecallHit[]>([]);
  useEffect(() => {
    const words = query.trim();
    if (words.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      store.recall(words).then(
        (found) => {
          if (live) setHits(found.slice(0, 8));
        },
        () => {
          if (live) setHits([]);
        },
      );
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query, store]);
  return hits;
}

function RecallRows({ hits }: { hits: readonly RecallHit[] }) {
  const { openThread } = useShell();
  const store = useLiberty();
  if (hits.length === 0) return null;
  return (
    <div role="group" aria-label="Found in your conversations" className="flex flex-col pb-2">
      <p className="px-2.25 pb-1 text-group text-ink-3">Found</p>
      {hits.map((hit, index) => {
        const where = hit.kind === "decision" ? hit.decision.streamKey : hit.streamKey;
        const thread = store.thread(where);
        const label = hit.kind === "decision" ? hit.decision.title : hit.kind === "message" ? hit.excerpt : thread ? threadName(thread) : "Conversation";
        const kind = hit.kind === "decision" ? "Decision" : hit.kind === "message" ? "Message" : "Chat";
        return (
          <NavItem
            key={`${hit.kind}-${String(index)}`}
            label={label.length > 90 ? `${label.slice(0, 89)}…` : label}
            trailing={kind}
            onClick={() => {
              openThread(where, hit.kind === "message" ? hit.ledgerId : null);
            }}
          />
        );
      })}
    </div>
  );
}

function ThreadRow({ thread, current, onPick }: { thread: ThreadSummary; current: boolean; onPick: () => void }) {
  const { openThread } = useShell();
  return (
    <NavItem
      label={threadName(thread)}
      current={current}
      onClick={() => {
        openThread(thread.key);
        onPick();
      }}
      {...(thread.unread > 0 ? { badge: thread.unread, badgeLabel: `${String(thread.unread)} unread` } : {})}
      {...(thread.pinned && thread.unread === 0 ? { trailing: <PinIcon size={13} /> } : {})}
    />
  );
}

/**
 * The "Chats" group of the Liber sidebar: every conversation Liber keeps besides the Main chat, newest and pinned first,
 * as plain text rows. A small search icon beside the heading shows on hover or focus (always on touch) and opens the
 * field; it finds chats by name and Liber's decisions and messages by topic. With no chats, there is no group at all.
 * Used in the Liber room and, in a phone's menu, over the whole screen.
 */
export function ChatsGroup({ onPick = () => undefined }: { onPick?: () => void }) {
  const { stream, focus } = useShell();
  const threads = useThreads();
  const [filter, setFilter] = useState("");
  const [searching, setSearching] = useState(false);
  const [archived, setArchived] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const hits = useRecall(filter);
  const shown = visibleThreads(threads, { archived, filter }).filter((t) => t.kind !== "main");
  const current = focus.panel === null ? streamKey(stream) : null;
  const hasChats = threads.some((t) => t.kind !== "main");
  const hasArchived = threads.some((t) => t.archived);
  if (!hasChats) return null;

  const stopSearching = () => {
    setSearching(false);
    setFilter("");
  };

  return (
    <nav aria-label="Chats" className="group/chats flex min-h-0 flex-col">
      <div className="flex items-center justify-between h-12 ps-2.25 pt-5">
        <h2 className="text-group text-ink-3">Chats</h2>
        <span
          className={
            searching
              ? undefined
              : "opacity-0 transition-opacity duration-hover ease-out group-hover/chats:opacity-100 group-focus-within/chats:opacity-100 pointer-coarse:opacity-100"
          }
        >
          <IconButton
            ref={toggle}
            label={searching ? "Close search" : "Search chats"}
            icon={searching ? <XIcon /> : <SearchIcon />}
            size="xs"
            shape="square"
            aria-expanded={searching}
            onClick={() => {
              if (searching) stopSearching();
              else setSearching(true);
            }}
          />
        </span>
      </div>
      {searching ? (
        <div className="pb-2">
          <Field
            label="Search chats"
            placeholder="Search chats"
            value={filter}
            autoFocus
            className="h-8 w-full"
            onChange={(event) => {
              setFilter(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              stopSearching();
              toggle.current?.focus();
            }}
          />
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-quiet">
        <RecallRows hits={hits} />
        {shown.map((thread) => (
          <ThreadRow key={thread.key} thread={thread} current={thread.key === current} onPick={onPick} />
        ))}
        {shown.length === 0 ? <p className="px-2.25 py-1.5 text-label text-ink-3">{archived ? "Nothing archived." : "No chats match."}</p> : null}
        {hasArchived || archived ? (
          <NavItem
            label={archived ? "Back to chats" : "Archived"}
            held
            onClick={() => {
              setArchived((now) => !now);
            }}
          />
        ) : null}
      </div>
    </nav>
  );
}
