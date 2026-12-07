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
  readonly pending: readonly PendingChange[];
  readonly at: StateVersion;
}

export interface ApplyDeltaResult {
  readonly replica: Replica;
  readonly persistWrites: readonly Persistable[];
  readonly purgedPersistIds: readonly string[];
  readonly purgedLedgerIds: readonly string[];
  readonly changed: boolean;
}

export function emptyReplica(): Replica {
  return {
    confirmedItems: new Map(),
    confirmedCards: new Map(),
    proposals: new Map(),
    receipts: new Map(),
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
    pending: [],
    at,
  };
}

function opTouchesPurged(op: AnyOp, purgedIds: ReadonlySet<string>): boolean {
  if (purgedIds.has(op.id)) return true;
  if (op.op === 'create' && op.spaceId !== null && purgedIds.has(op.spaceId)) return true;
  return false;
}

/**
 * The ONLY mutator of confirmed state.
 * Duplicate/stale deltas are ignored; reset replaces confirmed state;
 * purged IDs drop entities and any pending ops touching them (anti-resurrection).
 */
export function applyDelta(replica: Replica, delta: Delta): ApplyDeltaResult {
  if (!delta.reset && delta.to <= replica.at) {
    return {
      replica,
      persistWrites: [],
      purgedPersistIds: [],
      purgedLedgerIds: [],
      changed: false,
    };
  }

  const confirmedItems = delta.reset ? new Map<ItemId, AnyItem>() : new Map(replica.confirmedItems);
  const confirmedCards = delta.reset ? new Map<CardId, CardMeta>() : new Map(replica.confirmedCards);
  const proposals = delta.reset ? new Map<ProposalId, Proposal>() : new Map(replica.proposals);
  const receipts = delta.reset ? new Map<CommandId, Receipt>() : new Map(replica.receipts);

  const persistWrites: Persistable[] = [];
  for (const entity of delta.upserts) {
    if (isPersistable(entity)) persistWrites.push(entity);
    switch (entity.e) {
      case 'item':
        confirmedItems.set(entity.v.id, entity.v);
        break;
      case 'card':
        confirmedCards.set(entity.v.id, entity.v);
        break;
      case 'proposal':
        proposals.set(entity.v.id, entity.v);
        break;
      case 'receipt':
        receipts.set(entity.v.commandId, entity.v);
        break;
    }
  }

  const purgedPersistIds: string[] = [];
  const purgedLedgerIds: string[] = [];
  const purgedAllIds = new Set<string>();

  for (const purge of delta.purged) {
    purgedAllIds.add(purge.id);
    switch (purge.e) {
      case 'item':
        confirmedItems.delete(purge.id as ItemId);
        purgedPersistIds.push(purge.id);
        break;
      case 'card':
        confirmedCards.delete(purge.id as CardId);
        purgedPersistIds.push(purge.id);
        break;
      case 'proposal':
        proposals.delete(purge.id as ProposalId);
        break;
      case 'receipt':
        receipts.delete(purge.id as CommandId);
        break;
      case 'ledger':
        purgedLedgerIds.push(purge.id);
        break;
    }
  }

  // Drop settled pending ops once delta.to catches up, and drop any pending op touching a purged ID.
  const nextPending = replica.pending.filter((entry) => {
    if (entry.settledAt !== null && delta.to >= entry.settledAt) return false;
    if (purgedAllIds.size > 0 && entry.set.ops.some((op) => opTouchesPurged(op, purgedAllIds))) return false;
    return true;
  });

  return {
    replica: {
      confirmedItems,
      confirmedCards,
      proposals,
      receipts,
      pending: nextPending,
      at: delta.to,
    },
    persistWrites,
    purgedPersistIds,
    purgedLedgerIds,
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
