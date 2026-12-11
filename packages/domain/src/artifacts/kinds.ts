/** The formats a Library output can take. Each has a validator, a preview, and its own downloads. */
export const ARTIFACT_KINDS = ['document', 'table', 'sheet', 'slides', 'chart', 'prototype'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const ARTIFACT_KIND_LABEL: Readonly<Record<ArtifactKind, string>> = {
  document: 'Document',
  table: 'Table',
  sheet: 'Spreadsheet',
  slides: 'Slides',
  chart: 'Chart',
  prototype: 'Prototype',
};

export const isArtifactKind = (value: unknown): value is ArtifactKind => typeof value === 'string' && (ARTIFACT_KINDS as readonly string[]).includes(value);

/** Hard bounds. The database enforces the same numbers, so a bypassed route still cannot grow a row. */
export const ARTIFACT_LIMITS = {
  titleChars: 200,
  bodyBytes: 1_048_576,
  noteChars: 300,
  fileBytes: 5_242_880,
  filesPerArtifact: 20,
  revisionsPerArtifact: 1000,
  libraryFileBytes: 268_435_456,
  scratchDays: 7,
} as const;

const encoder = new TextEncoder();
export const utf8Bytes = (text: string): number => encoder.encode(text).length;

export type ArtifactOrigin = 'job' | 'user' | 'liber' | 'import';
export type SourceStatus = 'read' | 'failed' | 'unread';

/** A page or file an output was made from. Only `read` sources count as evidence. */
export interface ProvenanceSource {
  readonly url: string;
  readonly title: string;
  readonly observedAt: string | null;
  readonly status: SourceStatus;
}

export interface Provenance {
  readonly origin: ArtifactOrigin;
  readonly jobId: string | null;
  readonly sources: readonly ProvenanceSource[];
}

export const NO_PROVENANCE: Provenance = { origin: 'user', jobId: null, sources: [] };

export type RevisionAuthor = 'user' | 'assistant' | 'os';
