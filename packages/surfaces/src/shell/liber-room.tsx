import { useLiberty, useLockdownStatus, useThreads } from "@liberty/client";
import { ChatIcon, IconButton, JewelTile, ListIcon, NavItem, NotePencilIcon, Tooltip, XIcon, cn, toast, useSheet } from "@liberty/ds";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import { ConversationActions } from "./conversation-menu";
import { ConversationBody, ConversationFooter, streamKey, useConversation, useConversationName } from "./conversation";
import { RoomIcon } from "./icons";
import { OPERATOR_PAGE_NAME } from "./operator-pages";
import type { OperatorPage } from "./operator-pages";
import { useOperatorSlots } from "./operator-slots";
import { useOptionalSplit } from "./split-context";
import { SplitPane } from "./split-pane";
import { ChatsGroup } from "./thread-nav";

/** Liber's tools, in the order they are listed. Each wears its glass pictograph on a mesh tile: the one list in this room that does. */
const TOOLS: readonly OperatorPage[] = ["activity", "library", "responsibilities", "automations", "skills"];

/** The tools as sidebar rows, with the count of what is waiting where there is one. */
function ToolLinks({ onPick = () => undefined }: { onPick?: () => void }) {
  const { focus, openPanel } = useShell();
  const { useCounts } = useOperatorSlots();
  const counts = useCounts();
  return (
    <nav aria-label="Tools" className="flex flex-col">
      {TOOLS.map((page) => {
        const count = counts[page];
        return (
          <NavItem
            key={page}
            label={OPERATOR_PAGE_NAME[page]}
            current={focus.panel === page}
            surface="canvas"
            icon={<JewelTile glyph={page} size="xs" />}
            {...(count
              ? {
                  trailing: (
                    <>
                      <span aria-hidden="true">{count}</span>
                      <span className="sr-only">{`${String(count)} running`}</span>
                    </>
                  ),
                }
              : {})}
            onClick={() => {
              openPanel(page);
              onPick();
            }}
          />
        );
      })}
    </nav>
  );
}

/** What a phone's menu adds: the other rooms and Settings so leaving Liber is always one tap. */
function PhoneRoomLinks({ onPick }: { onPick: () => void }) {
  const { go, openSettings } = useShell();
  return (
    <nav aria-label="Rooms" className="flex flex-col">
      {RAIL_ROOMS.map((id) => (
        <NavItem
          key={id}
          label={ROOM_NAME[id]}
          surface="canvas"
          icon={<RoomIcon room={id} size={18} />}
          onClick={() => {
            go(id);
            onPick();
          }}
        />
      ))}
      <NavItem
        label="Settings"
        surface="canvas"
        icon={<RoomIcon room="settings" size={18} />}
        onClick={() => {
          openSettings();
          go("settings");
          onPick();
        }}
      />
    </nav>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col">
      <h2 className="px-2.25 pt-5.5 pb-1.5 text-group text-ink-3">{title}</h2>
      {children}
    </section>
  );
}

/** Main chat anchor row at the top of the Liber sidebar. */
function MainChatLink({ onPick = () => undefined }: { onPick?: () => void }) {
  const { stream, focus, openThread } = useShell();
  const mainThread = useThreads().find((t) => t.kind === "main");
  const isMain = focus.panel === null && streamKey(stream) === "companion";
  return (
    <NavItem
      label="Main chat"
      current={isMain}
      surface="canvas"
      icon={<ChatIcon />}
      {...(mainThread && mainThread.unread > 0 ? { badge: mainThread.unread, badgeLabel: `${String(mainThread.unread)} unread` } : {})}
      onClick={() => {
        openThread("companion");
        onPick();
      }}
    />
  );
}

/** Starts a chat of its own and opens it. */
function useNewChat(onDone: () => void = () => undefined): () => void {
  const store = useLiberty();
  const { openThread } = useShell();
  return () => {
    store.createThread("").then(
      (thread) => {
        openThread(thread.key);
        onDone();
      },
      () => {
        toast("Couldn’t start a chat. Try again.");
      },
    );
  };
}

/**
 * The room's own sidebar (236px, white, a hairline on its end edge): the Liber heading with its new chat key, the Main
 * chat, the tools as mesh tiles with their glass pictographs, and the chats as plain text. Toggled by Ctrl+\.
 */
function NavColumn() {
  const { innerSidebarOpen } = useShell();
  const newChat = useNewChat();
  if (!innerSidebarOpen) return null;
  return (
    <aside aria-label="Liber navigation" className="flex w-(--container-subsidebar) shrink-0 flex-col overflow-hidden border-e border-line max-sheet:hidden">
      <div className="flex h-13 shrink-0 items-center justify-between ps-5 pe-2.5">
        <span className="text-subhead text-ink">Liber</span>
        <Tooltip label="New chat">
          <IconButton label="New chat" icon={<NotePencilIcon />} size="sm" shape="square" onClick={newChat} />
        </Tooltip>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3 scrollbar-quiet">
        <MainChatLink />
        <Group title="Tools">
          <ToolLinks />
        </Group>
        <ChatsGroup />
      </div>
    </aside>
  );
}

/** A phone's menu: Main chat, the tools, chats and the other rooms over the full screen. */
function PhoneMenu({ onClose }: { onClose: () => void }) {
  const newChat = useNewChat(onClose);
  return (
    <div role="dialog" aria-label="Chats and tools" className="absolute inset-0 z-20 flex flex-col overflow-y-auto bg-canvas px-2.5 pb-6">
      <div className="flex h-13 shrink-0 items-center justify-between ps-2.25">
        <h1 className="text-subhead text-ink">Liber</h1>
        <div className="flex items-center gap-0.5">
          <IconButton label="New chat" icon={<NotePencilIcon />} shape="square" onClick={newChat} />
          <IconButton label="Close menu" icon={<XIcon />} shape="square" onClick={onClose} />
        </div>
      </div>
      <MainChatLink onPick={onClose} />
      <Group title="Tools">
        <ToolLinks onPick={onClose} />
      </Group>
      <ChatsGroup onPick={onClose} />
      <Group title="Rooms">
        <PhoneRoomLinks onPick={onClose} />
      </Group>
    </div>
  );
}

/** The 52px bar over a conversation or a tool: the same height in both, the title in plain words. */
function RoomBar({ children }: { children: ReactNode }) {
  return <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line ps-5.5 pe-3.5 max-sheet:ps-2 max-sheet:pe-2">{children}</header>;
}

/** How the main column sits beside the side panel: a narrow share of a wide room, out of sight in a narrow one. */
const BESIDE_PANEL = "min-liber-split:liber-split-chat max-liber-split:hidden";

/** Full-pane tool page inside the Liber sheet: the same bar as a chat, the page's name in plain text, and a way back. */
function OperatorFullPane({ onOpenPhoneMenu, beside }: { onOpenPhoneMenu: () => void; beside: boolean }) {
  const { focus, closePanel, stream } = useShell();
  const phone = useSheet();
  const { Panel } = useOperatorSlots();
  if (focus.panel === null) return null;
  const title = OPERATOR_PAGE_NAME[focus.panel];
  return (
    <section aria-label={title} className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-canvas", beside && BESIDE_PANEL)}>
      <RoomBar>
        {phone ? <IconButton label="Chats and tools" icon={<ListIcon />} shape="square" onClick={onOpenPhoneMenu} /> : null}
        <h1 className="min-w-0 flex-1 truncate text-subhead text-ink">{title}</h1>
        <Tooltip label="Back to chat">
          <IconButton label={`Close ${title}`} icon={<XIcon />} shape="square" onClick={closePanel} />
        </Tooltip>
      </RoomBar>
      <div className={cn("min-h-0 flex-1 overflow-y-auto scrollbar-quiet", focus.panel === "library" && "flex flex-col")}>
        <Panel page={focus.panel} stream={stream} />
      </div>
    </section>
  );
}

/**
 * The Liber room: its own sidebar beside either a centred 720px conversation or a full-pane tool page, inside the white
 * inset sheet. A conversation's bar has the chat's name and two quiet keys: Temporary chat and the ··· menu.
 */
export function LiberRoom() {
  const shell = useShell();
  const { stream, collapseLiber, openSettings, closePanel, focus } = shell;
  const convo = useConversation(stream, true);
  const name = useConversationName(stream);
  const phone = useSheet();
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const [menu, setMenu] = useState(false);
  const { tabs, activeKey, closeAllSplitTabs } = useOptionalSplit();
  const split = tabs.length > 0;

  // Escape closes the top layer only: the phone menu, then the side panel, then the tool page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (menu) setMenu(false);
      else if (split) {
        // Words being typed in the panel are not thrown away by a stray Escape.
        const at = event.target instanceof Element ? event.target : null;
        if (!at?.closest('[aria-label="Side panel"] :is(input, textarea, select, [contenteditable="true"])')) closeAllSplitTabs();
      } else if (focus.panel !== null) closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, split, focus.panel, closeAllSplitTabs, closePanel]);

  // Choosing a tool while the panel is open shows the tool; a skill may stay open beside the Skills page.
  const lastPanel = useRef<typeof focus.panel>(null);
  const activeIsSkill = tabs.find((tab) => tab.key === activeKey)?.target.kind === "skill";
  useEffect(() => {
    const changed = lastPanel.current !== focus.panel;
    lastPanel.current = focus.panel;
    if (changed && focus.panel !== null && split && !(focus.panel === "skills" && activeIsSkill)) closeAllSplitTabs();
  }, [focus.panel, split, activeIsSkill, closeAllSplitTabs]);

  return (
    <div className="relative flex min-h-0 flex-1">
      {split ? null : <NavColumn />}
      {focus.panel !== null ? (
        <OperatorFullPane
          beside={split}
          onOpenPhoneMenu={() => {
            setMenu(true);
          }}
        />
      ) : (
        <section aria-label={name} className={cn("flex min-w-0 flex-1 flex-col", split && BESIDE_PANEL)}>
          <RoomBar>
            {phone ? (
              <IconButton
                label="Chats and tools"
                icon={<ListIcon />}
                shape="square"
                onClick={() => {
                  setMenu(true);
                }}
              />
            ) : null}
            <h1 className="min-w-0 flex-1 truncate text-subhead text-ink">{shell.temporary ? "Temporary chat" : name}</h1>
            <ConversationActions convo={convo} onQuickDrawer={collapseLiber} />
          </RoomBar>
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-quiet">
            <div className="mx-auto flex min-h-full w-full max-w-180 flex-col">
              <ConversationBody convo={convo} openSettings={openSettings} />
            </div>
          </div>
          <div className="mx-auto w-full max-w-184 shrink-0">
            <ConversationFooter convo={convo} locked={locked} />
          </div>
        </section>
      )}
      {split ? <SplitPane /> : null}
      {menu ? (
        <PhoneMenu
          onClose={() => {
            setMenu(false);
          }}
        />
      ) : null}
    </div>
  );
}
