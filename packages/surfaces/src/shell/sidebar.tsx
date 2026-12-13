import { useCards, useItems, useLockdownStatus, useThreads } from "@liberty/client";
import {
  Dot,
  EXIT_MS,
  Button,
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
import { PRESENCE_LOOK } from "./presence";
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
  const { room, systemAsks, go, sceneryFor, setScenery, setSceneryEverywhere, toggleSidebar } = useShell();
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
    <RailItem label="Liberty" shortcut="Ctrl \" icon={<BrandTile />} />
  ) : (
    <Button variant="plain" size="md" icon={<BrandTile />} className="min-w-0 justify-start">
      <span className="truncate">Liberty</span>
    </Button>
  );

  return (
    <Popover
      label="Workspace and system"
      size="md"
      side={compact ? "right" : "bottom"}
      align="start"
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
    >
      {compact ? (
        <NavItem
          label="Expand sidebar"
          icon={<SidebarIcon />}
          trailing={<Kbd aria-hidden="true">Ctrl \</Kbd>}
          aria-keyshortcuts="Control+Backslash"
          onClick={() => {
            setOpen(false);
            toggleSidebar();
          }}
        />
      ) : null}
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

/** Liberty's mark on its near-black tile: the workspace button in the sidebar and the logo of the rail. */
function BrandTile() {
  return (
    <span aria-hidden="true" className="grid size-5.5 shrink-0 place-items-center rounded-tag bg-brand-tile text-brand-mark">
      <span className="size-3.25">
        <Mark brand="liberty" />
      </span>
    </span>
  );
}

/** Liber's bare three-petal mark, drawn in the ink of the row it sits in. It blooms while Liber is thinking. */
function LiberMark({ presence, size }: { presence: Presence; size: number }) {
  const box = { width: size, height: size };
  return (
    <span aria-hidden="true" className="inline-block shrink-0" style={box}>
      {PRESENCE_LOOK[presence].avatar === "thinking" ? <Mark brand="liber" motion="bloom" /> : <Mark brand="liber" />}
    </span>
  );
}

/**
 * Clean v3 expanded sidebar (248px): the Liberty menu with Search and Collapse, Today and Inbox as two pills side by side,
 * the four places, a Spaces list of mesh tiles, Recent when there is any, and Settings at the foot.
 */
function ExpandedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, spaces, locked, urgent, isCurrent, scenic } = useSidebarState();
  const { room, go, spaceId, openSpace, openLiber, openThread, setSpotlight, toggleSidebar } = shell;
  const threads = useThreads();
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
  const recent = threads.filter((thread) => thread.kind !== "main" && !thread.archived).slice(0, 5);

  const roomItem = (id: RailRoom, extra: { trailing?: ReactNode; badge?: number; held?: boolean; layout?: "row" | "pill" } = {}) => (
    <NavItem
      key={id}
      label={ROOM_NAME[id]}
      current={isCurrent(id)}
      held={extra.held ?? false}
      layout={extra.layout ?? "row"}
      onClick={() => {
        go(id);
      }}
      icon={<RoomIcon room={id} />}
      {...(extra.badge ? { badge: extra.badge, badgeLabel: `${String(extra.badge)} urgent`, badgeTone: id === "inbox" ? ("alert" as const) : ("ink" as const) } : {})}
      {...(extra.trailing ? { trailing: extra.trailing } : {})}
    />
  );

  return (
    <div className="flex min-h-0 w-(--container-sidebar) flex-1 flex-col px-2.5 py-3">
      {/* Brand row: the Liberty menu, then Search and Collapse as bare icons. */}
      <div className="flex h-9 items-center gap-1 ps-0.5 pe-0.5">
        <WorkspaceMenu scenic={scenic} />
        <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <Tooltip label="Search or jump" shortcut="Ctrl K" side="bottom">
            <IconButton
              label="Search or jump"
              icon={<SearchIcon />}
              shape="square"
              size="sm"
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
              size="sm"
              aria-keyshortcuts="Control+Backslash"
              onClick={toggleSidebar}
            />
          </Tooltip>
        </div>
      </div>

      {/* Today and Inbox, side by side at content width. */}
      <nav aria-label="Quick rooms" className="mt-2.75 mb-3 flex gap-1">
        {roomItem("today", { layout: "pill", ...(working.length > 0 ? { trailing: <Dot variant="accent" label={workingWords} /> } : {}) })}
        {roomItem("inbox", { layout: "pill", ...(locked ? { trailing: "Held", held: true } : { badge: urgent }) })}
      </nav>

      <nav aria-label="Rooms" className="flex flex-col">
        <NavItem
          label="Liber"
          current={room === "liber"}
          onClick={() => {
            go("liber");
          }}
          icon={<LiberMark presence={presence} size={18} />}
          {...(unread > 0 ? { badge: unread, badgeLabel: `${String(unread)} unread` } : {})}
        />
        {roomItem("space")}
        {roomItem("learn")}
        {roomItem("lockdown", locked ? { trailing: <Lamp /> } : {})}
      </nav>

      {/* The one list with colour: Spaces as mesh tiles, then Recent threads when there are any. */}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-2 scrollbar-quiet">
        <div className="group/heading flex items-center justify-between ps-2.25 pt-5.25 pb-1.5 text-group text-ink-3">
          <h2>Spaces</h2>
          <Tooltip label="New Space" side="right">
            <span className="-my-1.5 opacity-0 transition-opacity duration-press ease-out group-hover/heading:opacity-100 group-focus-within/heading:opacity-100 pointer-coarse:opacity-100">
              <IconButton
                label="New Space"
                icon={<PlusIcon size={14} />}
                shape="square"
                size="xs"
                onClick={() => {
                  openLiber();
                }}
              />
            </span>
          </Tooltip>
        </div>
        <nav aria-label="Spaces" className="flex flex-col">
          {spaces.length === 0 ? <p className="px-2.25 py-1 text-label text-ink-3">No spaces yet.</p> : null}
          {spaces.map((space) => {
            const current = room === "space" && spaceId === space.id;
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
              />
            );
          })}
        </nav>

        {recent.length > 0 ? (
          <>
            <h2 className="ps-2.25 pt-5.25 pb-1.5 text-group text-ink-3">Recent</h2>
            <nav aria-label="Recent threads" className="flex flex-col">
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
            </nav>
          </>
        ) : null}
      </div>

      <NavItem
        label="Settings"
        current={room === "settings"}
        onClick={() => {
          go("settings");
        }}
        icon={<RoomIcon room="settings" />}
        aria-keyshortcuts="Control+Comma"
      />
    </div>
  );
}

/**
 * Clean v3 collapsed rail (60px): the logo (it opens the Liberty menu, whose first row expands the sidebar), a short divider, the six places, then Search and
 * Settings at the foot. No space tiles. The current place is a flat #ededed square.
 */
function CollapsedSidebar({ presence }: { presence: Presence }) {
  const { shell, working, workingWords, locked, urgent, isCurrent, scenic } = useSidebarState();
  const { room, go, setSpotlight, toggleSidebar } = shell;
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
            <RoomIcon room={id} />
            {lamp}
          </span>
        }
        {...(id === "inbox" && !locked && urgent > 0 ? { badge: urgent, badgeTone: "alert" as const, badgeLabel: `${String(urgent)} urgent` } : {})}
        onClick={() => {
          go(id);
        }}
      />
    );
  };

  return (
    <div className="flex min-h-0 w-(--container-sidebar-collapsed) flex-1 flex-col items-center gap-1 py-3.5">
      <WorkspaceMenu compact scenic={scenic} />
      <RailItem
        label="Expand sidebar"
        shortcut="Ctrl \"
        aria-keyshortcuts="Control+Backslash"
        icon={<SidebarIcon />}
        onClick={toggleSidebar}
      />
      <span aria-hidden="true" className="my-2 h-px w-4.5 shrink-0 bg-line-2" />
      <nav aria-label="Rooms" className="flex flex-col items-center gap-1">
        {railRoom("today")}
        {railRoom("inbox")}
        <RailItem
          label="Liber"
          current={room === "liber"}
          icon={<LiberMark presence={presence} size={20} />}
          {...(unread > 0 ? { badge: unread, badgeLabel: `${String(unread)} unread` } : {})}
          onClick={() => {
            go("liber");
          }}
        />
        {railRoom("space")}
        {railRoom("learn")}
        {railRoom("lockdown")}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-1">
        <RailItem
          label="Search or jump"
          shortcut="Ctrl K"
          aria-keyshortcuts="Control+K"
          icon={<SearchIcon />}
          onClick={() => {
            setSpotlight(true);
          }}
        />
        <RailItem
          label="Settings"
          shortcut="Ctrl ,"
          current={room === "settings"}
          aria-keyshortcuts="Control+Comma"
          icon={<RoomIcon room="settings" />}
          onClick={() => {
            go("settings");
          }}
        />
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
      <div className="relative flex min-h-0 flex-1">
        <div
          aria-hidden={effectiveSidebarCollapsed || undefined}
          inert={effectiveSidebarCollapsed ? true : undefined}
          className={cn(
            "absolute inset-y-0 start-0 flex w-(--container-sidebar) flex-col transition-[opacity,transform] duration-drawer ease-drawer",
            effectiveSidebarCollapsed ? "pointer-events-none -translate-x-2 opacity-0" : "translate-x-0 opacity-100",
          )}
        >
          <ExpandedSidebar presence={presence} />
        </div>
        <div
          aria-hidden={!effectiveSidebarCollapsed || undefined}
          inert={!effectiveSidebarCollapsed ? true : undefined}
          className={cn(
            "absolute inset-y-0 start-0 flex w-(--container-sidebar-collapsed) flex-col transition-[opacity,transform] duration-drawer ease-drawer",
            effectiveSidebarCollapsed ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-1 opacity-0",
          )}
        >
          <CollapsedSidebar presence={presence} />
        </div>
      </div>
    </aside>
  );
}
