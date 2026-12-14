import { createHash } from 'node:crypto';
import type {
  AnyItem,
  ConfirmDisposition,
  EvidenceRef,
  FieldSpec,
  Instant,
  KindDef,
  Label,
  LedgerId,
  LedgerMessage,
  Principal,
  ReplyPart,
  StreamRef,
} from '@liberty/domain';
import { CORE_KINDS, sealExternalText, unsealExternalText } from '@liberty/domain';
import type { ModuleContract } from '@liberty/module-sdk';
import type { ModelText } from './ports';

export const modelText = (s: string): ModelText => s as ModelText;
export const WITHHELD = '[withheld: pull to view]';

export type KindRegistry = ReadonlyMap<string, KindDef>;

export function kindRegistry(modules: readonly ModuleContract[]): KindRegistry {
  const out = new Map<string, KindDef>(Object.entries(CORE_KINDS));
  for (const m of modules) for (const [name, def] of Object.entries(m.kinds ?? {})) out.set(`${m.id}/${name}`, def);
  return out;
}

const BODY_SPEC: FieldSpec = { t: 'text' };
const LIFECYCLE_SPEC: FieldSpec = { t: 'enum', of: ['live', 'archived'] };
/** `body` and `lifecycle` are change keys alongside the kind's fields. */
export function specOf(kinds: KindRegistry, kind: string, key: string): FieldSpec {
  if (key === 'body') return BODY_SPEC;
  if (key === 'lifecycle') return LIFECYCLE_SPEC;
  return kinds.get(kind)?.fields[key] ?? BODY_SPEC;
}

export interface ItemRow {
  id: string;
  kind: string;
  space_id: string | null;
  version: number;
  lifecycle: 'live' | 'archived';
  fields: Record<string, unknown>;
  body: string;
  labels: Record<string, Label>;
  needs_review: boolean;
}
export const ITEM_COLUMNS = 'id, kind, space_id, version, lifecycle, fields, body, labels, needs_review';

export const toItem = (r: ItemRow): AnyItem =>
  ({
    id: r.id,
    kind: r.kind,
    spaceId: r.space_id,
    version: r.version,
    lifecycle: r.lifecycle,
    fields: r.fields,
    body: r.body,
    labels: r.labels,
    needsReview: r.needs_review,
  }) as unknown as AnyItem;

export function streamKey(s: StreamRef): string {
  switch (s.stream) {
    case 'companion':
      return 'companion';
    case 'space':
      return `space:${s.spaceId}`;
    case 'thread':
      return `thread:${s.threadId}`;
  }
}

/** RFC 4122 name-based id: Liber's commandId is uuidv5(turnId, toolCallId), so a retried tool call replays. */
export function uuidv5(namespace: string, name: string): string {
  const hash = createHash('sha1').update(Buffer.from(namespace.replaceAll('-', ''), 'hex')).update(name).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Structural equality over JSON values, where a missing value equals null. */
export function deepEqual(x: unknown, y: unknown): boolean {
  const a = x ?? null;
  const b = y ?? null;
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** ExternalText serializes to a placeholder by design; the engine is the one place that stores its content. */
type StoredPart = Exclude<ReplyPart, { part: 'quoted' }> | { readonly part: 'quoted'; readonly card: string; readonly text: string };

export interface ConfirmResolutionRow {
  readonly part_index: number;
  readonly status: ConfirmDisposition;
  readonly summary: string | null;
  readonly resolved_at: string;
}

export const storeParts = (parts: readonly ReplyPart[]): StoredPart[] =>
  parts.map((p) => (p.part === 'quoted' ? { part: 'quoted', card: p.card, text: unsealExternalText(p.text) } : p));

export const loadParts = (parts: readonly StoredPart[], resolutions?: ReadonlyMap<number, ConfirmResolutionRow>): ReplyPart[] =>
  parts.map((p, index) => {
    if (p.part === 'quoted') return { part: 'quoted', card: p.card, text: sealExternalText(p.text) } as ReplyPart;
    if (p.part === 'confirm') {
      const resolved = resolutions?.get(index);
      if (resolved) {
        return {
          ...p,
          status: resolved.status,
          resolvedAt: resolved.resolved_at as Instant,
          ...(resolved.summary !== null ? { summary: resolved.summary } : {}),
        };
      }
    }
    return p;
  });

/** The searchable plaintext of a row: what `rg` and the n-gram lineage guard see. */
export function partsText(parts: readonly ReplyPart[]): string {
  return parts
    .map((p) => {
      switch (p.part) {
        case 'text':
          return p.text;
        case 'quoted':
          return unsealExternalText(p.text);
        case 'block':
          return 'params' in p.block ? JSON.stringify(p.block.params) : '';
        case 'confirm':
        case 'external_decision':
          return '';
        // Searchable and forgettable like any other words in the reply, and visible to Liber when asked to revise it.
        case 'skill_draft':
          return `Skill draft: ${p.draft.title}\n${p.draft.summary}\n${p.draft.instructions}`;
        case 'image':
          return p.caption ? `[image: ${p.name}] ${p.caption}` : `[image: ${p.name}]`;
        case 'artifact':
          return `Artifact: ${p.title} (${p.kind} rev ${String(p.rev)})`;
      }
    })
    .filter((s) => s !== '')
    .join('\n');
}

export interface LedgerRow {
  id: string;
  principal: Principal;
  label: Label;
  at: string;
  parts: StoredPart[];
  evidence: { ref: EvidenceRef; verified: boolean }[];
  interrupted: boolean;
  /** Only the history query fills this in. */
  plan?: 'open' | 'started' | null;
}
export const LEDGER_COLUMNS = 'id, principal, label, at, parts, evidence, interrupted';

export const toMessage = (r: LedgerRow, resolutions?: ReadonlyMap<number, ConfirmResolutionRow>): LedgerMessage => ({
  id: r.id as LedgerId,
  principal: r.principal,
  label: r.label,
  at: r.at as Instant,
  parts: loadParts(r.parts, resolutions),
  evidence: r.evidence,
  interrupted: r.interrupted,
  ...(r.plan ? { plan: r.plan } : {}),
});
