import { useLiberty, useLockdownStatus, useThreads } from "@liberty/client";
import {
  ChatIcon,
  ClockIcon,
  FolderIcon,
  IconButton,
  JewelTile,
  ListIcon,
  NavItem,
  PlusIcon,
  PulseIcon,
  ShieldIcon,
  SidebarIcon,
  Tooltip,
  WandIcon,
  XIcon,
  cn,
  toast,
  useSheet,
} from "@liberty/ds";
import type { JewelTone } from "@liberty/ds";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import { ConversationBody, ConversationFooter, ConversationTools, streamKey, useConversation, useConversationName } from "./conversation";
import { RoomIcon } from "./icons";
import { OPERATOR_PAGES, OPERATOR_PAGE_NAME } from "./operator-pages";
import type { OperatorPage } from "./operator-pages";
import { useOperatorSlots } from "./operator-slots";
import { ThreadActions, ThreadNav } from "./thread-nav";

const PAGE_JEWEL: Readonly<Record<OperatorPage, { readonly tone: JewelTone; readonly icon: ReactNode }>> = {
  activity: { tone: "teal", icon: <PulseIcon filled /> },
  library: { tone: "blue", icon: <FolderIcon filled /> },
  responsibilities: { tone: "terra", icon: <ShieldIcon filled /> },
  automations: { tone: "amber", icon: <ClockIcon filled /> },
  skills: { tone: "pink", icon: <WandIcon filled /> },
};

const DISPLAY_ORDER: readonly OperatorPage[] = ["activity", "library", "responsibilities", "automations", "skills"];

/** Operator page rows with colorful 20px jewel identity tiles. */
function PageLinks({ onPick = () => undefined }: { onPick?: () => void }) {
  const { focus, openPanel } = useShell();
  return (
    <nav aria-label="Liber pages" className="flex flex-col gap-0.5">
      {DISPLAY_ORDER.map((page) => {
        const jewel = PAGE_JEWEL[page];
        return (
          <NavItem
            key={page}
            label={OPERATOR_PAGE_NAME[page]}
            current={focus.panel === page}
            surface="canvas"
            icon={
              <JewelTile tone={jewel.tone} size="xs">
                {jewel.icon}
              </JewelTile>
            }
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
    <nav aria-label="Rooms" className="flex flex-col gap-0.5">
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="px-2.5 text-caption text-ink-3">{title}</h2>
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
      icon={<ChatIcon size={18} />}
      activeIcon={<ChatIcon size={18} filled />}
      {...(mainThread && mainThread.unread > 0 ? { badge: mainThread.unread, badgeLabel: `${String(mainThread.unread)} unread` } : {})}
      onClick={() => {
        openThread("companion");
        onPick();
      }}
    />
  );
}

/**
 * Desktop contextual sidebar (264px inside the white inset pane):
 * Main chat + New chat button, 5 JewelTile Operator pages, and searchable Threads.
 * No duplicate Settings link (Settings lives directly on the 56px outer rail). Toggled by Ctrl+\.
 */
function NavColumn() {
  const store = useLiberty();
  const { innerSidebarOpen, openThread } = useShell();
  if (!innerSidebarOpen) return null;

  const newChat = () => {
    store.createThread("").then(
      (thread) => {
        openThread(thread.key);
      },
      () => {
        toast("Couldn’t start a thread. Try again.");
      },
    );
  };

  return (
    <aside
      aria-label="Liber navigation"
      className="flex w-(--container-subsidebar) shrink-0 flex-col overflow-hidden border-e border-line max-sheet:hidden"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line ps-3.5 pe-2">
        <span className="text-section text-ink">Liber</span>
        <Tooltip label="New thread">
          <IconButton label="New thread" icon={<PlusIcon size={16} />} shape="square" onClick={newChat} />
        </Tooltip>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-2 pt-2.5 pb-3">
        <div className="flex flex-col gap-0.5">
          <MainChatLink />
        </div>
        <Section title="Workspace">
          <PageLinks />
        </Section>
        <div className="flex min-h-0 flex-1 flex-col gap-1 border-t border-line pt-3">
          <h2 className="px-2.5 text-caption text-ink-3">Threads</h2>
          <ThreadNav hideMain hideCreate />
        </div>
      </div>
    </aside>
  );
}

/** A phone's menu: Main chat, Operator pages, Threads, and other Rooms over the full screen. */
function PhoneMenu({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Conversations and pages" className="absolute inset-0 z-20 flex flex-col gap-4 overflow-y-auto bg-canvas px-3 pt-2.5 pb-6">
      <div className="flex h-10 items-center justify-between ps-2">
        <h1 className="text-section text-ink">Liber</h1>
        <IconButton label="Close menu" icon={<XIcon />} shape="square" onClick={onClose} />
      </div>
      <MainChatLink onPick={onClose} />
      <Section title="Workspace">
        <PageLinks onPick={onClose} />
      </Section>
      <Section title="Threads">
        <ThreadNav hideMain onPick={onClose} />
      </Section>
      <Section title="Rooms">
        <PhoneRoomLinks onPick={onClose} />
      </Section>
    </div>
  );
}

/** Full-pane Operator page inside the Liber inset sheet with unified 48px header and one clean title. */
function OperatorFullPane({ onOpenPhoneMenu }: { onOpenPhoneMenu: () => void }) {
  const { focus, closePanel, stream } = useShell();
  const phone = useSheet();
  const { Panel } = useOperatorSlots();
  if (focus.panel === null) return null;
  const jewel = PAGE_JEWEL[focus.panel];
  const title = OPERATOR_PAGE_NAME[focus.panel];
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line ps-4 pe-2.5">
        {phone ? <IconButton label="Conversations and pages" icon={<ListIcon />} shape="square" onClick={onOpenPhoneMenu} /> : null}
        <JewelTile tone={jewel.tone} size="xs">
          {jewel.icon}
        </JewelTile>
        <h1 className="min-w-0 flex-1 truncate text-section text-ink">{title}</h1>
        <Tooltip label={`Back to chat`}>
          <IconButton label={`Close ${title}`} icon={<XIcon />} shape="square" onClick={closePanel} />
        </Tooltip>
      </header>
      <div className={cn("min-h-0 flex-1 overflow-y-auto scrollbar-quiet", focus.panel === "library" && "flex flex-col")}>
        <Panel page={focus.panel} stream={stream} />
      </div>
    </section>
  );
}

/**
 * The Liber room: 264px contextual sidebar (Main chat, 5 JewelTile Operator pages, searchable Threads)
 * beside either a centered max-w-3xl conversation OR a full-pane Operator page inside the white inset sheet.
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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (menu) setMenu(false);
      else if (focus.panel !== null) closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, focus.panel, closePanel]);

  // Keep OPERATOR_PAGES imported so type coverage of all 5 pages stays verified.
  void OPERATOR_PAGES;

  return (
    <div className="relative flex min-h-0 flex-1">
      <NavColumn />
      {focus.panel !== null ? (
        <OperatorFullPane
          onOpenPhoneMenu={() => {
            setMenu(true);
          }}
        />
      ) : (
        <section aria-label={name} className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line ps-4 pe-2.5">
            {phone ? (
              <IconButton
                label="Conversations and pages"
                icon={<ListIcon />}
                shape="square"
                onClick={() => {
                  setMenu(true);
                }}
              />
            ) : null}
            <h1 className="min-w-0 flex-1 truncate text-section text-ink">{shell.temporary ? "Temporary chat" : name}</h1>
            {convo.thread ? <ThreadActions thread={convo.thread} /> : null}
            <ConversationTools convo={convo} />
            <Tooltip label="Back to quick drawer" shortcut="Ctrl L">
              <IconButton
                label="Back to the room you were in"
                icon={<SidebarIcon />}
                shape="square"
                aria-keyshortcuts="Control+L"
                onClick={collapseLiber}
                className="max-sheet:hidden"
              />
            </Tooltip>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-quiet">
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col">
              <ConversationBody convo={convo} openSettings={openSettings} />
            </div>
          </div>
          <div className="mx-auto w-full max-w-3xl shrink-0">
            <ConversationFooter convo={convo} locked={locked} />
          </div>
        </section>
      )}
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
