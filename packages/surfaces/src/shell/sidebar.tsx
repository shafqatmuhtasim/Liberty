import { useCards, useItems, useLockdownStatus, useThreads } from "@liberty/client";
import {
  Button,
  ChatIcon,
  ChevronsUpDownIcon,
  Dot,
  EXIT_MS,
  IconButton,
  Kbd,
  Mark,
  NavItem,
  PlusIcon,
  Popover,
  RailItem,
  SceneryPicker,
  SearchIcon,
  SidebarIcon,
  SlidersIcon,
  SpaceMark,
  Tooltip,
  cn,
} from "@liberty/ds";
import type { Item, Presence } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { PICKER_GROUPS } from "../scenery/images";
import { SCENIC_ROOMS, sceneryRoom } from "./chrome";
import { ROOM_NAME, useShell } from "./context";
import type { RailRoom } from "./context";
import { streamKey } from "./conversation";
import { threadName } from "./conversation-model";
import { RoomIcon } from "./icons";
import { LiberAvatar } from "./presence";
import { spaceHue, spaceIcon } from "./space-look";
import { SystemPanel } from "./system-popover";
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
 * Workspace menu anchored to the brand switcher (and compact rail utility button):
 * holds System status, Scenery switcher (on scenic rooms), and Keyboard shortcuts, keeping the sidebar footer clean.
 */
function WorkspaceMenu({ compact = false, scenic }: { compact?: boolean; scenic: boolean }) {
  const { room, systemAsks, go, sceneryFor, setScenery, setSceneryEverywhere } = useShell();
  const status = useSystemStatus();
  const [open, setOpen] = useState(false);
  const seen = useRef(systemAsks);
  const sceneRoom = sceneryRoom(room);

  useEffect(() => {
    if (seen.current === systemAsks) return;
    seen.current = systemAsks;
    const handle = window.setTimeout(() => {
      setOpen(true);
    }, EXIT_MS);
    return () => {
      window.clearTimeout(handle);
    };
  }, [systemAsks]);

  const openSettings = () => {
    setOpen(false);
    go("settings");
  };

  const trigger = compact ? (
    <RailItem label="System & workspace" tile={false} icon={<SlidersIcon />} />
  ) : (
    <Button variant="ghost" size="sm" className="min-w-0 justify-start gap-2">
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-tag bg-ink text-ink-inverse">
        <span className="size-3.5">
          <Mark brand="liberty" />
        </span>
      </span>
      <span className="truncate text-subhead text-ink">Liberty</span>
      <span aria-hidden="true" className="inline-flex shrink-0 text-ink-3">
        <ChevronsUpDownIcon size={13} />
      </span>
    </Button>
  );

  return (
    <Popover
      label="Workspace and system"
      size="md"
      side={compact ? "right" : "bottom"}
      align={compact ? "end" : "start"}
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
    >
      <SystemPanel status={status} onOpenSettings={openSettings} />
      {scenic ? (
        <div className="border-t border-line px-2 pt-2.5 pb-1">
          <p className="mb-1.5 px-0.5 text-caption text-ink-3">Scenery · {ROOM_NAME[sceneRoom]}</p>
          <SceneryPicker
            groups={PICKER_GROUPS}
            value={sceneryFor(sceneRoom)}
            onValueChange={(id) => {
              setScenery(sceneRoom, id);
            }}
            onUseEverywhere={(group) => {
              setSceneryEverywhere(group.choices.find((choice) => choice.id === sceneryFor(sceneRoom))?.id ?? group.choices[0]?.id ?? "");
            }}
          />
        </div>
      ) : null}
    </Popover>
  );
}

/**
 * Ref 1 expanded sidebar (248px warm chrome):
 * brand switcher + icon-only Search & Collapse, side-by-side Today + Inbox (red badge),
 * compact 32px room rows, jewel-tile Spaces, flush Recent threads, and a single Settings footer item.
 */
function ExpandedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, spaces, locked, urgent, openTasks, isCurrent, scenic } = useSidebarState();
  const { room, go, spaceId, openSpace, openLiber, openThread, drawer, toggleDrawer, setSpotlight, toggleSidebar } = shell;
  const threads = useThreads();
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
  const recent = threads.filter((thread) => thread.kind !== "main" && !thread.archived).slice(0, 5);

  const roomItem = (id: RailRoom, extra: { trailing?: ReactNode; badge?: number; held?: boolean } = {}) => (
    <NavItem
      key={id}
      label={ROOM_NAME[id]}
      current={isCurrent(id)}
      held={extra.held ?? false}
      onClick={() => {
        go(id);
      }}
      icon={<RoomIcon room={id} size={18} />}
      activeIcon={<RoomIcon room={id} size={18} filled />}
      {...(extra.badge ? { badge: extra.badge, badgeLabel: `${String(extra.badge)} urgent`, badgeTone: id === "inbox" ? ("danger" as const) : ("ink" as const) } : {})}
      {...(extra.trailing ? { trailing: extra.trailing } : {})}
    />
  );

  return (
    <div className="flex min-h-0 w-(--container-sidebar) flex-1 flex-col px-2.5 pt-2.5 pb-2.5">
      {/* Top row: crisp brand switcher left, icon-only Search & Collapse right (no search input box). */}
      <div className="flex h-9 items-center justify-between gap-1 ps-0.5 pe-0.5">
        <WorkspaceMenu scenic={scenic} />
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label="Search or jump" shortcut="Ctrl K" side="bottom">
            <IconButton
              label="Search or jump"
              icon={<SearchIcon />}
              shape="square"
              aria-keyshortcuts="Control+K"
              onClick={() => {
                setSpotlight(true);
              }}
            />
          </Tooltip>
          <Tooltip label="Collapse sidebar" shortcut="Ctrl \" side="right">
            <IconButton
              label="Collapse sidebar"
              icon={<SidebarIcon />}
              shape="square"
              aria-keyshortcuts="Control+Backslash"
              onClick={toggleSidebar}
            />
          </Tooltip>
        </div>
      </div>

      {/* Side-by-side quick row: Today + Inbox with vivid red count badge (Ref 1). */}
      <nav aria-label="Quick rooms" className="mt-2.5 grid grid-cols-2 gap-1">
        {roomItem("today", working.length > 0 ? { trailing: <Dot variant="accent" label={workingWords} /> } : {})}
        {roomItem("inbox", locked ? { trailing: "Held", held: true } : { badge: urgent })}
      </nav>

      {/* Primary room rows. */}
      <nav aria-label="Rooms" className="mt-2.5 flex flex-col gap-0.5">
        {roomItem("space")}
        {roomItem("learn")}
        <NavItem
          label="Liber"
          current={room === "liber"}
          onClick={() => {
            go("liber");
          }}
          icon={<LiberAvatar presence={presence} size="xs" />}
          {...(unread > 0 ? { badge: unread, badgeLabel: `${String(unread)} unread` } : {})}
        />
        <NavItem
          label="Quick chat"
          icon={<ChatIcon size={18} />}
          activeIcon={<ChatIcon size={18} filled />}
          pressed={drawer}
          onClick={toggleDrawer}
          trailing={<Kbd aria-hidden="true">Ctrl L</Kbd>}
          aria-keyshortcuts="Control+L"
        />
        {roomItem("lockdown", { trailing: locked ? <Lamp /> : "Off" })}
      </nav>

      {/* Scrollable middle: Spaces with 20px jewel tiles + Recent threads flush-aligned. */}
      <div className="-mx-1 mt-5 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-2 scrollbar-quiet">
        <div className="mb-1 flex items-center justify-between ps-2.5 pe-0.5 text-caption text-ink-3">
          <h2>Spaces</h2>
          <Tooltip label="New Space" side="right">
            <IconButton
              label="New Space"
              icon={<PlusIcon size={14} />}
              shape="square"
              className="size-6"
              onClick={() => {
                openLiber();
              }}
            />
          </Tooltip>
        </div>
        <nav aria-label="Spaces" className="flex flex-col gap-0.5">
          {spaces.length === 0 ? <p className="px-2.5 py-1 text-caption text-ink-3">No spaces yet.</p> : null}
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

        <div className="mt-5 mb-1 flex items-center justify-between ps-2.5 text-caption text-ink-3">
          <h2>Recent</h2>
        </div>
        <nav aria-label="Recent threads" className="flex flex-col gap-0.5">
          {recent.length === 0 ? (
            <p className="px-2.5 py-1 text-caption text-ink-3">No recent threads.</p>
          ) : (
            recent.map((thread) => (
              <NavItem
                key={thread.key}
                label={threadName(thread)}
                current={room === "liber" && streamKey(shell.stream) === thread.key}
                onClick={() => {
                  openThread(thread.key);
                }}
                {...(thread.unread > 0 ? { badge: thread.unread, badgeLabel: `${String(thread.unread)} unread` } : {})}
              />
            ))
          )}
        </nav>
      </div>

      {/* Single clean footer row: Settings (System & Scenery live in the top Workspace menu). */}
      <div className="pt-2 border-t border-line">
        <NavItem
          label="Settings"
          current={room === "settings"}
          onClick={() => {
            go("settings");
          }}
          icon={<RoomIcon room="settings" size={18} />}
          activeIcon={<RoomIcon room="settings" size={18} filled />}
          aria-keyshortcuts="Control+Comma"
        />
      </div>
    </div>
  );
}

/**
 * Ref 4 collapsed 56px icon rail: bare 20px muted Phosphor icons matching the exact expanded order.
 * ONLY the active room lifts into a crisp white rounded-square with a filled icon.
 */
function CollapsedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, spaces, locked, urgent, openTasks, isCurrent, scenic } = useSidebarState();
  const { room, go, spaceId, openSpace, drawer, toggleDrawer, setSpotlight, toggleSidebar } = shell;
  const threads = useThreads();
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);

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
        {...(id === "inbox" && !locked && urgent > 0 ? { badge: urgent, badgeTone: "danger" as const, badgeLabel: `${String(urgent)} urgent` } : {})}
        onClick={() => {
          go(id);
        }}
      />
    );
  };

  return (
    <div className="flex min-h-0 w-(--container-sidebar-collapsed) flex-1 flex-col items-center gap-1 py-2.5">
      <RailItem
        label="Expand sidebar"
        shortcut="Ctrl \"
        aria-keyshortcuts="Control+Backslash"
        onClick={toggleSidebar}
        icon={
          <span className="relative grid size-7 place-items-center">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-tag bg-ink text-ink-inverse transition-opacity duration-hover ease-out group-hover/rail:opacity-0 group-focus-visible/rail:opacity-0"
            >
              <span className="size-3.5">
                <Mark brand="liberty" />
              </span>
            </span>
            <span className="absolute inline-grid opacity-0 transition-opacity duration-hover ease-out group-hover/rail:opacity-100 group-focus-visible/rail:opacity-100">
              <SidebarIcon size={20} />
            </span>
          </span>
        }
      />
      <RailItem
        label="Search or jump"
        shortcut="Ctrl K"
        aria-keyshortcuts="Control+K"
        icon={<SearchIcon size={20} />}
        onClick={() => {
          setSpotlight(true);
        }}
      />
      <span aria-hidden="true" className="my-1 h-px w-5 shrink-0 bg-line" />
      <nav aria-label="Rooms" className="flex flex-col items-center gap-1">
        {railRoom("today")}
        {railRoom("inbox")}
        {railRoom("space")}
        {railRoom("learn")}
        <RailItem
          label="Liber"
          current={room === "liber"}
          icon={<LiberAvatar presence={presence} size="sm" />}
          {...(unread > 0 ? { badge: unread, badgeLabel: `${String(unread)} unread` } : {})}
          onClick={() => {
            go("liber");
          }}
        />
        <RailItem
          label="Quick chat"
          shortcut="Ctrl L"
          pressed={drawer}
          aria-keyshortcuts="Control+L"
          icon={<ChatIcon size={20} />}
          activeIcon={<ChatIcon size={20} filled />}
          onClick={toggleDrawer}
        />
        {railRoom("lockdown")}
      </nav>
      {spaces.length > 0 ? <span aria-hidden="true" className="my-1 h-px w-5 shrink-0 bg-line" /> : null}
      <nav aria-label="Spaces" className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-0.5 scrollbar-quiet">
        {spaces.map((space) => {
          const open = openTasks(space);
          const current = room === "space" && spaceId === space.id;
          return (
            <RailItem
              key={space.id}
              label={open > 0 ? `${space.fields.name} · ${String(open)} open` : space.fields.name}
              current={current}
              onClick={() => {
                openSpace(space.id);
              }}
            >
              <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" current={current} />
            </RailItem>
          );
        })}
      </nav>
      <div className="flex flex-col items-center gap-1 pt-2 border-t border-line">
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
        <WorkspaceMenu compact scenic={scenic} />
      </div>
    </div>
  );
}

/**
 * The outer navigation chrome: 248px expanded sidebar (Ref 1) or 56px collapsed icon rail (Ref 4).
 * Automatically folds to 56px inside multi-pane rooms (Liber, Settings) so there are never two wide sidebars.
 */
export function Sidebar({ presence }: { presence: Presence }) {
  const { effectiveSidebarCollapsed } = useShell();
  return (
    <aside
      aria-label="Liberty"
      data-collapsed={effectiveSidebarCollapsed ? "" : undefined}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden layout-glide max-sheet:hidden",
        effectiveSidebarCollapsed ? "w-(--container-sidebar-collapsed)" : "w-(--container-sidebar)",
      )}
    >
      {effectiveSidebarCollapsed ? <CollapsedSidebar presence={presence} /> : <ExpandedSidebar presence={presence} />}
    </aside>
  );
}
