import type {
  AnyItem,
  AnyOp,
  CardId,
  CardMeta,
  ChangeSet,
  CommandId,
  Delta,
  ItemId,
  ItemVersion,
  Persistable,
  Proposal,
  ProposalId,
  Receipt,
  StateVersion,
  SyncEntity,
  ThreadSummary,
} from '@liberty/domain';
import { isPersistable } from '@liberty/domain';

export interface PendingChange {
  readonly kind: 'change';
  readonly set: ChangeSet;
  readonly settledAt: StateVersion | null;
}

export interface Replica {
  readonly confirmedItems: ReadonlyMap<ItemId, AnyItem>;
  readonly confirmedCards: ReadonlyMap<CardId, CardMeta>;
  readonly proposals: ReadonlyMap<ProposalId, Proposal>;
  readonly receipts: ReadonlyMap<CommandId, Receipt>;
  /** The conversation registry, in memory only. It holds no message text and is never written to the vault. */
  readonly threads: ReadonlyMap<string, ThreadSummary>;
  readonly pending: readonly PendingChange[];
  readonly at: StateVersion;
}

export interface ApplyDeltaResult {
  readonly replica: Replica;
  readonly persistWrites: readonly Persistable[];
  readonly purgedPersistIds: readonly string[];
  readonly purgedLedgerIds: readonly string[];
  /** Conversations whose history moved on another device or in the background. A device with one open reloads it. */
  readonly refreshStreams: readonly string[];
  readonly changed: boolean;
}

export function emptyReplica(): Replica {
  return {
    confirmedItems: new Map(),
    confirmedCards: new Map(),
    proposals: new Map(),
    receipts: new Map(),
    threads: new Map(),
    pending: [],
    at: 0 as StateVersion,
  };
}

export function hydrateReplica(entities: readonly Persistable[], at: StateVersion): Replica {
  const items = new Map<ItemId, AnyItem>();
  const cards = new Map<CardId, CardMeta>();
  for (const entity of entities) {
    if (entity.e === 'item') items.set(entity.v.id, entity.v);
    else cards.set(entity.v.id, entity.v);
  }
  return {
    confirmedItems: items,
    confirmedCards: cards,
    proposals: new Map(),
    receipts: new Map(),
    threads: new Map(),
    pending: [],
    at,
  };
}

function opTouchesPurged(op: AnyOp, purgedIds: ReadonlySet<string>): boolean {
  if (purgedIds.has(op.id)) return true;
  if (op.op === 'create' && op.spaceId !== null && purgedIds.has(op.spaceId)) return true;
  return false;
}

interface Maps {
  readonly confirmedItems: Map<ItemId, AnyItem>;
  readonly confirmedCards: Map<CardId, CardMeta>;
  readonly proposals: Map<ProposalId, Proposal>;
  readonly receipts: Map<CommandId, Receipt>;
  readonly threads: Map<string, ThreadSummary>;
}

function copyMaps(replica: Replica, reset: boolean): Maps {
  return {
    confirmedItems: reset ? new Map() : new Map(replica.confirmedItems),
    confirmedCards: reset ? new Map() : new Map(replica.confirmedCards),
    proposals: reset ? new Map() : new Map(replica.proposals),
    receipts: reset ? new Map() : new Map(replica.receipts),
    threads: reset ? new Map() : new Map(replica.threads),
  };
}

function upsertEntity(maps: Maps, entity: SyncEntity): void {
  switch (entity.e) {
    case 'item':
      maps.confirmedItems.set(entity.v.id, entity.v);
      break;
    case 'card':
      maps.confirmedCards.set(entity.v.id, entity.v);
      break;
    case 'proposal':
      maps.proposals.set(entity.v.id, entity.v);
      break;
    case 'receipt':
      maps.receipts.set(entity.v.commandId, entity.v);
      break;
    case 'thread':
      maps.threads.set(entity.v.key, entity.v);
      break;
  }
}

/** Drops a purged entity. Items and cards also say they must leave the local vault; a ledger row only leaves chat memory. */
function purgeEntity(maps: Maps, purge: Delta['purged'][number]): 'vault' | 'ledger' | null {
  switch (purge.e) {
    case 'item':
      maps.confirmedItems.delete(purge.id as ItemId);
      return 'vault';
    case 'card':
      maps.confirmedCards.delete(purge.id as CardId);
      return 'vault';
    case 'proposal':
      maps.proposals.delete(purge.id as ProposalId);
      return null;
    case 'receipt':
      maps.receipts.delete(purge.id as CommandId);
      return null;
    case 'thread':
      maps.threads.delete(purge.id);
      return null;
    case 'ledger':
      return 'ledger';
  }
}

/**
 * The ONLY mutator of confirmed state.
 * Duplicate/stale deltas are ignored; reset replaces confirmed state;
 * purged IDs drop entities and any pending ops touching them (anti-resurrection).
 */
export function applyDelta(replica: Replica, delta: Delta): ApplyDeltaResult {
  if (!delta.reset && delta.to <= replica.at) {
    return { replica, persistWrites: [], purgedPersistIds: [], purgedLedgerIds: [], refreshStreams: [], changed: false };
  }

  const maps = copyMaps(replica, delta.reset);
  const persistWrites: Persistable[] = [];
  for (const entity of delta.upserts) {
    if (isPersistable(entity)) persistWrites.push(entity);
    upsertEntity(maps, entity);
  }

  const purgedPersistIds: string[] = [];
  const purgedLedgerIds: string[] = [];
  const purgedAllIds = new Set<string>();
  for (const purge of delta.purged) {
    purgedAllIds.add(purge.id);
    const where = purgeEntity(maps, purge);
    if (where === 'vault') purgedPersistIds.push(purge.id);
    else if (where === 'ledger') purgedLedgerIds.push(purge.id);
  }

  // Drop settled pending ops once delta.to catches up, and drop any pending op touching a purged ID.
  const nextPending = replica.pending.filter((entry) => {
    if (entry.settledAt !== null && delta.to >= entry.settledAt) return false;
    if (purgedAllIds.size > 0 && entry.set.ops.some((op) => opTouchesPurged(op, purgedAllIds))) return false;
    return true;
  });

  return {
    replica: {
      ...maps,
      pending: nextPending,
      at: delta.to,
    },
    persistWrites,
    purgedPersistIds,
    purgedLedgerIds,
    refreshStreams: delta.refresh ?? [],
    changed: true,
  };
}

/**
 * Pure optimistic overlay: recomputed from `confirmedItems` + `pending`, never mutates confirmed.
 */
export function overlayItems(
  confirmed: ReadonlyMap<ItemId, AnyItem>,
  pending: readonly PendingChange[],
): ReadonlyMap<ItemId, AnyItem> {
  if (pending.length === 0) return confirmed;
  const view = new Map<ItemId, AnyItem>(confirmed);

  for (const entry of pending) {
    for (const op of entry.set.ops) {
      if (op.op === 'create') {
        const synthetic = {
          id: op.id,
          kind: op.kind,
          spaceId: op.spaceId,
          version: 0 as ItemVersion,
          lifecycle: 'live',
          fields: op.fields,
          body: op.body,
          labels: {},
          needsReview: false,
        } as unknown as AnyItem;
        view.set(op.id, synthetic);
      } else if (op.op === 'patch') {
        const current = view.get(op.id);
        if (!current) continue;
        const mergedFields = {
          ...(current.fields as Record<string, unknown>),
          ...(op.set as Record<string, unknown>),
        };
        const updated = {
          ...current,
          fields: mergedFields,
          body: op.body !== undefined ? op.body : current.body,
        } as AnyItem;
        view.set(op.id, updated);
      } else if (op.op === 'archive') {
        const current = view.get(op.id);
        if (!current) continue;
        const updated = {
          ...current,
          lifecycle: 'archived',
        } as AnyItem;
        view.set(op.id, updated);
      }
    }
  }

  return view;
}
