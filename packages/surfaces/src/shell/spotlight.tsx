import { useItems, useLiberty } from "@liberty/client";
import { CommandBar } from "@liberty/ds";
import type { CommandGroup, CommandItem } from "@liberty/ds";
import { create } from "@liberty/domain";
import { useEffect, useState } from "react";
import { useCommit } from "./actions";
import { RAIL_ROOMS, ROOM_NAME, useShell } from "./context";
import { GET_TO_KNOW_ME } from "./get-to-know";
import { syncConnectors } from "./system";

const ROOM_WORDS: Readonly<Record<(typeof RAIL_ROOMS)[number], readonly string[]>> = {
  today: ["tasks", "priorities", "habits", "home"],
  space: ["projects", "workbench"],
  learn: ["drill", "skills", "study"],
  inbox: ["mirror", "mail", "cards", "signals"],
  lockdown: ["focus", "lock", "guard"],
};

/** Ctrl K or Cmd K opens it, from anywhere; pressed again while it is open it stays open. */
function useSpotlightKey(open: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
}

/** The words in the bar's field, so capture can offer to use them. The bar keeps its own field, so this listens to it. */
function useSpotlightQuery(open: boolean): string {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) return;
    const onInput = (event: Event) => {
      const field = event.target;
      if (field instanceof HTMLInputElement && field.closest("[cmdk-root]")) setQuery(field.value);
    };
    document.addEventListener("input", onInput, true);
    return () => {
      document.removeEventListener("input", onInput, true);
      setQuery("");
    };
  }, [open]);
  return query.trim();
}

/** Search, jump and capture: rooms, spaces, quick actions, and anything typed becomes a task or a question for Liber. */
export function Spotlight() {
  const shell = useShell();
  const { room, spaceId, spotlight, setSpotlight, go, openSpace, ask, drawer, setDrawer, toggleSidebar, sidebarCollapsed, openSettings, openSystem } = shell;
  const store = useLiberty();
  const commit = useCommit();
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const query = useSpotlightQuery(spotlight);
  const here = room === "space" && spaceId !== null ? spaces.find((space) => space.id === spaceId) : undefined;

  useSpotlightKey(() => {
    setSpotlight(true);
  });

  const capture: CommandItem[] =
    query === ""
      ? []
      : [
          {
            label: `Add task: ${query}`,
            keywords: ["capture", "todo"],
            onSelect: () => {
              void commit(
                here ? `Added “${query}” to ${here.fields.name}` : `Added “${query}”`,
                create("task", here?.id ?? null, { title: query, state: "todo", size: "normal", due: null, parent: null }),
              );
            },
          },
          {
            label: `Ask Liber: ${query}`,
            keywords: ["chat", "liber"],
            onSelect: () => {
              ask(query);
            },
          },
        ];

  const groups: CommandGroup[] = [
    ...(capture.length > 0 ? [{ heading: "Quick capture", items: capture }] : []),
    {
      heading: "Go to room",
      items: [
        { label: "Liber", keywords: ["chat", "threads", "assistant"], current: room === "liber", onSelect: () => shell.openLiber() },
        ...RAIL_ROOMS.map((id) => ({
        label: ROOM_NAME[id],
        keywords: ROOM_WORDS[id],
        current: room === id && (id !== "space" || spaceId === null),
        onSelect: () => {
          go(id);
        },
        })),
      ],
    },
    ...(spaces.length > 0
      ? [
          {
            heading: "Spaces",
            items: spaces.map((space) => ({
              label: space.fields.name,
              keywords: ["space"],
              current: room === "space" && spaceId === space.id,
              onSelect: () => {
                openSpace(space.id);
              },
            })),
          },
        ]
      : []),
    {
      heading: "App",
      items: [
        {
          label: drawer ? "Hide Liber" : "Show Liber",
          keywords: ["drawer", "companion", "chat", "toggle", "panel"],
          hint: "Ctrl L",
          onSelect: () => {
            setDrawer(!drawer);
          },
        },
        {
          label: sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar",
          keywords: ["sidebar", "rail", "navigation", "fold", "toggle"],
          hint: "Ctrl \\",
          onSelect: toggleSidebar,
        },
        {
          label: "Open settings",
          keywords: ["preferences", "ai", "brain", "provider", "model", "api key", "shortcuts"],
          hint: "Ctrl ,",
          current: room === "settings",
          onSelect: () => {
            openSettings();
          },
        },
        {
          label: "Models & providers",
          keywords: ["ai", "model", "backend", "anthropic", "claude", "gemini", "openai", "ollama", "agy", "api key", "settings"],
          onSelect: () => {
            openSettings("brain");
          },
        },
        {
          label: "Liber persona",
          keywords: ["persona", "tone", "voice", "rules", "prompt", "personality", "settings"],
          onSelect: () => {
            openSettings("persona");
          },
        },
        {
          label: "Memories",
          keywords: ["memory", "memories", "remember", "facts", "settings"],
          onSelect: () => {
            openSettings("memories");
          },
        },
      ],
    },
    {
      heading: "Actions",
      items: [
        {
          label: "Get to know me",
          keywords: ["interview", "about me", "profile", "memory", "onboarding", "talk", "yap"],
          onSelect: () => {
            ask(GET_TO_KNOW_ME);
          },
        },
        {
          label: "Sync connectors",
          keywords: ["github", "gmail", "discord", "calendar", "zitemaker", "mirror", "refresh"],
          onSelect: () => {
            void syncConnectors(store);
          },
        },
        {
          label: "Start next drill",
          keywords: ["learn", "practice", "study"],
          onSelect: () => {
            go("learn");
          },
        },
        {
          label: "System status",
          keywords: ["settings", "status", "agents", "guard", "backend"],
          onSelect: openSystem,
        },
      ],
    },
  ];

  return (
    <CommandBar
      label="Search Liberty"
      placeholder="Search rooms, Spaces, or add a task…"
      emptyText="No matches."
      groups={groups}
      open={spotlight}
      onOpenChange={setSpotlight}
      hotkeys={false}
    />
  );
}
