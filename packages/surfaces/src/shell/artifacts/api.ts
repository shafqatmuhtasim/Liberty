import { browserDevice } from "@liberty/client";
import type { ArtifactKind, StreamRef } from "@liberty/domain";
import type { ArtifactSummaryWire, ArtifactWire, Draft, RevisionBodyWire, RevisionWire } from "./model";

export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: string; readonly head?: ArtifactWire };

async function call<T>(path: string, init?: RequestInit): Promise<Outcome<T>> {
  try {
    const res = await fetch(path, {
      ...init,
      headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(typeof init?.body === "string" ? { "content-type": "application/json" } : {}), ...(init?.headers as Record<string, string> | undefined) },
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return { ok: true, value: json as T };
    return { ok: false, status: res.status, error: typeof json["error"] === "string" ? json["error"] : "Something went wrong.", ...(json["head"] ? { head: json["head"] as ArtifactWire } : {}) };
  } catch {
    return { ok: false, status: 0, error: "Liberty could not be reached." };
  }
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });
const base = (id: string) => `/api/v1/artifacts/${encodeURIComponent(id)}`;

export interface ListParams {
  readonly q?: string;
  readonly kind?: string;
  readonly conversation?: string;
  readonly space?: string;
  readonly state?: "live" | "archived" | "all";
  readonly review?: boolean;
  readonly after?: string;
}

export function listArtifacts(p: ListParams): Promise<Outcome<{ items: ArtifactSummaryWire[]; next: string | null }>> {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(p)) if (value !== undefined && value !== "" && value !== false) q.set(key, value === true ? "1" : String(value));
  return call(`/api/v1/artifacts?${q.toString()}`);
}

export const getArtifact = (id: string) => call<{ artifact: ArtifactWire }>(base(id));

export const createArtifact = (input: { kind: ArtifactKind; title: string; body: string; stream: StreamRef; spaceId?: string | null; origin: "user" | "liber" | "import"; author: "user" | "assistant" }) =>
  post<{ artifact: ArtifactWire }>("/api/v1/artifacts", input);

export const saveArtifact = (id: string, input: { expectedRev: number; title: string; body: string; author: "user" | "assistant"; revisionKey: string }) =>
  call<{ artifact: ArtifactWire }>(base(id), { method: "PUT", body: JSON.stringify(input) });

export const restoreRevision = (id: string, rev: number, expectedRev: number) => post<{ artifact: ArtifactWire }>(`${base(id)}/restore`, { rev, expectedRev });

export const listRevisions = (id: string) => call<{ revisions: RevisionWire[] }>(`${base(id)}/revisions`);
export const getRevision = (id: string, rev: number) => call<{ revision: RevisionBodyWire }>(`${base(id)}/revisions/${String(rev)}`);

export const draftNew = (instruction: string) => post<{ draft: Draft }>("/api/v1/artifacts/draft", { instruction });
export const draftRevision = (id: string, instruction: string, expectedRevision?: number) =>
  post<{ draft: Draft; baseRev: number }>(`${base(id)}/revise`, {
    instruction,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
  });

export const setArchived = (id: string, archived: boolean) => post<{ artifact: ArtifactSummaryWire }>(`${base(id)}/archive`, { archived });
export const resolveReview = (id: string) => post<{ artifact: ArtifactSummaryWire }>(`${base(id)}/review`, {});
export const removeArtifact = (id: string) => post<{ ok: true }>(`${base(id)}/delete`, {});
export const linkConversation = (id: string, stream: StreamRef) => post<{ ok: true }>(`${base(id)}/link`, { stream });

export const uploadFile = (id: string, file: File) =>
  call<{ file: { id: string } }>(`${base(id)}/files?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
export const removeFile = (id: string, fileId: string) => post<{ ok: true }>(`${base(id)}/files/${encodeURIComponent(fileId)}/delete`, {});

/** Saves a response as a file on the device. The server marks it an attachment, so it can never open in Liberty's origin. */
export async function download(path: string, fallbackName: string): Promise<string | null> {
  try {
    const res = await fetch(path, { cache: "no-store", headers: { "x-liberty-device": browserDevice() } });
    if (!res.ok) return "The download could not be made.";
    const disposition = res.headers.get("content-disposition") ?? "";
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
    saveBlob(await res.blob(), encoded ? decodeURIComponent(encoded) : fallbackName);
    return null;
  } catch {
    return "Liberty could not be reached.";
  }
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

export const exportPath = (id: string, format: string, rev?: number) => `${base(id)}/export?format=${encodeURIComponent(format)}${rev === undefined ? "" : `&rev=${String(rev)}`}`;
export const filePath = (id: string, fileId: string) => `${base(id)}/files/${encodeURIComponent(fileId)}`;
