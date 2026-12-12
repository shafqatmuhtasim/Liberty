import { browserDevice, useItems, useThreads } from "@liberty/client";
import {
  Card,
  ClockIcon,
  DocIcon,
  FilePdfIcon,
  FolderIcon,
  IconButton,
  JewelTile,
  PlugIcon,
  PulseIcon,
  SearchIcon,
  ShieldIcon,
  SpaceMark,
  TableIcon,
  ToneTag,
  WandIcon,
  XIcon,
  cn,
} from "@liberty/ds";
import type { JewelTone, Tone } from "@liberty/ds";
import { useEffect, useId, useMemo, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { listArtifacts } from "./artifacts/api";
import type { ArtifactSummaryWire } from "./artifacts/model";
import { threadName } from "./conversation-model";
import { spaceHue, spaceIcon } from "./space-look";
import { CONNECTOR_NAME, useSystemStatus } from "./system";

export type MentionRefKind = "space" | "artifact" | "thread" | "connector";

/** Structured reference attached via @ mention (never prepended into prompt text). */
export interface MentionRef {
  readonly kind: MentionRefKind;
  readonly id: string;
  readonly label: string;
  readonly tone: Tone;
}

/** Explicitly selected /skill attached to the current composer draft. */
export interface SelectedSkill {
  readonly id: string;
  readonly title: string;
  readonly slug?: string;
}

interface SkillWire {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly description?: string;
  readonly enabled?: boolean;
  readonly state?: string;
  readonly status?: string;
  readonly trust?: string;
}

interface MenuOption {
  readonly id: string;
  readonly kind: "command" | "skill" | "ref";
  readonly name: string;
  readonly description: string;
  readonly tone: Tone;
  readonly jewel: JewelTone;
  readonly icon: ReactNode;
  readonly commandText?: string;
  readonly skill?: SelectedSkill;
  readonly ref?: MentionRef;
}

const SLASH_COMMANDS: readonly { readonly cmd: string; readonly label: string; readonly description: string; readonly tone: Tone; readonly jewel: JewelTone; readonly icon: ReactNode }[] = [
  { cmd: "/research ", label: "/research", description: "Deep web research and cited brief", tone: "teal", jewel: "teal", icon: <SearchIcon filled /> },
  { cmd: "/artifact ", label: "/artifact", description: "Create a doc, sheet, PDF, or slides", tone: "blue", jewel: "blue", icon: <DocIcon filled /> },
  { cmd: "/reminder ", label: "/reminder", description: "Schedule a one-off or recurring reminder", tone: "amber", jewel: "amber", icon: <ClockIcon filled /> },
  { cmd: "/responsibility ", label: "/responsibility", description: "Set up ongoing monitoring and briefings", tone: "terra", jewel: "terra", icon: <ShieldIcon filled /> },
  { cmd: "/pipeline", label: "/pipeline", description: "Review sales pipeline and follow-ups", tone: "violet", jewel: "violet", icon: <PulseIcon filled /> },
];

const TEXT_TONE: Readonly<Record<Tone, string>> = {
  neutral: "text-ink",
  blue: "text-tone-blue-fg",
  violet: "text-tone-violet-fg",
  pink: "text-tone-pink-fg",
  teal: "text-tone-teal-fg",
  amber: "text-tone-amber-fg",
  terra: "text-tone-terra-fg",
  emerald: "text-tone-emerald-fg",
  red: "text-tone-red-fg",
};

function artifactAppearance(kind: string): { readonly tone: Tone; readonly jewel: JewelTone; readonly icon: ReactNode; readonly label: string } {
  switch (kind) {
    case "sheet":
    case "spreadsheet":
    case "csv":
      return { tone: "emerald", jewel: "emerald", icon: <TableIcon filled />, label: "Sheet" };
    case "pdf":
      return { tone: "red", jewel: "red", icon: <FilePdfIcon filled />, label: "PDF" };
    case "html":
    case "slides":
    case "deck":
      return { tone: "violet", jewel: "violet", icon: <FolderIcon filled />, label: "Page" };
    default:
      return { tone: "blue", jewel: "blue", icon: <DocIcon filled />, label: "Doc" };
  }
}

/** Detects an active trailing `/query` or `@query` trigger at the end of the draft. */
export function detectTrigger(draft: string): { readonly mode: "/" | "@"; readonly query: string; readonly start: number } | null {
  const match = /(?:^|\s)([/@])([^\s/@]*)$/.exec(draft);
  if (!match) return null;
  const symbol = match[1] as "/" | "@";
  const query = match[2] ?? "";
  const start = match.index + match[0].indexOf(symbol);
  return { mode: symbol, query, start };
}

/** Fetches enabled, trusted skills once while the slash menu is opened. */
function useMenuSkills(active: boolean): readonly SkillWire[] {
  const [skills, setSkills] = useState<readonly SkillWire[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!active || loaded) return;
    let live = true;
    fetch("/api/v1/skills", {
      headers: { "x-liberty-device": browserDevice(), accept: "application/json" },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!live) return;
        const raw = data && typeof data === "object" && Array.isArray((data as { skills?: unknown }).skills)
          ? ((data as { skills: SkillWire[] }).skills)
          : [];
        const usable = raw.filter((s) => {
          if (s.enabled === false) return false;
          if (s.state === "disabled" || s.state === "quarantined" || s.state === "unreviewed") return false;
          if (s.status === "disabled" || s.status === "pending_review") return false;
          if (s.trust === "unreviewed" || s.trust === "blocked") return false;
          return true;
        });
        setSkills(usable);
        setLoaded(true);
      })
      .catch(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [active, loaded]);

  return skills;
}

/** Fetches live artifacts once while the @ mention menu is opened. */
function useMenuArtifacts(active: boolean): readonly ArtifactSummaryWire[] {
  const [items, setItems] = useState<readonly ArtifactSummaryWire[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!active || loaded) return;
    let live = true;
    void listArtifacts({ state: "live" }).then((out) => {
      if (!live) return;
      if (out.ok) setItems(out.value.items.slice(0, 12));
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [active, loaded]);

  return items;
}

export interface ComposerMentionsState {
  readonly menuOpen: boolean;
  readonly mode: "/" | "@" | null;
  readonly activeOptionId: string | undefined;
  readonly refs: readonly MentionRef[];
  readonly skill: SelectedSkill | null;
  openMenu(mode: "/" | "@"): void;
  closeMenu(): void;
  removeRef(kind: MentionRefKind, id: string): void;
  clearSkill(): void;
  takeSelection(): { readonly refs: readonly MentionRef[]; readonly skill: SelectedSkill | null };
  onTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void;
  readonly menuElement: ReactNode;
  readonly tokenElements: ReactNode;
}

/**
 * Coordinates the Ref 3 floating `/` Skills & Commands and `@` Mentions popup above the composer,
 * inline pastel token chips, and full keyboard navigation (Up/Down/Enter/Tab/Escape + aria-activedescendant).
 */
export function useComposerMentions(draft: string, setDraft: (next: string) => void): ComposerMentionsState {
  const listboxId = useId();
  const [manualMode, setManualMode] = useState<"/" | "@" | null>(null);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [refs, setRefs] = useState<readonly MentionRef[]>([]);
  const [skill, setSkill] = useState<SelectedSkill | null>(null);

  const detected = useMemo(() => detectTrigger(draft), [draft]);
  const triggerSuppressed = detected !== null && dismissedAt === draft;
  const mode: "/" | "@" | null = manualMode ?? (triggerSuppressed ? null : detected?.mode ?? null);
  const query = (manualMode ? "" : detected?.query ?? "").trim().toLowerCase();

  const spaces = useItems("space");
  const threads = useThreads();
  const system = useSystemStatus();
  const skills = useMenuSkills(mode === "/");
  const artifacts = useMenuArtifacts(mode === "@");

  const options = useMemo<readonly MenuOption[]>(() => {
    if (mode === "/") {
      const skillOpts: MenuOption[] = skills.map((s) => ({
        id: `skill:${s.id}`,
        kind: "skill",
        name: `/${s.title}`,
        description: s.summary ?? s.description ?? "Saved Liber skill",
        tone: "pink",
        jewel: "pink",
        icon: <WandIcon filled />,
        skill: { id: s.id, title: s.title },
      }));
      const cmdOpts: MenuOption[] = SLASH_COMMANDS.map((c) => ({
        id: `cmd:${c.label}`,
        kind: "command",
        name: c.label,
        description: c.description,
        tone: c.tone,
        jewel: c.jewel,
        icon: c.icon,
        commandText: c.cmd,
      }));
      const all = [...skillOpts, ...cmdOpts];
      return query ? all.filter((o) => o.name.toLowerCase().includes(query) || o.description.toLowerCase().includes(query)) : all;
    }
    if (mode === "@") {
      const spaceOpts: MenuOption[] = spaces.map((s) => ({
        id: `space:${s.id}`,
        kind: "ref",
        name: s.fields.name,
        description: "Space",
        tone: "blue",
        jewel: "blue",
        icon: <SpaceMark name={s.fields.name} icon={spaceIcon(s)} hue={spaceHue(s)} size="xs" />,
        ref: { kind: "space", id: s.id, label: s.fields.name, tone: "blue" },
      }));
      const artifactOpts: MenuOption[] = artifacts.map((a) => {
        const look = artifactAppearance(a.kind);
        return {
          id: `artifact:${a.id}`,
          kind: "ref",
          name: a.title,
          description: look.label,
          tone: look.tone,
          jewel: look.jewel,
          icon: look.icon,
          ref: { kind: "artifact", id: a.id, label: a.title, tone: look.tone },
        };
      });
      const threadOpts: MenuOption[] = threads
        .filter((t) => t.kind !== "main" && !t.archived)
        .slice(0, 6)
        .map((t) => {
          const title = threadName(t);
          return {
            id: `thread:${t.key}`,
            kind: "ref",
            name: title,
            description: "Thread",
            tone: "terra",
            jewel: "terra",
            icon: <DocIcon filled />,
            ref: { kind: "thread", id: t.key, label: title, tone: "terra" },
          };
        });
      // Only show actually connected live connectors — never leak disconnected ones.
      const connectorOpts: MenuOption[] = (system?.connectors ?? [])
        .filter((c) => c.mode === "live")
        .map((c) => {
          const title = CONNECTOR_NAME[c.id] ?? c.id;
          return {
            id: `connector:${c.id}`,
            kind: "ref",
            name: title,
            description: "Connected source",
            tone: "teal",
            jewel: "teal",
            icon: <PlugIcon filled />,
            ref: { kind: "connector", id: c.id, label: title, tone: "teal" },
          };
        });
      const all = [...spaceOpts, ...artifactOpts, ...connectorOpts, ...threadOpts];
      return query ? all.filter((o) => o.name.toLowerCase().includes(query) || o.description.toLowerCase().includes(query)) : all.slice(0, 10);
    }
    return [];
  }, [mode, query, skills, spaces, artifacts, threads, system]);

  const safeIndex = options.length > 0 ? Math.min(cursor, options.length - 1) : 0;
  const menuOpen = mode !== null;

  const stripTrigger = (source: string): string => {
    if (!detected) return source;
    return `${source.slice(0, detected.start)}${source.slice(detected.start + 1 + detected.query.length)}`.replace(/\s{2,}/g, " ");
  };

  const pick = (option: MenuOption) => {
    if (option.kind === "command" && option.commandText) {
      const base = detected ? draft.slice(0, detected.start) : draft;
      setDraft(`${base}${option.commandText}`);
    } else if (option.kind === "skill" && option.skill) {
      setSkill(option.skill);
      setDraft(stripTrigger(draft).trimStart());
    } else if (option.kind === "ref" && option.ref) {
      const chosen = option.ref;
      setRefs((prev) => (prev.some((r) => r.kind === chosen.kind && r.id === chosen.id) || prev.length >= 8 ? prev : [...prev, chosen]));
      setDraft(stripTrigger(draft));
    }
    setManualMode(null);
    setDismissedAt(null);
    setCursor(0);
  };

  const closeMenu = () => {
    setManualMode(null);
    if (detected) setDismissedAt(draft);
  };

  const openMenu = (nextMode: "/" | "@") => {
    setDismissedAt(null);
    setCursor(0);
    setManualMode((prev) => (prev === nextMode ? null : nextMode));
  };

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!menuOpen || options.length === 0) {
      if (menuOpen && event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((prev) => (prev + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      const chosen = options[safeIndex];
      if (chosen) {
        event.preventDefault();
        pick(chosen);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    }
  };

  const activeOption = options[safeIndex];
  const activeOptionId = menuOpen && activeOption ? `${listboxId}-${activeOption.id}` : undefined;

  const menuElement = menuOpen ? (
    <Card variant="floating" padding="sm">
      <div className="max-h-72 overflow-y-auto scrollbar-quiet">
        <div className="flex items-center justify-between px-2.5 pt-1 pb-1.5">
          <p className="text-caption text-ink-3">{mode === "/" ? "Skills & commands" : "Mention context"}</p>
          <IconButton label="Close menu" icon={<XIcon size={13} />} shape="square" className="size-6" onClick={closeMenu} />
        </div>
        {options.length === 0 ? (
          <p className="px-2.5 py-2 text-caption text-ink-3">
            {mode === "/" ? "No matching commands or skills." : "No matching spaces, docs, threads, or connected sources."}
          </p>
        ) : (
          <div role="listbox" id={listboxId} aria-label={mode === "/" ? "Skills and commands" : "Mention context"} className="flex flex-col gap-0.5">
            {options.map((option, index) => {
              const highlighted = index === safeIndex;
              const isSpace = option.ref?.kind === "space";
              return (
                <div
                  key={option.id}
                  id={`${listboxId}-${option.id}`}
                  role="option"
                  aria-selected={highlighted}
                  tabIndex={-1}
                  onMouseEnter={() => {
                    setCursor(index);
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(option);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 rounded-row px-2.5 py-2 text-label select-none",
                    highlighted ? "bg-sunken-active" : "hover-fine:bg-sunken",
                  )}
                >
                  {isSpace ? (
                    option.icon
                  ) : (
                    <JewelTile tone={option.jewel} size="xs" shape="circle">
                      {option.icon}
                    </JewelTile>
                  )}
                  <span className={cn("shrink-0", TEXT_TONE[option.tone])}>{option.name}</span>
                  <span className="min-w-0 flex-1 truncate text-caption text-ink-3">{option.description}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  ) : null;

  const hasTokens = skill !== null || refs.length > 0;
  const tokenElements = hasTokens ? (
    <>
      {skill ? (
        <span className="inline-flex items-center gap-0.5">
          <ToneTag tone="pink" size="sm">
            /{skill.title}
          </ToneTag>
          <IconButton
            label={`Remove skill ${skill.title}`}
            icon={<XIcon size={11} />}
            shape="square"
            className="size-5"
            onClick={() => {
              setSkill(null);
            }}
          />
        </span>
      ) : null}
      {refs.map((ref) => (
        <span key={`${ref.kind}:${ref.id}`} className="inline-flex items-center gap-0.5">
          <ToneTag tone={ref.tone} size="sm">
            @{ref.label}
          </ToneTag>
          <IconButton
            label={`Remove mention ${ref.label}`}
            icon={<XIcon size={11} />}
            shape="square"
            className="size-5"
            onClick={() => {
              setRefs((prev) => prev.filter((item) => !(item.kind === ref.kind && item.id === ref.id)));
            }}
          />
        </span>
      ))}
    </>
  ) : null;

  return {
    menuOpen,
    mode,
    activeOptionId,
    refs,
    skill,
    openMenu,
    closeMenu,
    removeRef(kind, id) {
      setRefs((prev) => prev.filter((item) => !(item.kind === kind && item.id === id)));
    },
    clearSkill() {
      setSkill(null);
    },
    takeSelection() {
      const taken = { refs, skill };
      setRefs([]);
      setSkill(null);
      setManualMode(null);
      setDismissedAt(null);
      return taken;
    },
    onTextareaKeyDown,
    menuElement,
    tokenElements,
  };
}
