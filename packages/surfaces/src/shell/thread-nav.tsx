import { useLiberty, useThreads } from "@liberty/client";
import { ArchiveIcon, Button, ChipButton, Field, IconButton, NavItem, PinIcon, PlusIcon, Tooltip, TrashIcon, toast } from "@liberty/ds";
import type { RecallHit, ThreadSummary } from "@liberty/domain";
import { useEffect, useState } from "react";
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
    <div role="group" aria-label="Found in your conversations" className="flex flex-col gap-0.5 pb-2">
      <p className="px-2.5 pb-1 text-caption text-ink-3">Found</p>
      {hits.map((hit, index) => {
        const where = hit.kind === "decision" ? hit.decision.streamKey : hit.streamKey;
        const thread = store.thread(where);
        const label = hit.kind === "decision" ? hit.decision.title : hit.kind === "message" ? hit.excerpt : thread ? threadName(thread) : "Conversation";
        const kind = hit.kind === "decision" ? "Decision" : hit.kind === "message" ? "Message" : "Thread";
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
      {...(thread.pinned ? { icon: <PinIcon size={14} /> } : {})}
    />
  );
}

/**
 * Every conversation Liber keeps, newest and pinned first, with the Main chat at the top. Search finds them by name
 * and Liber's decisions and messages by topic. Used in the Liber room and, in a phone's menu, over the whole screen.
 */
export function ThreadNav({ onPick = () => undefined, hideMain = false, hideCreate = false }: { onPick?: () => void; hideMain?: boolean; hideCreate?: boolean }) {
  const store = useLiberty();
  const { stream, focus, openThread } = useShell();
  const threads = useThreads();
  const [filter, setFilter] = useState("");
  const [archived, setArchived] = useState(false);
  const hits = useRecall(filter);
  const shown = visibleThreads(threads, { archived, filter }).filter((t) => !(hideMain && t.kind === "main"));
  const current = focus.panel === null ? streamKey(stream) : null;
  const hasArchived = threads.some((t) => t.archived);

  const create = () => {
    store.createThread("").then(
      (thread) => {
        openThread(thread.key);
        onPick();
      },
      () => {
        toast("Couldn’t start a thread. Try again.");
      },
    );
  };

  return (
    <nav aria-label="Conversations" className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1.5 px-0.5">
        <Field
          label="Search conversations"
          placeholder="Search threads"
          value={filter}
          className="h-8 min-w-0 flex-1"
          onChange={(event) => {
            setFilter(event.target.value);
          }}
        />
        {hideCreate ? null : (
          <Tooltip label="New thread">
            <IconButton label="New thread" icon={<PlusIcon />} shape="square" onClick={create} />
          </Tooltip>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-0.5 scrollbar-quiet">
        <RecallRows hits={hits} />
        {shown.map((thread) => (
          <ThreadRow key={thread.key} thread={thread} current={thread.key === current} onPick={onPick} />
        ))}
        {shown.length === 0 ? <p className="px-2 py-1.5 text-caption text-ink-3">{archived ? "Nothing archived." : "No threads yet."}</p> : null}
      </div>
      {hasArchived || archived ? (
        <div className="px-2">
          <ChipButton
            variant="line"
            onClick={() => {
              setArchived((now) => !now);
            }}
          >
            {archived ? "Back to threads" : "Archived"}
          </ChipButton>
        </div>
      ) : null}
    </nav>
  );
}

/** Rename, pin, archive or delete the open conversation. The Main chat is the one that cannot be changed. */
export function ThreadActions({ thread }: { thread: ThreadSummary }) {
  const store = useLiberty();
  const { openThread } = useShell();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(thread.title ?? "");
  const [confirming, setConfirming] = useState(false);
  if (thread.kind === "main") return null;
  const failed = () => {
    toast("Couldn’t change the thread. Try again.");
  };
  const patch = (change: { title?: string | null; pinned?: boolean; archived?: boolean }) => {
    store.patchThread(thread.key, change).catch(failed);
  };
  const remove = () => {
    store.deleteThread(thread.key).then(() => {
      openThread("companion");
    }, failed);
  };

  if (renaming) {
    return (
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          patch({ title: name.trim() === "" ? null : name });
          setRenaming(false);
        }}
      >
        <Field
          label="Thread name"
          value={name}
          maxLength={80}
          autoFocus
          className="h-8.5 w-48"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <Button variant="primary" size="xs" type="submit">
          Save
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setRenaming(false);
          }}
        >
          Cancel
        </Button>
      </form>
    );
  }
  if (confirming) {
    return (
      <div role="alert" className="flex items-center gap-1.5">
        <span className="text-caption text-ink-2">Delete this thread and its messages?</span>
        <Button variant="danger" size="xs" onClick={remove}>
          Delete
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setConfirming(false);
          }}
        >
          Keep
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          setName(thread.title ?? "");
          setRenaming(true);
        }}
      >
        Rename
      </Button>
      <Tooltip label={thread.pinned ? "Unpin" : "Pin"}>
        <IconButton
          label={thread.pinned ? "Unpin thread" : "Pin thread"}
          icon={<PinIcon />}
          pressed={thread.pinned}
          onClick={() => {
            patch({ pinned: !thread.pinned });
          }}
        />
      </Tooltip>
      <Tooltip label={thread.archived ? "Restore" : "Archive"}>
        <IconButton
          label={thread.archived ? "Restore thread" : "Archive thread"}
          icon={<ArchiveIcon />}
          onClick={() => {
            patch({ archived: !thread.archived });
          }}
        />
      </Tooltip>
      <Tooltip label="Delete">
        <IconButton
          label="Delete thread"
          icon={<TrashIcon />}
          onClick={() => {
            setConfirming(true);
          }}
        />
      </Tooltip>
    </div>
  );
}
