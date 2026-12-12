import { useLiberty, useTemporaryChat } from "@liberty/client";
import type { LibertyStore, TemporaryChat, TemporaryState, ViewContext } from "@liberty/client";
import type { ItemId, SpaceId, StreamRef } from "@liberty/domain";
import { streamOfKey } from "@liberty/domain";
import { toast } from "@liberty/ds";
import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ChatDraft, DraftPrefill } from "./chat-draft";
import { isSceneryId } from "../scenery/images";
import type { SceneryId } from "../scenery/images";
import { useLinkListeners } from "./link-listeners";
import { NO_FOCUS, OBJECT_PANEL, addressFor, focusOf, linkStream, parseLink } from "./links";
import type { LiberFocus, ObjectKey, ShellLink } from "./links";
import type { OperatorPage } from "./operator-pages";

export type { LiberFocus } from "./links";

/** The five rooms on the primary rail. Each is a `RoomId` from the domain's room table. */
export type RailRoom = "today" | "space" | "learn" | "inbox" | "lockdown";

/** Every top-level room rendered inside the frame, including Settings. */
export type ActiveRoom = RailRoom | "liber" | "settings";

export const RAIL_ROOMS: readonly RailRoom[] = ["today", "space", "learn", "inbox", "lockdown"];

export const ROOM_NAME: Readonly<Record<ActiveRoom, string>> = {
  today: "Today",
  space: "Spaces",
  learn: "Learn",
  inbox: "Inbox",
  lockdown: "Lockdown",
  liber: "Liber",
  settings: "Settings",
};

const DEFAULT_SCENERY: Readonly<Record<RailRoom, SceneryId>> = {
  today: "natural-morning",
  space: "natural-cabin",
  learn: "natural-falls",
  inbox: "halftone-peak",
  lockdown: "night",
};

export const COMPANION_STREAM: StreamRef = { stream: "companion" };

export type SettingsTab = "brain" | "persona" | "memories" | "connectors" | "workspace";

export const MIN_DRAWER_WIDTH = 340;
export const MAX_DRAWER_WIDTH = 680;
export const DEFAULT_DRAWER_WIDTH = 400;

/** Rooms that own a contextual inner sidebar and therefore auto-fold the outer rail to 56px on entry. */
const MULTI_PANE_ROOMS: ReadonlySet<ActiveRoom> = new Set(["liber", "settings"]);

export interface Shell {
  readonly room: ActiveRoom;
  go(room: ActiveRoom): void;
  /** The tab Settings shows, kept while you are elsewhere so it reopens where you left it. */
  readonly settingsTab: SettingsTab;
  /** Opens Settings, on a given tab if named. */
  openSettings(tab?: SettingsTab): void;
  /** The space open in the Spaces room. */
  readonly spaceId: SpaceId | null;
  openSpace(id: SpaceId): void;
  closeSpace(): void;
  /** The track open in Learn, or null for the one in the first slot. */
  readonly trackId: ItemId<"skill_track"> | null;
  /** Opens Learn on this track, from anywhere, such as a card in Liber's chat. */
  openTrack(id: ItemId<"skill_track">): void;
  /** Persisted preference for the outer navigation rail. */
  readonly sidebarCollapsed: boolean;
  /** Effective outer rail state: auto-folds to 56px in multi-pane rooms (Liber, Settings) without mutating the preference. */
  readonly effectiveSidebarCollapsed: boolean;
  setSidebarCollapsed(collapsed: boolean): void;
  toggleSidebar(): void;
  /** Contextual inner sidebar visibility in multi-pane rooms (Liber, Settings), toggled by Ctrl+\. */
  readonly innerSidebarOpen: boolean;
  toggleInnerSidebar(): void;
  /** Where Liber's conversation goes: Main chat, a Space's own chat, or a thread. The drawer and the Liber room share it. */
  readonly stream: StreamRef;
  talkIn(stream: StreamRef): void;
  /** Opens a conversation by its registry key (`companion`, `space:<id>` or `thread:<id>`) in the Liber room. */
  openThread(key: string, jumpTo?: string | null): void;
  /** A message the open conversation should scroll to and mark, such as where a split came from. */
  readonly jump: Jump | null;
  clearJump(): void;
  /** The operator page open beside the conversation in the Liber room, and the job it was opened on. */
  readonly focus: LiberFocus;
  openPanel(page: OperatorPage, job?: string | null, prompt?: string): void;
  /** Opens an operator page focused atomically on one typed object (such as an artifact in Library or a job in Activity). */
  openPanelObject(page: OperatorPage, object: ObjectKey, id: string): void;
  closePanel(): void;
  /** Creates a new durable thread in the Liber room and queues a rich draft prefill for its composer. */
  startChatWithDraft(value: ChatDraft, options?: { readonly spaceId?: SpaceId | null; readonly mode?: "chat" | "plan" }): Promise<void>;
  readonly draftPrefill: DraftPrefill | null;
  consumeDraftPrefill(id: string): void;
  /** Moves the conversation from the docked column into the Liber room, and back to where you were. */
  expandLiber(): void;
  collapseLiber(): void;
  /** A temporary chat is open: it lives in memory, in `temporaryChat`, and goes when it is closed. */
  readonly temporary: boolean;
  setTemporary(on: boolean): void;
  readonly temporaryChat: { readonly chat: TemporaryChat | null; readonly state: TemporaryState };
  /** Collapsible, resizable right Liber panel (closed by default so rooms breathe full-bleed). */
  readonly drawer: boolean;
  setDrawer(open: boolean): void;
  toggleDrawer(): void;
  readonly drawerWidth: number;
  /** Clamped to 340–680px. Pass `persist: false` while a drag is still moving, and remember only where it lands. */
  setDrawerWidth(width: number, persist?: boolean): void;
  /** Opens Liber, optionally in a given stream. */
  openLiber(stream?: StreamRef): void;
  /** Opens Liber and sends it these words as your next message. */
  ask(text: string): void;
  /** Words waiting for the companion to send, once. */
  readonly asked: Asked | null;
  takeAsked(asked: Asked): void;
  /** Live screen context reported by the active room/tab so Liber always knows what you are looking at. */
  readonly viewContext: ViewContext;
  setViewContext(patch: Partial<Omit<ViewContext, "room">>): void;
  /** The Ctrl K spotlight. */
  readonly spotlight: boolean;
  setSpotlight(open: boolean): void;
  /** Counts each request to open the System popover from elsewhere, such as the spotlight. */
  readonly systemAsks: number;
  openSystem(): void;
  sceneryFor(room: RailRoom): SceneryId;
  setScenery(room: RailRoom, id: string): void;
  setSceneryEverywhere(id: string): void;
}

export interface Jump {
  readonly key: string;
  readonly id: string;
}

/** What an open operator panel needs from the shell: what a link focused in it, and a way to move that focus. */
export interface PanelFocus {
  readonly focus: LiberFocus;
  /** Points the open panel at one object, such as an output in Library, or at none. The address follows. */
  focusObject(key: ObjectKey, id: string | null): void;
}

const PanelFocusContext = createContext<PanelFocus>({ focus: NO_FOCUS, focusObject: () => undefined });

/** The panels' own view of the shell. Outside a shell it is an empty focus, so a panel renders on its own. */
export function usePanelFocus(): PanelFocus {
  return use(PanelFocusContext);
}

/** A message handed to Liber from outside the composer. `n` keeps two identical asks apart. */
export interface Asked {
  readonly text: string;
  readonly n: number;
}

const ShellContext = createContext<Shell | null>(null);

type Scenes = Partial<Record<RailRoom, SceneryId>>;
const SCENERY_KEY = "liberty.scenery";
const SIDEBAR_KEY = "liberty.sidebar.collapsed";
const DRAWER_WIDTH_KEY = "liberty.drawer.width";

function readScenes(): Scenes {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(SCENERY_KEY) ?? "{}");
    if (typeof raw !== "object" || raw === null) return {};
    const out: Scenes = {};
    for (const room of RAIL_ROOMS) {
      const id = (raw as Readonly<Record<string, unknown>>)[room];
      if (typeof id === "string" && isSceneryId(id)) out[room] = id;
    }
    return out;
  } catch {
    return {};
  }
}

function writeScenes(scenes: Scenes) {
  try {
    window.localStorage.setItem(SCENERY_KEY, JSON.stringify(scenes));
  } catch {
    // Best-effort preference storage.
  }
}

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function clampDrawerWidth(width: number): number {
  return Math.max(MIN_DRAWER_WIDTH, Math.min(MAX_DRAWER_WIDTH, Math.round(width)));
}

function readDrawerWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(DRAWER_WIDTH_KEY));
    return Number.isFinite(raw) && raw >= MIN_DRAWER_WIDTH ? clampDrawerWidth(raw) : DEFAULT_DRAWER_WIDTH;
  } catch {
    return DEFAULT_DRAWER_WIDTH;
  }
}

const isActiveRoom = (value: string | null): value is ActiveRoom => value !== null && Object.hasOwn(ROOM_NAME, value);

interface DeepLink {
  readonly room: ActiveRoom | null;
  readonly spotlight: boolean;
  readonly focus: LiberFocus;
  readonly stream: StreamRef | null;
}

const NO_LINK: DeepLink = { room: null, spotlight: false, focus: NO_FOCUS, stream: null };

/**
 * What a notification, the native tray or the Alt+Space hotkey asked for when it opened the app: `?room=inbox`,
 * `?spotlight=1`, `?room=liber&panel=activity&job=<uuid>`, `?room=liber&reminder=<uuid>` or `?room=liber&thread=<uuid>`.
 * A link that names a thread, a panel or an object in one opens the Liber room even if it forgot to say so.
 */
function readDeepLink(): DeepLink {
  try {
    const link = parseLink(window.location.search);
    const room = isActiveRoom(link.room) ? link.room : null;
    return { room, spotlight: link.spotlight, focus: focusOf(link), stream: linkStream(link) };
  } catch {
    return NO_LINK;
  }
}

/**
 * Keeps the address in step with what is open. An open panel and its object stay in the address, so a reload lands on
 * the same thing. Everything else is dropped, so a closed panel or a spotlight link never reopens by itself.
 */
function writeAddress(open: { readonly focus: LiberFocus; readonly stream: StreamRef } | null) {
  try {
    const { pathname, search, hash } = window.location;
    const next = addressFor(search, open);
    if (next !== search) window.history.replaceState(window.history.state, "", `${pathname}${next}${hash}`);
  } catch {
    // Best effort: an address left alone only reopens the same room.
  }
}

const CLOSED_TEMPORARY: { readonly chat: TemporaryChat | null; readonly state: TemporaryState } = {
  chat: null,
  state: { lines: [], streaming: "", running: false, failed: false, closed: true },
};

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

/** What the frame around the rooms remembers: where you are, sidebar/drawer geometry, view context, and scenery. */
export function ShellProvider({ children }: { children: ReactNode }) {
  const store = useOptionalLiberty();
  const [temporary, setTemporary] = useState(false);
  if (!store || typeof store.openTemporary !== "function") {
    return (
      <ShellProviderBody store={store} temporary={temporary} setTemporary={setTemporary} temporaryChat={CLOSED_TEMPORARY}>
        {children}
      </ShellProviderBody>
    );
  }
  return (
    <ShellProviderWithStore store={store} temporary={temporary} setTemporary={setTemporary}>
      {children}
    </ShellProviderWithStore>
  );
}

function ShellProviderWithStore({
  store,
  temporary,
  setTemporary,
  children,
}: {
  readonly store: LibertyStore;
  readonly temporary: boolean;
  readonly setTemporary: (on: boolean) => void;
  readonly children: ReactNode;
}) {
  const temporaryChat = useTemporaryChat(temporary);
  return (
    <ShellProviderBody store={store} temporary={temporary} setTemporary={setTemporary} temporaryChat={temporaryChat}>
      {children}
    </ShellProviderBody>
  );
}

function ShellProviderBody({
  store,
  temporary,
  setTemporary,
  temporaryChat,
  children,
}: {
  readonly store: LibertyStore | null;
  readonly temporary: boolean;
  readonly setTemporary: (on: boolean) => void;
  readonly temporaryChat: { readonly chat: TemporaryChat | null; readonly state: TemporaryState };
  readonly children: ReactNode;
}) {
  const [deepLink] = useState(readDeepLink);
  const [room, setRoom] = useState<ActiveRoom>(deepLink.room ?? "today");
  const [focus, setFocus] = useState<LiberFocus>(deepLink.focus);
  const [returnTo, setReturnTo] = useState<ActiveRoom>("today");
  const [jump, setJump] = useState<Jump | null>(null);
  const [draftPrefill, setDraftPrefill] = useState<DraftPrefill | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("brain");
  const [spaceId, setSpaceId] = useState<SpaceId | null>(null);
  const [trackId, setTrackId] = useState<ItemId<"skill_track"> | null>(null);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(readSidebarCollapsed);
  const [railOverrideExpanded, setRailOverrideExpanded] = useState(false);
  const [innerSidebarOpen, setInnerSidebarOpen] = useState(true);
  const [stream, setStream] = useState<StreamRef>(deepLink.stream ?? COMPANION_STREAM);
  // Full-bleed canvas by default: Liber stays tucked away until summoned with Ctrl+L or click.
  const [drawer, setDrawer] = useState(false);
  const [drawerWidth, setDrawerWidthState] = useState(readDrawerWidth);
  const [scenes, setScenes] = useState(readScenes);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [spotlight, setSpotlight] = useState(deepLink.spotlight);
  const [systemAsks, setSystemAsks] = useState(0);
  const [extraContext, setExtraContext] = useState<Partial<Omit<ViewContext, "room">>>({});
  const roomRef = useRef(room);
  const collapseRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const enterRoom = useCallback((next: ActiveRoom) => {
    // Leaving for the Liber room remembers where you were, so folding it away goes back there.
    if (next === "liber" && roomRef.current !== "liber") setReturnTo(roomRef.current);
    roomRef.current = next;
    setRailOverrideExpanded(false);
    setExtraContext({});
    setRoom(next);
  }, []);

  collapseRef.current = () => {
    enterRoom(returnTo === "liber" ? "today" : returnTo);
    setDrawer(true);
  };

  const goRoom = (next: ActiveRoom) => {
    if (next === "space") setSpaceId(null);
    enterRoom(next);
  };

  /** Follows a link in place, with no reload: the conversation, the panel and the object it names, or just the room. */
  const follow = (link: ShellLink) => {
    const named = linkStream(link);
    if (named) {
      setStream(named);
      setJump(null);
    }
    if (link.panel !== null || named !== null) {
      setFocus(focusOf(link));
      setDrawer(false);
      enterRoom("liber");
    } else if (isActiveRoom(link.room)) goRoom(link.room);
    if (link.spotlight) setSpotlight(true);
  };
  useLinkListeners(follow);

  const focusObject = useCallback((key: ObjectKey, id: string | null) => {
    setFocus((now) => (now.panel === OBJECT_PANEL[key] ? { ...now, [key]: id } : now));
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    if (MULTI_PANE_ROOMS.has(roomRef.current)) {
      setRailOverrideExpanded(!collapsed);
      return;
    }
    setSidebarCollapsedState(collapsed);
    try {
      window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    if (MULTI_PANE_ROOMS.has(roomRef.current)) {
      setRailOverrideExpanded((prev) => !prev);
      return;
    }
    setSidebarCollapsedState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const toggleInnerSidebar = useCallback(() => {
    setInnerSidebarOpen((prev) => !prev);
  }, []);

  const toggleDrawer = useCallback(() => {
    if (roomRef.current === "liber") collapseRef.current();
    else setDrawer((prev) => !prev);
  }, []);

  const setDrawerWidth = useCallback((width: number, persist = true) => {
    const clamped = clampDrawerWidth(width);
    setDrawerWidthState(clamped);
    if (!persist) return;
    try {
      window.localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const setViewContext = useCallback((patch: Partial<Omit<ViewContext, "room">>) => {
    setExtraContext((prev) => {
      const next = { ...prev, ...patch };
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
      return next;
    });
  }, []);

  useEffect(() => {
    writeAddress(room === "liber" ? { focus, stream } : null);
  }, [room, focus, stream]);

  // Global keyboard shortcuts: Ctrl+L / Cmd+L toggles Liber; Ctrl+\ / Cmd+\ toggles Sidebar.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "l" && !event.shiftKey) {
        event.preventDefault();
        // Inside the Liber room the conversation is already full size, so the shortcut folds it back into the docked column.
        toggleDrawer();
      } else if (key === "\\" && !event.shiftKey) {
        event.preventDefault();
        if (MULTI_PANE_ROOMS.has(roomRef.current)) toggleInnerSidebar();
        else toggleSidebar();
      } else if (key === "," && !event.shiftKey) {
        event.preventDefault();
        enterRoom("settings");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enterRoom, toggleInnerSidebar, toggleSidebar, toggleDrawer]);

  const changeScenes = (next: Scenes) => {
    setScenes(next);
    writeScenes(next);
  };

  const viewContext: ViewContext = {
    room,
    ...(spaceId ? { spaceId } : {}),
    ...extraContext,
  };

  const effectiveSidebarCollapsed = MULTI_PANE_ROOMS.has(room) ? !railOverrideExpanded : sidebarCollapsed;

  const shell: Shell = {
    room,
    go: goRoom,
    settingsTab,
    openSettings(tab) {
      if (tab) setSettingsTab(tab);
      enterRoom("settings");
    },
    spaceId,
    openSpace(id) {
      setSpaceId(id);
      enterRoom("space");
    },
    closeSpace() {
      setSpaceId(null);
      setExtraContext({});
    },
    trackId,
    openTrack(id) {
      setTrackId(id);
      enterRoom("learn");
    },
    sidebarCollapsed,
    effectiveSidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebar,
    innerSidebarOpen,
    toggleInnerSidebar,
    stream,
    talkIn: setStream,
    openThread(key, jumpTo = null) {
      const next = streamOfKey(key);
      if (next) setStream(next);
      setJump(jumpTo === null ? null : { key, id: jumpTo });
      setFocus(NO_FOCUS);
      setDrawer(false);
      enterRoom("liber");
    },
    jump,
    clearJump() {
      setJump(null);
    },
    focus,
    openPanel(page, job = null, prompt = "") {
      setFocus(focusOf({ ...NO_FOCUS, panel: page, job }, prompt));
      setDrawer(false);
      enterRoom("liber");
    },
    openPanelObject(page, object, id) {
      setFocus(focusOf({ ...NO_FOCUS, panel: page, [object]: id }));
      setDrawer(false);
      enterRoom("liber");
    },
    closePanel() {
      setFocus(NO_FOCUS);
    },
    async startChatWithDraft(value, options) {
      if (!store || typeof store.createThread !== "function") {
        toast("Couldn’t start a chat. Try again.");
        return;
      }
      try {
        const thread = await store.createThread("", options?.spaceId ?? null);
        setTemporary(false);
        setStream(thread.stream);
        setJump(null);
        setFocus(NO_FOCUS);
        setDrawer(false);
        enterRoom("liber");
        setDraftPrefill({
          id: globalThis.crypto.randomUUID(),
          streamKey: thread.key,
          value,
          mode: options?.mode ?? "chat",
          focus: true,
        });
      } catch {
        toast("Couldn’t start a chat. Try again.");
      }
    },
    draftPrefill,
    consumeDraftPrefill(id) {
      setDraftPrefill((prev) => (prev && prev.id === id ? null : prev));
    },
    expandLiber() {
      setDrawer(false);
      enterRoom("liber");
    },
    collapseLiber() {
      collapseRef.current();
    },
    temporary,
    setTemporary,
    temporaryChat,
    drawer,
    setDrawer,
    toggleDrawer,
    drawerWidth,
    setDrawerWidth,
    openLiber(next) {
      if (next) setStream(next);
      setDrawer(roomRef.current !== "liber");
    },
    ask(text) {
      setDrawer(roomRef.current !== "liber");
      setAsked((last) => ({ text, n: (last?.n ?? 0) + 1 }));
    },
    asked,
    takeAsked(taken) {
      setAsked((last) => (last === taken ? null : last));
    },
    viewContext,
    setViewContext,
    spotlight,
    setSpotlight,
    systemAsks,
    openSystem() {
      setSystemAsks((n) => n + 1);
    },
    sceneryFor: (which) => scenes[which] ?? DEFAULT_SCENERY[which],
    setScenery(which, id) {
      if (isSceneryId(id)) changeScenes({ ...scenes, [which]: id });
    },
    setSceneryEverywhere(id) {
      if (isSceneryId(id)) changeScenes(Object.fromEntries(RAIL_ROOMS.map((each) => [each, id])));
    },
  };

  return (
    <ShellContext value={shell}>
      <PanelFocusContext value={{ focus, focusObject }}>{children}</PanelFocusContext>
    </ShellContext>
  );
}

export function useOptionalShell(): Shell | null {
  return use(ShellContext);
}

export function useShell(): Shell {
  const shell = use(ShellContext);
  if (!shell) throw new Error("useShell() must be used inside <LibertyApp>");
  return shell;
}
