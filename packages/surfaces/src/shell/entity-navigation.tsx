import { useLiberty } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import type { ChatRef, Item, ItemId, KindName, SpaceId, ThreadSummary } from "@liberty/domain";
import {
  ChartColumnIcon,
  ChatIcon,
  CodeIcon,
  DocIcon,
  EntityLink,
  FilePdfIcon,
  FolderIcon,
  GlobeIcon,
  IconScale,
  LayersIcon,
  LearnIcon,
  PulseIcon,
  SpaceMark,
  SparkIcon,
  TableIcon,
  WandIcon,
  cn,
} from "@liberty/ds";
import type { EntityLinkVariant, FileTileTone } from "@liberty/ds";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { ComposerToken } from "./chat-draft";
import { useOptionalShell } from "./context";
import type { Shell } from "./context";
import { threadName } from "./conversation-model";
import { sourceLook } from "./signals";
import { spaceHue, spaceIcon } from "./space-look";
import { useOptionalSplit } from "./split-context";
import type { SplitController } from "./split-context";
import type { SplitTarget } from "./split-model";
import { CONNECTOR_NAME } from "./system";

export interface ArtifactBadgeAppearance {
  readonly label: string;
  readonly tone: FileTileTone;
  readonly badgeClass: string;
  readonly icon: ReactNode;
}

interface ArtifactMeta {
  readonly label: string;
  readonly tone: FileTileTone;
  readonly badgeClass: string;
  readonly renderIcon: () => ReactNode;
}

const DOC_META: ArtifactMeta = {
  label: "Doc",
  tone: "blue",
  badgeClass: "bg-file-doc text-ink-photo",
  renderIcon: () => <DocIcon />,
};
const SHEET_META: ArtifactMeta = {
  label: "Sheet",
  tone: "emerald",
  badgeClass: "bg-file-sheet text-ink-photo",
  renderIcon: () => <TableIcon />,
};
const TABLE_META: ArtifactMeta = {
  label: "Table",
  tone: "emerald",
  badgeClass: "bg-file-sheet text-ink-photo",
  renderIcon: () => <TableIcon />,
};
const CHART_META: ArtifactMeta = {
  label: "Chart",
  tone: "violet",
  badgeClass: "bg-file-violet text-ink-photo",
  renderIcon: () => <ChartColumnIcon />,
};
const SLIDES_META: ArtifactMeta = {
  label: "Slides",
  tone: "violet",
  badgeClass: "bg-file-violet text-ink-photo",
  renderIcon: () => <LayersIcon />,
};
const PROTOTYPE_META: ArtifactMeta = {
  label: "Prototype",
  tone: "violet",
  badgeClass: "bg-file-violet text-ink-photo",
  renderIcon: () => <CodeIcon />,
};
const PAGE_META: ArtifactMeta = {
  label: "Page",
  tone: "violet",
  badgeClass: "bg-file-violet text-ink-photo",
  renderIcon: () => <FolderIcon />,
};
const PDF_META: ArtifactMeta = {
  label: "PDF",
  tone: "neutral",
  badgeClass: "bg-ink-2 text-ink-inverse",
  renderIcon: () => <FilePdfIcon />,
};

const ARTIFACT_META: Readonly<Record<string, ArtifactMeta>> = {
  document: DOC_META,
  doc: DOC_META,
  sheet: SHEET_META,
  spreadsheet: SHEET_META,
  csv: SHEET_META,
  table: TABLE_META,
  chart: CHART_META,
  slides: SLIDES_META,
  deck: SLIDES_META,
  prototype: PROTOTYPE_META,
  html: PAGE_META,
  pdf: PDF_META,
};

/** Consistent micro appearance for an artifact kind shared across composer mentions, entity links, and file tiles. */
export function artifactBadgeAppearance(kind: string): ArtifactBadgeAppearance {
  const meta = ARTIFACT_META[kind.trim().toLowerCase()] ?? DOC_META;
  return {
    label: meta.label,
    tone: meta.tone,
    badgeClass: meta.badgeClass,
    icon: meta.renderIcon(),
  };
}

/** Colored 16x18 micro file-type badge aligned with DS `FileTile` footers. */
export function ArtifactMiniBadge({ kind, muted = false }: { readonly kind: string; readonly muted?: boolean }) {
  const look = artifactBadgeAppearance(kind);
  return (
    <span aria-hidden="true" className={cn("grid h-4.5 w-4 shrink-0 place-items-center rounded-micro", muted ? "bg-sunken text-ink-3" : look.badgeClass)}>
      <IconScale size={11}>{look.icon}</IconScale>
    </span>
  );
}

const subscribeNoop = () => () => undefined;

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

function useOptionalItem<K extends KindName>(id: ItemId<K> | null): Item<K> | undefined {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && id && typeof store.get === "function" ? store.get(id) : undefined),
    () => (store && id && typeof store.get === "function" ? store.get(id) : undefined),
  );
}

function useOptionalThread(key: string | null): ThreadSummary | undefined {
  const store = useOptionalLiberty();
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && key && typeof store.thread === "function" ? store.thread(key) : undefined),
    () => (store && key && typeof store.thread === "function" ? store.thread(key) : undefined),
  );
}

export type EntityReferenceSubject =
  | SplitTarget
  | { readonly kind: "thread"; readonly id: string }
  | { readonly kind: "connector"; readonly id: string };

export interface EntityReferenceProps {
  readonly target: EntityReferenceSubject;
  readonly label?: string;
  readonly artifactKind?: string;
  readonly variant?: EntityLinkVariant;
  readonly onActivate?: () => void;
  readonly icon?: ReactNode;
  readonly className?: string;
}

const FALLBACK_LABELS: Readonly<Record<EntityReferenceSubject["kind"], string>> = {
  artifact: "Document",
  browser: "Browser",
  job: "Background job",
  run: "Run trace",
  space: "Space",
  track: "Learning track",
  skill: "Skill",
  thread: "Chat",
  connector: "Connector",
};

function normalizeThreadKey(id: string): string {
  if (id === "companion" || id.startsWith("space:") || id.startsWith("thread:")) return id;
  return `thread:${id}`;
}

function resolveLabel(
  target: EntityReferenceSubject,
  provided: string | undefined,
  space: Item<"space"> | undefined,
  track: Item<"skill_track"> | undefined,
  thread: ThreadSummary | undefined,
): string {
  if (space?.kind === "space" && space.lifecycle === "live") return space.fields.name;
  if (track?.kind === "skill_track" && track.lifecycle === "live") return track.fields.goal;
  if (thread) return threadName(thread);
  const trimmed = provided?.trim();
  if (trimmed) return trimmed;
  if (target.kind === "connector") return CONNECTOR_NAME[target.id] ?? sourceLook(target.id).name;
  return FALLBACK_LABELS[target.kind];
}

function ConnectorGlyph({ id }: { readonly id: string }) {
  const Glyph = sourceLook(id).icon;
  return <Glyph />;
}

function resolveEntityIcon(
  target: EntityReferenceSubject,
  label: string,
  artifactKind: string | undefined,
  muted: boolean,
  space: Item<"space"> | undefined,
): ReactNode {
  if (target.kind === "space") {
    return <SpaceMark name={label} icon={spaceIcon(space)} {...(muted ? {} : { hue: spaceHue(space) })} size="xs" />;
  }
  if (target.kind === "artifact") {
    return <ArtifactMiniBadge kind={artifactKind ?? "document"} muted={muted} />;
  }
  if (target.kind === "connector") {
    return <ConnectorGlyph id={target.id} />;
  }
  const STATIC_ICON: Readonly<Record<"browser" | "thread" | "skill" | "job" | "run" | "track", ReactNode>> = {
    browser: <GlobeIcon />,
    thread: <ChatIcon />,
    skill: <WandIcon />,
    job: <PulseIcon />,
    run: <SparkIcon />,
    track: <LearnIcon />,
  };
  return STATIC_ICON[target.kind];
}

function activateTarget(
  target: EntityReferenceSubject,
  label: string,
  split: SplitController,
  shell: Shell | null,
  onActivate?: () => void,
): void {
  if (onActivate) {
    onActivate();
    return;
  }
  if (target.kind === "thread") {
    shell?.openThread(normalizeThreadKey(target.id));
    return;
  }
  if (target.kind === "connector") {
    shell?.openSettings("connectors");
    return;
  }
  split.openSplitTab(target, label);
}

const isArchivedItem = (item: { readonly lifecycle: "live" | "archived" } | undefined): boolean =>
  item !== undefined && item.lifecycle !== "live";

/**
 * Shared inline entity reference with its live Space mesh tile, colored mini artifact badge,
 * connector brand mark, or icon. Clicking opens Split View (or thread/connectors for non-split refs).
 */
export function EntityReference({ target, label, artifactKind, variant = "link", onActivate, icon, className }: EntityReferenceProps) {
  const split = useOptionalSplit();
  const shell = useOptionalShell();
  const space = useOptionalItem<"space">(target.kind === "space" ? target.id : null);
  const track = useOptionalItem<"skill_track">(target.kind === "track" ? target.id : null);
  const thread = useOptionalThread(target.kind === "thread" ? normalizeThreadKey(target.id) : null);

  const archived = isArchivedItem(space) || isArchivedItem(track);
  const resolvedVariant: EntityLinkVariant = archived && variant === "link" ? "unavailable" : variant;
  const resolvedLabel = resolveLabel(target, label, space, track, thread);
  const resolvedIcon = icon ?? resolveEntityIcon(target, resolvedLabel, artifactKind, resolvedVariant === "unavailable", space);

  return (
    <EntityLink
      icon={resolvedIcon}
      label={resolvedLabel}
      variant={resolvedVariant}
      {...(resolvedVariant === "link" ? { onActivate: () => activateTarget(target, resolvedLabel, split, shell, onActivate) } : {})}
      {...(className ? { className } : {})}
    />
  );
}

function subjectFromRef(ref: ChatRef): EntityReferenceSubject {
  switch (ref.kind) {
    case "space":
      return { kind: "space", id: ref.id as SpaceId };
    case "artifact":
      return { kind: "artifact", id: ref.id };
    case "thread":
      return { kind: "thread", id: ref.id };
    case "connector":
      return { kind: "connector", id: ref.id };
  }
}

export interface InlineEntityTokenProps {
  readonly token: ComposerToken;
  readonly variant?: EntityLinkVariant;
  readonly artifactKind?: string;
  readonly onActivate?: () => void;
  readonly className?: string;
}

/** Renders a `ComposerToken` cleanly inside `InlineEditor` (`variant="editor"`) or persisted messages (`variant="link"` / `"unavailable"`). */
export function InlineEntityToken({ token, variant = "editor", artifactKind, onActivate, className }: InlineEntityTokenProps) {
  const target: EntityReferenceSubject =
    token.kind === "skill" ? { kind: "skill", id: token.id, source: "installed" } : subjectFromRef(token.ref);
  const label = token.kind === "skill" ? token.label : token.ref.label;
  return (
    <EntityReference
      target={target}
      label={label}
      variant={variant}
      {...(artifactKind ? { artifactKind } : {})}
      {...(onActivate ? { onActivate } : {})}
      {...(className ? { className } : {})}
    />
  );
}
