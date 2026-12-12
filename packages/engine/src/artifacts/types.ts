/**
 * Library outputs as plain data. Every string here is stored text the owner may read; none is handed to a model as
 * trusted words, and `label` says who wrote it (`external` is absorbing, so an output made from web text stays marked).
 */
import type { ArtifactKind, ArtifactOrigin, Label, ProvenanceSource, RevisionAuthor, SpaceId, StreamRef } from '@liberty/domain';

export type ArtifactLifecycle = 'live' | 'archived';

export interface ArtifactSummary {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly spaceId: SpaceId | null;
  /** The conversation the output first appeared in. */
  readonly stream: StreamRef;
  readonly headRev: number;
  readonly lifecycle: ArtifactLifecycle;
  /** An input it was made from was forgotten; the owner decides whether it stays. */
  readonly needsReview: boolean;
  readonly origin: ArtifactOrigin;
  readonly jobId: string | null;
  readonly label: Label;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Opens this output in Library from anywhere: `?room=liber&panel=library&artifact=<id>`. */
  readonly link: string;
}

export interface SourceTrust {
  /** Pages that were read, so they count as evidence. */
  readonly read: number;
  /** Pages that failed or were never opened. They are listed but are not evidence. */
  readonly unread: number;
}

export interface ArtifactView extends ArtifactSummary {
  readonly body: string;
  readonly checksum: string;
  readonly author: RevisionAuthor;
  readonly sources: readonly ProvenanceSource[];
  readonly trust: SourceTrust;
  /** Every conversation the output has appeared in. */
  readonly streams: readonly StreamRef[];
  readonly files: readonly ArtifactFileSummary[];
}

export interface RevisionSummary {
  readonly rev: number;
  readonly title: string;
  readonly author: RevisionAuthor;
  readonly label: Label;
  readonly parentRev: number | null;
  readonly restoredFrom: number | null;
  readonly note: string | null;
  readonly bytes: number;
  readonly createdAt: string;
}

export interface RevisionView extends RevisionSummary {
  readonly body: string;
  readonly kind: ArtifactKind;
  readonly sources: readonly ProvenanceSource[];
  /** The stored checksum still matches the stored words. False means the revision did not come back intact. */
  readonly intact: boolean;
}

export interface ArtifactFileSummary {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly sha256: string;
  readonly createdAt: string;
}

export interface ArtifactFileData extends ArtifactFileSummary {
  readonly data: Uint8Array;
}

export interface ArtifactQuery {
  readonly q?: string;
  readonly kind?: ArtifactKind;
  readonly spaceId?: SpaceId;
  /** Only outputs that appeared in this conversation. */
  readonly stream?: StreamRef;
  readonly lifecycle?: ArtifactLifecycle | 'all';
  readonly needsReview?: boolean;
  readonly limit?: number;
  /** The `next` of the previous page. */
  readonly after?: string;
}

export interface ArtifactPage {
  readonly items: readonly ArtifactSummary[];
  readonly next: string | null;
}

export interface NewArtifact {
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly body: string;
  readonly spaceId: SpaceId | null;
  readonly stream: StreamRef;
  readonly origin: 'user' | 'liber' | 'import';
  /** Who wrote the words. An assistant draft the owner saved stays labeled assistant. */
  readonly author: Exclude<RevisionAuthor, 'os'>;
  readonly sources?: readonly ProvenanceSource[];
  /** A client-chosen id makes a retried save the same output. */
  readonly id?: string;
  readonly note?: string;
}

export interface SaveInput {
  /** The head revision this edit was made from. A different head is a conflict, never an overwrite. */
  readonly expectedRev: number;
  readonly title: string;
  readonly body: string;
  readonly author: Exclude<RevisionAuthor, 'os'>;
  readonly sources?: readonly ProvenanceSource[];
  readonly note?: string;
  /** A client-chosen key makes a retried save the same revision. */
  readonly revisionKey?: string;
}

export type ArtifactFailure =
  | { readonly kind: 'not_found' }
  | { readonly kind: 'invalid'; readonly error: string }
  | { readonly kind: 'conflict'; readonly headRev: number; readonly head: ArtifactView }
  | { readonly kind: 'gone' }
  | { readonly kind: 'limit'; readonly error: string };

export type ArtifactResult = { readonly kind: 'saved'; readonly artifact: ArtifactView; readonly replay: boolean } | ArtifactFailure;

export type FileResult = { readonly kind: 'saved'; readonly file: ArtifactFileSummary } | Extract<ArtifactFailure, { kind: 'not_found' | 'invalid' | 'limit' }>;

export interface NewFile {
  readonly name: string;
  readonly mime: string;
  readonly data: Uint8Array;
}

/** What the owner's device may do with outputs. Reached through `engine.artifacts(auth)`. */
export interface ArtifactsPort {
  list(query: ArtifactQuery): Promise<ArtifactPage>;
  get(id: string): Promise<ArtifactView | null>;
  revisions(id: string): Promise<readonly RevisionSummary[] | null>;
  revision(id: string, rev: number): Promise<RevisionView | null>;
  create(input: NewArtifact): Promise<ArtifactResult>;
  save(id: string, input: SaveInput): Promise<ArtifactResult>;
  /** Appends a new head with an earlier revision's words. Later revisions stay in the history. */
  restore(id: string, rev: number, expectedRev: number): Promise<ArtifactResult>;
  setArchived(id: string, archived: boolean): Promise<ArtifactSummary | null>;
  /** Marks a flagged output as reviewed: it stays. */
  resolveReview(id: string): Promise<ArtifactSummary | null>;
  /** Records another conversation the output appeared in, so Library can filter by it. */
  link(id: string, stream: StreamRef): Promise<boolean>;
  /** Deletes the output and its files for good. The id is never recreated by a replayed job. */
  remove(id: string): Promise<boolean>;
  addFile(id: string, file: NewFile): Promise<FileResult>;
  file(id: string, fileId: string): Promise<ArtifactFileData | null>;
  removeFile(id: string, fileId: string): Promise<boolean>;
}
