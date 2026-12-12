import type { ArtifactKind, ProvenanceSource, SpaceId, StreamRef } from "@liberty/domain";
import { validateBody } from "@liberty/domain";

/* What `/api/v1/artifacts` sends. The engine's own types are not imported here: surfaces read the wire, not the database. */

export type Label = "user" | "assistant" | "external" | "os";

export interface ArtifactSummaryWire {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly spaceId: SpaceId | null;
  readonly stream: StreamRef;
  readonly headRev: number;
  readonly lifecycle: "live" | "archived";
  readonly needsReview: boolean;
  readonly origin: "job" | "user" | "liber" | "import";
  readonly label: Label;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly link: string;
}

export interface FileWire {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
}

export interface ArtifactWire extends ArtifactSummaryWire {
  readonly body: string;
  readonly author: "user" | "assistant" | "os";
  readonly sources: readonly ProvenanceSource[];
  readonly trust: { readonly read: number; readonly unread: number };
  readonly files: readonly FileWire[];
}

export interface RevisionWire {
  readonly rev: number;
  readonly title: string;
  readonly author: "user" | "assistant" | "os";
  readonly label: Label;
  readonly restoredFrom: number | null;
  readonly note: string | null;
  readonly bytes: number;
  readonly createdAt: string;
}

export interface RevisionBodyWire extends RevisionWire {
  readonly body: string;
  readonly intact: boolean;
}

export interface Draft {
  readonly title: string;
  readonly body: string;
  readonly format: ArtifactKind;
}

export const KIND_FILTERS = [
  { value: "", label: "All types" },
  { value: "document", label: "Documents" },
  { value: "table", label: "Tables" },
  { value: "sheet", label: "Spreadsheets" },
  { value: "slides", label: "Slides" },
  { value: "chart", label: "Charts" },
  { value: "prototype", label: "Prototypes" },
] as const;

/** `companion`, `space:<id>` or `thread:<id>`: what the server filters a conversation by. */
export function conversationKey(stream: StreamRef): string {
  switch (stream.stream) {
    case "companion":
      return "companion";
    case "space":
      return `space:${stream.spaceId}`;
    case "thread":
      return `thread:${stream.threadId}`;
  }
}

/** The output a link names, whatever else the address says about the room. */
export function artifactFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get("artifact");
  return id !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : null;
}

/** The same address with `artifact` set or removed, so the open output can be shared and reopened. */
export function withArtifact(search: string, id: string | null): string {
  const params = new URLSearchParams(search);
  if (id === null) params.delete("artifact");
  else params.set("artifact", id);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

export interface Imported {
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly body: string;
}

const EXTENSIONS: Readonly<Record<string, ArtifactKind>> = { md: "document", markdown: "document", txt: "document", csv: "table", html: "prototype", htm: "prototype" };

/** A file's format from its name and words. JSON is a spreadsheet or a chart, whichever one it validates as. */
export function importFile(name: string, text: string): Imported | { readonly error: string } {
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  const title = (dot > 0 ? name.slice(0, dot) : name).trim() || "Imported file";
  const kind = ext === "json" ? (validateBody("sheet", text).ok ? "sheet" : "chart") : EXTENSIONS[ext];
  if (!kind) return { error: "This type opens as an attachment instead. Import Markdown, CSV, JSON or HTML." };
  const verdict = validateBody(kind, text);
  return verdict.ok ? { kind, title, body: text } : { error: verdict.error };
}

export const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const sizeText = (bytes: number): string => (bytes < 1024 ? `${String(bytes)} B` : bytes < 1_048_576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`);

/** Words for who made it: what an owner needs to decide how far to trust an output. */
export function trustLine(label: Label, trust: { readonly read: number; readonly unread: number }): string {
  if (label === "external") return `Made from outside text. ${String(trust.read)} source${trust.read === 1 ? "" : "s"} read${trust.unread > 0 ? `, ${String(trust.unread)} not read and not counted as evidence` : ""}.`;
  if (label === "assistant") return "Drafted by Liber.";
  return "Written by you.";
}
