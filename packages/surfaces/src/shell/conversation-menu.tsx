import { useLiberty } from "@liberty/client";
import type { ThreadSummary } from "@liberty/domain";
import {
  ArchiveIcon,
  Button,
  CheckCircleIcon,
  EyeIcon,
  EyeOffIcon,
  Field,
  IconButton,
  MoreIcon,
  NavItem,
  NotePencilIcon,
  PinIcon,
  Popover,
  ResetIcon,
  SidebarIcon,
  TemporaryChatIcon,
  Tooltip,
  TrashIcon,
  toast,
} from "@liberty/ds";
import { useState } from "react";
import { useShell } from "./context";
import { cleanReset } from "./conversation";
import type { Conversation } from "./conversation";

type View = "menu" | "rename" | "delete";

const failed = () => {
  toast("Couldn’t change the chat. Try again.");
};

/** The open chat's own thread, as the menu changes it. The Main chat is the one that cannot be renamed, archived or deleted. */
function ThreadRows({ thread, close, go }: { thread: ThreadSummary; close: () => void; go: (view: View) => void }) {
  const store = useLiberty();
  const patch = (change: { pinned?: boolean; archived?: boolean }) => {
    close();
    store.patchThread(thread.key, change).catch(failed);
  };
  return (
    <>
      <NavItem
        label="Rename"
        surface="raised"
        icon={<NotePencilIcon />}
        onClick={() => {
          go("rename");
        }}
      />
      <NavItem
        label={thread.pinned ? "Unpin chat" : "Pin chat"}
        surface="raised"
        icon={<PinIcon />}
        onClick={() => {
          patch({ pinned: !thread.pinned });
        }}
      />
      <NavItem
        label={thread.archived ? "Restore chat" : "Archive chat"}
        surface="raised"
        icon={<ArchiveIcon />}
        onClick={() => {
          patch({ archived: !thread.archived });
        }}
      />
      <NavItem
        label="Delete chat"
        surface="raised"
        icon={<TrashIcon />}
        onClick={() => {
          go("delete");
        }}
      />
    </>
  );
}

function RenameView({ thread, close, back }: { thread: ThreadSummary; close: () => void; back: () => void }) {
  const store = useLiberty();
  const [name, setName] = useState(thread.title ?? "");
  return (
    <form
      className="flex flex-col gap-2.5 p-1"
      onSubmit={(event) => {
        event.preventDefault();
        close();
        store.patchThread(thread.key, { title: name.trim() === "" ? null : name }).catch(failed);
      }}
    >
      <Field
        label="Chat name"
        value={name}
        maxLength={80}
        autoFocus
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" size="xs" onClick={back}>
          Cancel
        </Button>
        <Button variant="primary" size="xs" type="submit">
          Save
        </Button>
      </div>
    </form>
  );
}

function DeleteView({ thread, back }: { thread: ThreadSummary; back: () => void }) {
  const store = useLiberty();
  const { openThread } = useShell();
  const remove = () => {
    store.deleteThread(thread.key).then(() => {
      openThread("companion");
    }, failed);
  };
  return (
    <div role="alert" className="flex flex-col gap-2.5 p-1">
      <p className="px-1 text-label text-ink-2">Delete this chat and its messages?</p>
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" size="xs" autoFocus onClick={back}>
          Keep
        </Button>
        <Button variant="danger" size="xs" onClick={remove}>
          Delete
        </Button>
      </div>
    </div>
  );
}

/**
 * What a conversation's header offers, quietly: the Temporary chat toggle, and a ··· menu that holds everything else, as
 * labelled rows. Rename, pin, archive and delete are the open thread's. Choose messages (to split them into a thread,
 * branch from the last or save them as a decision), hide or show the history and Clean reset are the conversation's.
 * Where there is a quick drawer to go back to, its row is here too.
 */
export function ConversationActions({ convo, onQuickDrawer }: { convo: Conversation; onQuickDrawer?: () => void }) {
  const { temporary, setTemporary } = useShell();
  const { messages, hiddenCount, taint, picking, thread } = convo;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const close = () => {
    setOpen(false);
  };
  const owned = thread && thread.kind !== "main" ? thread : null;
  const withMessages = !temporary && messages.length > 0;
  const hasConversationRows = withMessages || (!temporary && taint === "tainted");

  return (
    <div className="flex items-center gap-0.5">
      <Tooltip label={temporary ? "Leave temporary chat" : "Start a temporary chat"}>
        <IconButton
          label="Temporary chat"
          icon={<TemporaryChatIcon />}
          shape="square"
          pressed={temporary}
          onClick={() => {
            setTemporary(!temporary);
          }}
        />
      </Tooltip>
      <Popover
        label="Conversation options"
        side="bottom"
        align="end"
        size="sm"
        open={open}
        onOpenChange={(next) => {
          if (next) setView("menu");
          setOpen(next);
        }}
        trigger={<IconButton label="Conversation options" icon={<MoreIcon />} shape="square" />}
      >
        {view === "rename" && owned ? (
          <RenameView
            thread={owned}
            close={close}
            back={() => {
              setView("menu");
            }}
          />
        ) : view === "delete" && owned ? (
          <DeleteView
            thread={owned}
            back={() => {
              setView("menu");
            }}
          />
        ) : (
          <div className="flex flex-col">
            {owned ? <ThreadRows thread={owned} close={close} go={setView} /> : null}
            {owned && (hasConversationRows || onQuickDrawer) ? <div aria-hidden="true" className="mx-2.5 my-1.5 h-px bg-line" /> : null}
            {withMessages ? (
              <>
                <NavItem
                  label={picking ? "Stop choosing messages" : "Choose messages"}
                  surface="raised"
                  icon={<CheckCircleIcon />}
                  pressed={picking !== null}
                  onClick={() => {
                    close();
                    convo.setPicking(picking ? null : new Set());
                  }}
                />
                <NavItem
                  label={hiddenCount > 0 ? "Show chat history" : "Hide chat history"}
                  surface="raised"
                  icon={hiddenCount > 0 ? <EyeIcon /> : <EyeOffIcon />}
                  onClick={() => {
                    close();
                    if (hiddenCount > 0) {
                      convo.setHiddenBefore(null);
                      return;
                    }
                    const latest = messages.at(-1);
                    if (!latest) return;
                    convo.setHiddenBefore(latest.at);
                    toast("Chat history hidden. Liber still remembers it.");
                  }}
                />
              </>
            ) : null}
            {!temporary && taint === "tainted" ? (
              <NavItem
                label="Clean reset"
                surface="raised"
                icon={<ResetIcon />}
                onClick={() => {
                  close();
                  cleanReset(convo);
                }}
              />
            ) : null}
            {hasConversationRows && onQuickDrawer ? <div aria-hidden="true" className="mx-2.5 my-1.5 h-px bg-line" /> : null}
            {onQuickDrawer ? (
              <NavItem
                label="Back to quick drawer"
                surface="raised"
                icon={<SidebarIcon />}
                trailing="Ctrl L"
                aria-keyshortcuts="Control+L"
                className="max-sheet:hidden"
                onClick={() => {
                  close();
                  onQuickDrawer();
                }}
              />
            ) : null}
            {!owned && !hasConversationRows && !onQuickDrawer ? <p className="px-2.5 py-2 text-label text-ink-3">Nothing to change in this chat yet.</p> : null}
          </div>
        )}
      </Popover>
    </div>
  );
}
