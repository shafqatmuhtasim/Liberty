import { displayGrid, parseChart, parseCsv, parseSheet, parseSlides } from "@liberty/domain";
import { DocIcon, FileTile } from "@liberty/ds";
import type { FileTileTone } from "@liberty/ds";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getArtifact } from "../artifacts/api";
import type { ArtifactWire } from "../artifacts/model";
import { artifactBadgeAppearance } from "../entity-navigation";
import { useOptionalSplit } from "../split-context";
import { WidgetGrid } from "./widget-grid";

export interface FilePreviewModel {
  readonly id: string;
  readonly title: string;
  readonly kindLabel: string;
  readonly kindTone: FileTileTone;
  readonly icon: ReactNode;
  readonly previewHeading?: string;
  readonly previewLines?: readonly string[];
  readonly previewGrid?: readonly (readonly string[])[];
}

export type ArtifactCacheEntry =
  | { readonly status: "ready"; readonly artifact: ArtifactWire }
  | { readonly status: "unavailable" };

const cache = new Map<string, ArtifactCacheEntry>();
const inflight = new Map<string, Promise<ArtifactCacheEntry>>();

/** Seeds or clears the artifact preview cache (for deterministic unit tests). */
export function setArtifactPreviewCache(id: string | null, entry?: ArtifactCacheEntry): void {
  if (id === null) {
    cache.clear();
    return;
  }
  if (entry) cache.set(id, entry);
  else cache.delete(id);
}

function stripMarkdownText(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractDocumentPreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewLines"> {
  const lines = artifact.body.replace(/\r\n?/g, "\n").split("\n");
  let heading = artifact.title;
  const excerptLines: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const h = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (h?.[1] && heading === artifact.title) {
      heading = stripMarkdownText(h[1]) || artifact.title;
      continue;
    }
    const clean = stripMarkdownText(trimmed);
    if (!clean) continue;
    excerptLines.push(clean);
    if (excerptLines.length >= 4) break;
  }

  return {
    previewHeading: heading,
    previewLines: excerptLines.length > 0 ? excerptLines : ["Empty document"],
  };
}

function takeGridPreview(rows: readonly (readonly string[])[]): readonly (readonly string[])[] {
  return rows
    .filter((row) => row.some((cell) => cell.trim() !== ""))
    .slice(0, 4)
    .map((row) => [row[0] ?? "", row[1] ?? "", row[2] ?? ""]);
}

function extractTablePreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewGrid" | "kindLabel"> {
  const rows = parseCsv(artifact.body).filter((row) => row.some((cell) => cell.trim() !== ""));
  const dataCount = Math.max(0, rows.length - 1);
  return {
    kindLabel: dataCount > 0 ? `Table, ${String(dataCount)} ${dataCount === 1 ? "row" : "rows"}` : "Table",
    previewHeading: artifact.title,
    previewGrid: takeGridPreview(rows),
  };
}

function extractSheetPreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewGrid" | "previewLines" | "kindLabel"> {
  const parsed = parseSheet(artifact.body);
  if ("error" in parsed) {
    return { kindLabel: "Sheet", previewHeading: artifact.title, previewLines: ["Spreadsheet preview unavailable."] };
  }
  const grid = displayGrid(parsed.sheet).filter((row) => row.some((cell) => cell.trim() !== ""));
  const dataCount = Math.max(0, grid.length - 1);
  return {
    kindLabel: dataCount > 0 ? `Sheet, ${String(dataCount)} ${dataCount === 1 ? "row" : "rows"}` : "Sheet",
    previewHeading: artifact.title,
    previewGrid: takeGridPreview(grid),
  };
}

function extractChartPreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewLines"> {
  const parsed = parseChart(artifact.body);
  if ("error" in parsed) {
    return { previewHeading: artifact.title, previewLines: ["Chart summary unavailable."] };
  }
  const { chart } = parsed;
  const seriesNames = chart.series.map((s) => s.name).filter(Boolean).slice(0, 2);
  return {
    previewHeading: chart.title || artifact.title,
    previewLines: [`${chart.type} chart · ${String(chart.categories.length)} categories`, ...seriesNames],
  };
}

function extractSlidesPreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewLines"> {
  const slides = parseSlides(artifact.body);
  const countLine = `${String(slides.length)} ${slides.length === 1 ? "slide" : "slides"}`;
  const slideExcerpts = slides.slice(0, 2).map((slide) => {
    const firstLine = slide.markdown.split("\n").find((l) => l.trim() !== "") ?? "";
    return stripMarkdownText(firstLine);
  }).filter(Boolean);
  return { previewHeading: artifact.title, previewLines: [countLine, ...slideExcerpts] };
}

function extractPrototypePreview(artifact: ArtifactWire): Pick<FilePreviewModel, "previewHeading" | "previewLines"> {
  const lines = artifact.body.replace(/\r\n?/g, "\n").split("\n").length;
  return {
    previewHeading: artifact.title,
    previewLines: ["Interactive HTML preview", `${String(lines)} lines · sandboxed`],
  };
}

/**
 * Pure safe preview extractor for `ArtifactWire`. Never parses or executes HTML/script payloads.
 */
export function extractFilePreview(artifact: ArtifactWire): FilePreviewModel {
  const look = artifactBadgeAppearance(artifact.kind);
  const base = {
    id: artifact.id,
    title: artifact.title,
    kindLabel: look.label,
    kindTone: look.tone,
    icon: look.icon,
  };

  switch (artifact.kind) {
    case "document":
      return { ...base, ...extractDocumentPreview(artifact) };
    case "table":
      return { ...base, ...extractTablePreview(artifact) };
    case "sheet":
      return { ...base, ...extractSheetPreview(artifact) };
    case "chart":
      return { ...base, ...extractChartPreview(artifact) };
    case "slides":
      return { ...base, ...extractSlidesPreview(artifact) };
    case "prototype":
      return { ...base, ...extractPrototypePreview(artifact) };
  }
}

async function fetchArtifactEntry(id: string): Promise<ArtifactCacheEntry> {
  const cached = cache.get(id);
  if (cached) return cached;
  let pending = inflight.get(id);
  if (!pending) {
    pending = getArtifact(id)
      .then((res): ArtifactCacheEntry => {
        const entry: ArtifactCacheEntry = res.ok && res.value.artifact.lifecycle === "live"
          ? { status: "ready", artifact: res.value.artifact }
          : { status: "unavailable" };
        cache.set(id, entry);
        return entry;
      })
      .catch((): ArtifactCacheEntry => ({ status: "unavailable" }))
      .finally(() => {
        inflight.delete(id);
      });
    inflight.set(id, pending);
  }
  return pending;
}

function ArtifactPreviewTile({ id }: { readonly id: string }) {
  const split = useOptionalSplit();
  const [entry, setEntry] = useState<ArtifactCacheEntry | null>(() => cache.get(id) ?? null);

  useEffect(() => {
    const cached = cache.get(id);
    if (cached) {
      setEntry(cached);
      return;
    }
    let live = true;
    void fetchArtifactEntry(id).then((next) => {
      if (live) setEntry(next);
    });
    return () => {
      live = false;
    };
  }, [id]);

  if (entry === null) {
    return (
      <FileTile
        title="Loading output…"
        kindLabel="Preparing preview"
        kindTone="neutral"
        icon={<DocIcon />}
        previewLines={["Loading…"]}
        unavailable
        onOpen={() => undefined}
      />
    );
  }

  if (entry.status === "unavailable") {
    return (
      <FileTile
        title="Unavailable output"
        kindLabel="Deleted or unreadable"
        kindTone="neutral"
        icon={<DocIcon />}
        previewLines={["This output is no longer available."]}
        unavailable
        onOpen={() => undefined}
      />
    );
  }

  const preview = extractFilePreview(entry.artifact);
  return (
    <FileTile
      title={preview.title}
      kindLabel={preview.kindLabel}
      kindTone={preview.kindTone}
      icon={preview.icon}
      {...(preview.previewHeading ? { previewHeading: preview.previewHeading } : {})}
      {...(preview.previewLines ? { previewLines: preview.previewLines } : {})}
      {...(preview.previewGrid ? { previewGrid: preview.previewGrid } : {})}
      onOpen={() => {
        split.openSplitTab({ kind: "artifact", id: preview.id }, preview.title);
      }}
    />
  );
}

export interface FilePreviewsProps {
  readonly artifactIds: readonly string[];
  readonly heading?: string;
}

/** `Made for you` 2-column responsive deliverable preview cards opening artifacts in Split View. */
export function FilePreviews({ artifactIds, heading = "Made for you" }: FilePreviewsProps) {
  const uniqueIds = [...new Set(artifactIds.filter((id) => id.trim() !== ""))];
  if (uniqueIds.length === 0) return null;

  return (
    <section aria-label={heading} className="arrive flex flex-col gap-2">
      <p className="text-subhead text-ink">{heading}</p>
      <WidgetGrid variant="files">
        {uniqueIds.map((id) => (
          <ArtifactPreviewTile key={id} id={id} />
        ))}
      </WidgetGrid>
    </section>
  );
}
