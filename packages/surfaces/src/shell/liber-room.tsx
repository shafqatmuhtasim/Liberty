import { useLockdownStatus } from "@liberty/client";
import { IconButton, ListIcon, NavItem, SidebarIcon, SlidersIcon, Tooltip, XIcon, cn, useSheet } from "@liberty/ds";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import { ConversationBody, ConversationFooter, ConversationTools, useConversation, useConversationName } from "./conversation";
import { RoomIcon } from "./icons";
import { OPERATOR_PAGES, OPERATOR_PAGE_NAME } from "./operator-pages";
import type { OperatorPage } from "./operator-pages";
import { useOperatorSlots } from "./operator-slots";
import { ThreadActions, ThreadNav } from "./thread-nav";

/** The operator pages, as rows. Opening one puts it beside the conversation, or over it on a phone. */
function PageLinks({ onPick = () => undefined }: { onPick?: () => void }) {
  const { focus, openPanel } = useShell();
  return (
    <nav aria-label="Liber pages" className="flex flex-col gap-0.5 px-1">
      {OPERATOR_PAGES.map((page) => (
        <NavItem
          key={page}
          label={OPERATOR_PAGE_NAME[page]}
          current={focus.panel === page}
          onClick={() => {
            openPanel(page);
            onPick();
          }}
        />
      ))}
    </nav>
  );
}

function SettingsLink({ onPick = () => undefined }: { onPick?: () => void }) {
  const { go, openSettings } = useShell();
  return (
    <NavItem
      label="Settings"
      icon={<RoomIcon room="settings" size={16} />}
      onClick={() => {
        openSettings();
        go("settings");
        onPick();
      }}
    />
  );
}

/** What a phone's menu adds to the list of conversations: the other rooms, so leaving Liber is always one tap. */
function RoomLinks({ onPick }: { onPick: () => void }) {
  const { go } = useShell();
  return (
    <nav aria-label="Rooms" className="flex flex-col gap-0.5 px-1">
      {RAIL_ROOMS.map((id) => (
        <NavItem
          key={id}
          label={ROOM_NAME[id]}
          icon={<RoomIcon room={id} size={16} />}
          onClick={() => {
            go(id);
            onPick();
          }}
        />
      ))}
    </nav>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="px-3.5 text-caption text-ink-3">{title}</h2>
      {children}
    </section>
  );
}

/** Desktop's left column: conversations, the operator pages and Settings. Toggled by Ctrl+\. */
function NavColumn() {
  const { innerSidebarOpen } = useShell();
  if (!innerSidebarOpen) return null;
  return (
    <aside aria-label="Liber navigation" className="flex w-(--container-subsidebar) shrink-0 flex-col gap-4 overflow-hidden px-2.5 pt-3 pb-3 border-e border-line max-sheet:hidden">
      <ThreadNav />
      <Section title="Liber">
        <PageLinks />
      </Section>
      <div className="px-1">
        <SettingsLink />
      </div>
    </aside>
  );
}

/** A phone's menu: everything the desktop shows in its left column, over the whole screen. */
function PhoneMenu({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Conversations and pages" className="absolute inset-0 z-10 flex flex-col gap-4 overflow-y-auto bg-canvas px-2 pt-3 pb-6">
      <div className="flex items-center justify-between ps-3">
        <h1 className="text-section">Liber</h1>
        <IconButton label="Close menu" icon={<XIcon />} onClick={onClose} />
      </div>
      <ThreadNav onPick={onClose} />
      <Section title="Liber">
        <PageLinks onPick={onClose} />
      </Section>
      <Section title="Rooms">
        <RoomLinks onPick={onClose} />
      </Section>
      <div className="px-1">
        <SettingsLink onPick={onClose} />
      </div>
    </div>
  );
}

/**
 * Where a panel sits. Beside the conversation on a desktop, and over it on a phone. Library is the wide one: it gets
 * the room next to the conversation only when there is room for both (2xl), and covers the conversation otherwise.
 */
function panelPlace(panel: OperatorPage, phone: boolean): string {
  if (phone) return "absolute inset-0 z-10 border-s-0";
  return panel === "library" ? "absolute inset-y-0 start-64 end-0 z-10 2xl:static 2xl:z-auto 2xl:flex-1" : "w-104 shrink-0";
}

/** Where the conversation sits. Under a panel that covers it, it stays laid out, so closing the panel returns to the same message. */
function conversationPlace(panel: OperatorPage | null, phone: boolean): string {
  if (panel === null) return "flex-1";
  if (phone) return "flex-1 invisible";
  return panel === "library" ? "flex-1 max-2xl:invisible 2xl:w-104 2xl:flex-none" : "flex-1";
}

/** The panel for one operator page: beside the conversation on a desktop, over it on a phone, always closable. */
function PanelColumn() {
  const { focus, closePanel, stream } = useShell();
  const phone = useSheet();
  const { Panel } = useOperatorSlots();
  if (focus.panel === null) return null;
  return (
    <section aria-label={OPERATOR_PAGE_NAME[focus.panel]} className={cn("flex min-h-0 min-w-0 flex-col bg-canvas border-s border-line", panelPlace(focus.panel, phone))}
    >
      <div className="flex h-12 shrink-0 items-center justify-between ps-4 pe-2 border-b border-line">
        <h2 className="text-section">{OPERATOR_PAGE_NAME[focus.panel]}</h2>
        <IconButton label={`Close ${OPERATOR_PAGE_NAME[focus.panel]}`} icon={<XIcon />} onClick={closePanel} />
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto scrollbar-quiet", focus.panel === "library" && "flex flex-col")}>
        <Panel page={focus.panel} stream={stream} />
      </div>
    </section>
  );
}

/**
 * The Liber room: every conversation, the open one at full size, and the operator pages beside it. On a phone the
 * conversation fills the screen and a menu button opens the rest. The docked column is the quick way to ask; this is
 * where you stay.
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

  return (
    <div className="relative flex min-h-0 flex-1">
      <NavColumn />
      <section aria-label={name} className={cn("flex min-w-0 flex-col", conversationPlace(focus.panel, phone))}>
        <header className="flex h-14 shrink-0 items-center gap-2 ps-4 pe-2.5 border-b border-line">
          {phone ? (
            <IconButton
              label="Conversations and pages"
              icon={<ListIcon />}
              onClick={() => {
                setMenu(true);
              }}
            />
          ) : null}
          <h1 className="min-w-0 flex-1 truncate text-section">{name}</h1>
          {convo.thread ? <ThreadActions thread={convo.thread} /> : null}
          <ConversationTools convo={convo} />
          <Tooltip label="Liber settings" shortcut="Ctrl ,">
            <IconButton
              label="Liber settings"
              icon={<SlidersIcon />}
              onClick={() => {
                openSettings();
              }}
            />
          </Tooltip>
          <Tooltip label="Back to the room you were in" shortcut="Ctrl L">
            <IconButton label="Back to the room you were in" icon={<SidebarIcon />} aria-keyshortcuts="Control+L" onClick={collapseLiber} className="max-sheet:hidden" />
          </Tooltip>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-quiet">
          <ConversationBody convo={convo} openSettings={openSettings} />
        </div>
        <div className="mx-auto w-full max-w-3xl shrink-0">
          <ConversationFooter convo={convo} locked={locked} />
        </div>
      </section>
      <PanelColumn />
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
