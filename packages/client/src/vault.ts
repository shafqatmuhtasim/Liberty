import type { Persistable, StateVersion } from '@liberty/domain';

export interface VaultSnapshot {
  readonly entities: readonly Persistable[];
  readonly at: StateVersion;
}

/**
 * Option B offline-readable local store.
 * Admits ONLY `Persistable` entities (`item` and `card` metadata).
 * Raw chat, diary, proposals, and receipts stay strictly RAM-only.
 */
export interface LocalVault {
  readAll(): Promise<VaultSnapshot>;
  write(entities: readonly Persistable[], at: StateVersion): Promise<void>;
  purge(ids: readonly string[], at: StateVersion): Promise<void>;
  clear(): Promise<void>;
}

const entityKey = (e: Persistable): string => `${e.e}:${e.v.id}`;

export function createMemoryVault(): LocalVault {
  const map = new Map<string, Persistable>();
  let version = 0 as StateVersion;

  return {
    async readAll(): Promise<VaultSnapshot> {
      return { entities: [...map.values()], at: version };
    },
    async write(entities, at) {
      for (const entity of entities) {
        map.set(entityKey(entity), entity);
      }
      if (at > version) version = at;
    },
    async purge(ids, at) {
      const dead = new Set(ids);
      for (const [key, entity] of map) {
        if (dead.has(entity.v.id)) map.delete(key);
      }
      if (at > version) version = at;
    },
    async clear() {
      map.clear();
      version = 0 as StateVersion;
    },
  };
}

const STORE_ENTITIES = 'entities';
const STORE_META = 'meta';

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTITIES)) {
        db.createObjectStore(STORE_ENTITIES);
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function reqValue<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function createIndexedDbVault(dbName = 'liberty-vault-v1'): LocalVault {
  if (typeof indexedDB === 'undefined') {
    return createMemoryVault();
  }

  let dbPromise: Promise<IDBDatabase> | null = null;
  const getDb = () => {
    dbPromise ??= openDb(dbName);
    return dbPromise;
  };

  return {
    async readAll(): Promise<VaultSnapshot> {
      const db = await getDb();
      const tx = db.transaction([STORE_ENTITIES, STORE_META], 'readonly');
      const entities = (await reqValue(tx.objectStore(STORE_ENTITIES).getAll())) as Persistable[];
      const at = ((await reqValue(tx.objectStore(STORE_META).get('at'))) as StateVersion | undefined) ?? (0 as StateVersion);
      await txDone(tx);
      return { entities, at };
    },
    async write(entities, at) {
      const db = await getDb();
      const tx = db.transaction([STORE_ENTITIES, STORE_META], 'readwrite');
      const store = tx.objectStore(STORE_ENTITIES);
      for (const entity of entities) {
        store.put(entity, entityKey(entity));
      }
      tx.objectStore(STORE_META).put(at, 'at');
      await txDone(tx);
    },
    async purge(ids, at) {
      if (ids.length === 0) return;
      const db = await getDb();
      const tx = db.transaction([STORE_ENTITIES, STORE_META], 'readwrite');
      const store = tx.objectStore(STORE_ENTITIES);
      for (const id of ids) {
        store.delete(`item:${id}`);
        store.delete(`card:${id}`);
      }
      tx.objectStore(STORE_META).put(at, 'at');
      await txDone(tx);
    },
    async clear() {
      const db = await getDb();
      const tx = db.transaction([STORE_ENTITIES, STORE_META], 'readwrite');
      tx.objectStore(STORE_ENTITIES).clear();
      tx.objectStore(STORE_META).put(0 as StateVersion, 'at');
      await txDone(tx);
    },
  };
}
