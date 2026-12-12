import { useCards, useItems, useLockdownStatus, useThreads } from "@liberty/client";
import { CommandBarField, Dot, IconButton, Kbd, Mark, NavItem, PlusIcon, RailItem, SearchIcon, SidebarIcon, SpaceMark, Tooltip, cn } from "@liberty/ds";
import type { Item, Presence } from "@liberty/domain";
import type { ReactNode } from "react";
import { SCENIC_ROOMS, SceneryNavItem } from "./chrome";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import type { RailRoom } from "./context";
import { streamKey } from "./conversation";
import { threadName } from "./conversation-model";
import { RoomIcon } from "./icons";
import { LiberAvatar } from "./presence";
import { spaceHue, spaceIcon } from "./space-look";
import { SystemNavItem } from "./system-popover";
import { agentName, useSystemStatus, workingAgents } from "./system";

/** The lamp that says Lockdown is thrown. */
function Lamp({ className }: { className?: string }) {
  return <span role="img" aria-label="On" className={cn("block size-1.75 rounded-full bg-led-on", className)} />;
}

/** Everything both shapes of the sidebar read: where you are, what is waiting, and your spaces in order. */
function useSidebarState() {
  const shell = useShell();
  const working = workingAgents(useSystemStatus());
  const workingWords = working.length === 1 && working[0] ? `${agentName(working[0].agent)} is working` : `${String(working.length)} agents are working`;
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const cards = useCards();
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";
  const urgent = cards.filter((card) => card.urgency === "now").length;
  const tasks = useItems("task");
  const openTasks = (space: Item<"space">) =>
    tasks.filter((task) => task.spaceId === space.id && (task.fields.state === "todo" || task.fields.state === "doing")).length;
  const isCurrent = (id: RailRoom) => shell.room === id && (id !== "space" || shell.spaceId === null);
  const scenic = shell.room !== "settings" && shell.room !== "liber" && SCENIC_ROOMS.includes(shell.room);
  return { shell, working, workingWords, spaces, locked, urgent, openTasks, isCurrent, scenic };
}

/**
 * The open sidebar: the mark, search, the five rooms, every space, and at the foot Liber, Settings, System and Scenery.
 * Each group has room to breathe, and the room you are in is a soft grey fill, never a box.
 */
function ExpandedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, spaces, locked, urgent, openTasks, isCurrent, scenic } = useSidebarState();
  const { room, go, spaceId, openSpace, openLiber, openThread, drawer, toggleDrawer, setSpotlight, toggleSidebar } = shell;
  const threads = useThreads();
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
  const recent = threads.filter((thread) => thread.kind !== "main" && !thread.archived).slice(0, 4);

  const roomItem = (id: RailRoom, extra: { trailing?: ReactNode; badge?: number; held?: boolean } = {}) => (
    <NavItem
      key={id}
      label={ROOM_NAME[id]}
      current={isCurrent(id)}
      held={extra.held ?? false}
      onClick={() => {
        go(id);
      }}
      icon={<RoomIcon room={id} size={16} />}
      activeIcon={<RoomIcon room={id} size={16} filled />}
      {...(extra.badge ? { badge: extra.badge, badgeLabel: `${String(extra.badge)} urgent` } : {})}
      {...(extra.trailing ? { trailing: extra.trailing } : {})}
    />
  );

  return (
    <div className="arrive flex min-h-0 w-(--container-sidebar) flex-1 flex-col ps-3.5 pe-3 pt-2 pb-2">
      <div className="flex h-10 items-center gap-2.25 ps-1.5 text-ink">
        <span aria-hidden="true" className="size-5">
          <Mark brand="liberty" />
        </span>
        <span className="flex-1 text-subhead">Liberty</span>
        <Tooltip label="Collapse sidebar" shortcut="Ctrl \" side="right">
          <IconButton label="Collapse sidebar" icon={<SidebarIcon />} aria-keyshortcuts="Control+Backslash" onClick={toggleSidebar} />
        </Tooltip>
      </div>
      <CommandBarField
        size="sm"
        className="mt-4"
        onClick={() => {
          setSpotlight(true);
        }}
      >
        Search or jump
      </CommandBarField>
      <nav aria-label="Rooms" className="mt-4 flex flex-col gap-0.5">
        {roomItem("today", working.length > 0 ? { trailing: <Dot variant="accent" label={workingWords} /> } : {})}
        {roomItem("space")}
        {roomItem("learn")}
        {roomItem("inbox", locked ? { trailing: "Held", held: true } : { badge: urgent })}
        {roomItem("lockdown", { trailing: locked ? <Lamp /> : "Off" })}
      </nav>
      <div className="mt-7 mb-2 flex items-center justify-between ps-2.5 text-caption text-ink-3">
        <h2>Spaces</h2>
        <Tooltip label="New Space" side="right">
          <IconButton
            label="New Space"
            icon={<PlusIcon size={14} />}
            className="size-6.5"
            onClick={() => {
              openLiber();
            }}
          />
        </Tooltip>
      </div>
      <nav aria-label="Spaces" className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pb-3 scrollbar-quiet">
        {spaces.length === 0 ? <p className="px-2.5 py-1.5 text-caption text-ink-3">No spaces yet.</p> : null}
        {spaces.map((space) => {
          const current = room === "space" && spaceId === space.id;
          const open = openTasks(space);
          return (
            <NavItem
              key={space.id}
              label={space.fields.name}
              current={current}
              held={locked}
              onClick={() => {
                openSpace(space.id);
              }}
              icon={<SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" current={current} />}
              {...(open > 0 ? { trailing: <span className="tabular-nums">{open}</span> } : {})}
            />
          );
        })}
      </nav>
      <div className="flex flex-col gap-0.5 pt-3 border-t border-line">
        {/* Liber, in full: every conversation and the operator pages. Its threads sit under it, newest first. */}
        <NavItem
          label="Liber"
          current={room === "liber"}
          onClick={() => {
            go("liber");
          }}
          icon={<LiberAvatar presence={presence} size="xs" />}
          {...(unread > 0 ? { badge: unread, badgeLabel: `${String(unread)} unread` } : {})}
        />
        {recent.map((thread) => (
          <NavItem
            key={thread.key}
            label={threadName(thread)}
            current={room === "liber" && streamKey(shell.stream) === thread.key}
            onClick={() => {
              openThread(thread.key);
            }}
            {...(thread.unread > 0 ? { badge: thread.unread, badgeLabel: `${String(thread.unread)} unread` } : {})}
          />
        ))}
        {/* Liber, docked: one press (or Ctrl L) from every room, and nothing floats over a room's own controls. */}
        <NavItem
          label="Quick chat"
          pressed={drawer}
          onClick={toggleDrawer}
          trailing={<Kbd aria-hidden="true">Ctrl L</Kbd>}
          aria-keyshortcuts="Control+L"
        />
        <NavItem
          label="Settings"
          current={room === "settings"}
          onClick={() => {
            go("settings");
          }}
          icon={<RoomIcon room="settings" size={16} />}
          activeIcon={<RoomIcon room="settings" size={16} filled />}
          aria-keyshortcuts="Control+Comma"
        />
        <SystemNavItem />
        {scenic ? <SceneryNavItem /> : null}
      </div>
    </div>
  );
}

/**
 * The folded sidebar: a precision rail of 44px buttons, every one with its name in a tooltip. Places are tiles
 * (charcoal for the room you are in, a Space's own mark); tools such as search are bare icons. The icons keep
 * the line they held in the open sidebar, so folding it mostly takes the words away. The mark at the top turns into
 * the expand control under the pointer or the keyboard.
 */
function CollapsedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, spaces, locked, urgent, openTasks, isCurrent, scenic } = useSidebarState();
  const { room, go, spaceId, openSpace, drawer, toggleDrawer, setSpotlight, toggleSidebar } = shell;

  const railRoom = (id: RailRoom) => {
    const lamp =
      id === "lockdown" && locked ? (
        <Lamp className="absolute -end-1 -top-0.5" />
      ) : id === "today" && working.length > 0 ? (
        <span className="absolute -end-1 -top-0.5">
          <Dot variant="accent" label={workingWords} />
        </span>
      ) : null;
    return (
      <RailItem
        key={id}
        label={ROOM_NAME[id]}
        current={isCurrent(id)}
        icon={
          <span className="relative inline-grid">
            <RoomIcon room={id} size={20} />
            {lamp}
          </span>
        }
        activeIcon={
          <span className="relative inline-grid">
            <RoomIcon room={id} size={20} filled />
            {lamp}
          </span>
        }
        {...(id === "inbox" && !locked && urgent > 0 ? { badge: urgent, badgeLabel: `${String(urgent)} urgent` } : {})}
        onClick={() => {
          go(id);
        }}
      />
    );
  };

  return (
    <div className="arrive flex min-h-0 w-(--container-sidebar-collapsed) flex-1 flex-col items-center gap-1 pt-1 pb-2">
      <RailItem
        label="Expand sidebar"
        shortcut="Ctrl \"
        tile={false}
        aria-keyshortcuts="Control+Backslash"
        onClick={toggleSidebar}
        icon={
          <span className="relative grid size-5 place-items-center">
            <span
              aria-hidden="true"
              className="size-5 text-ink transition-opacity duration-hover ease-out group-hover/rail:opacity-0 group-focus-visible/rail:opacity-0"
            >
              <Mark brand="liberty" />
            </span>
            <span className="absolute inline-grid opacity-0 transition-opacity duration-hover ease-out group-hover/rail:opacity-100 group-focus-visible/rail:opacity-100">
              <SidebarIcon />
            </span>
          </span>
        }
      />
      <RailItem
        label="Search or jump"
        shortcut="Ctrl K"
        tile={false}
        aria-keyshortcuts="Control+K"
        icon={<SearchIcon />}
        onClick={() => {
          setSpotlight(true);
        }}
      />
      <span aria-hidden="true" className="my-1.5 h-px w-6 shrink-0 bg-line" />
      <nav aria-label="Rooms" className="flex flex-col items-center gap-1">
        {RAIL_ROOMS.map(railRoom)}
      </nav>
      {spaces.length > 0 ? <span aria-hidden="true" className="my-1.5 h-px w-6 shrink-0 bg-line" /> : null}
      <nav aria-label="Spaces" className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-0.5 scrollbar-quiet">
        {spaces.map((space) => {
          const open = openTasks(space);
          const current = room === "space" && spaceId === space.id;
          return (
            <RailItem
              key={space.id}
              label={open > 0 ? `${space.fields.name} · ${String(open)} open` : space.fields.name}
              tile={false}
              current={current}
              onClick={() => {
                openSpace(space.id);
              }}
            >
              <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="md" current={current} />
            </RailItem>
          );
        })}
      </nav>
      <div className="flex flex-col items-center gap-1 pt-2 border-t border-line">
        <RailItem
          label="Liber"
          tile={false}
          current={room === "liber"}
          icon={<LiberAvatar presence={presence} size="sm" />}
          onClick={() => {
            go("liber");
          }}
        />
        <RailItem
          label="Quick chat"
          shortcut="Ctrl L"
          pressed={drawer}
          aria-keyshortcuts="Control+L"
          icon={<RoomIcon room="liber" size={20} />}
          onClick={toggleDrawer}
        />
        <RailItem
          label="Settings"
          shortcut="Ctrl ,"
          current={room === "settings"}
          aria-keyshortcuts="Control+Comma"
          icon={<RoomIcon room="settings" size={20} />}
          activeIcon={<RoomIcon room="settings" size={20} filled />}
          onClick={() => {
            go("settings");
          }}
        />
        <SystemNavItem compact />
        {scenic ? <SceneryNavItem compact /> : null}
      </div>
    </div>
  );
}

/**
 * The left edge on a desktop, open or folded to a rail (Ctrl \ either way). The column glides between its two
 * widths on the drawer's curve, so the room beside it reflows once, smoothly; its contents keep their own width
 * and are uncovered or tucked away rather than squeezed. Liber sits at its foot, lit by its presence.
 */
export function Sidebar({ presence }: { presence: Presence }) {
  const { sidebarCollapsed } = useShell();
  return (
    <aside
      aria-label="Liberty"
      data-collapsed={sidebarCollapsed ? "" : undefined}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden layout-glide max-sheet:hidden",
        sidebarCollapsed ? "w-(--container-sidebar-collapsed)" : "w-(--container-sidebar)",
      )}
    >
      {sidebarCollapsed ? <CollapsedSidebar presence={presence} /> : <ExpandedSidebar presence={presence} />}
    </aside>
  );
}
