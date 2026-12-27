import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ChangeRequest,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import type { SnapshotBundle } from './snapshotBundle';
import {
  mapCollectionToMetaKey,
  type LocalStorageAdapter,
  type SyncCollectionKey,
} from './storageAdapter';
import {
  filterActiveRecords,
  mergeContactsPreservingLocal,
  mergeDistrictsPreservingLocal,
  mergeGeoLocationsPreservingLocal,
  mergeTimestampedRecords,
} from './syncMerge';

export interface ContactsOfflineDB extends DBSchema {
  contacts: {
    key: string;
    value: Contact;
    indexes: { 'by-name': string; 'by-governorate': string };
  };
  districts: {
    key: string;
    value: DistrictEntry;
  };
  geo_locations: {
    key: string;
    value: GeoLocationNode;
    indexes: { 'by-level': string; 'by-parentId': string };
  };
  change_requests: {
    key: string;
    value: ChangeRequest;
    indexes: { 'by-status': string };
  };
  pending_mutations: {
    key: string;
    value: PendingMutation;
    indexes: { 'by-createdAt': number };
  };
  session_cache: {
    key: string;
    value: {
      key: string;
      account: UserAccount;
      cachedAt: number;
    };
  };
  technical_logs: {
    key: string;
    value: {
      id: string;
      message: string;
      context: string;
      timestamp: number;
    };
  };
}

const DB_NAME = 'contacts_directory_v1';
const DB_VERSION = 3;
const WEB_SYNC_META_PREFIX = 'local_sync_meta_';

export interface IndexedDbBackend {
  getAll<K extends keyof ContactsOfflineDB>(store: K): Promise<Array<ContactsOfflineDB[K]['value']>>;
  getAllFromIndex<K extends keyof ContactsOfflineDB, I extends keyof ContactsOfflineDB[K]['indexes']>(
    store: K,
    index: I,
    query: ContactsOfflineDB[K]['indexes'][I]
  ): Promise<Array<ContactsOfflineDB[K]['value']>>;
  get<K extends keyof ContactsOfflineDB>(
    store: K,
    key: ContactsOfflineDB[K]['key']
  ): Promise<ContactsOfflineDB[K]['value'] | undefined>;
  put<K extends keyof ContactsOfflineDB>(store: K, value: ContactsOfflineDB[K]['value']): Promise<void>;
  putMany<K extends keyof ContactsOfflineDB>(
    store: K,
    values: Array<ContactsOfflineDB[K]['value']>
  ): Promise<void>;
  replaceAll<K extends keyof ContactsOfflineDB>(
    store: K,
    values: Array<ContactsOfflineDB[K]['value']>
  ): Promise<void>;
  delete<K extends keyof ContactsOfflineDB>(
    store: K,
    key: ContactsOfflineDB[K]['key']
  ): Promise<void>;
  clear(stores: Array<keyof ContactsOfflineDB>): Promise<void>;
  count(store: keyof ContactsOfflineDB): Promise<number>;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
}

function createBrowserIndexedDbBackend(): IndexedDbBackend {
  let dbPromise: Promise<IDBPDatabase<ContactsOfflineDB>> | null = null;

  const getDb = (): Promise<IDBPDatabase<ContactsOfflineDB>> => {
    if (!dbPromise) {
      dbPromise = openDB<ContactsOfflineDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('contacts')) {
            const store = db.createObjectStore('contacts', { keyPath: 'id' });
            store.createIndex('by-name', 'name');
            store.createIndex('by-governorate', 'governorate');
          }
          if (!db.objectStoreNames.contains('districts')) {
            db.createObjectStore('districts', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('geo_locations')) {
            const geoStore = db.createObjectStore('geo_locations', { keyPath: 'id' });
            geoStore.createIndex('by-level', 'level');
            geoStore.createIndex('by-parentId', 'parentId');
          }
          if (!db.objectStoreNames.contains('change_requests')) {
            const reqStore = db.createObjectStore('change_requests', { keyPath: 'id' });
            reqStore.createIndex('by-status', 'status');
          }
          if (!db.objectStoreNames.contains('pending_mutations')) {
            const outbox = db.createObjectStore('pending_mutations', { keyPath: 'id' });
            outbox.createIndex('by-createdAt', 'createdAt');
          }
          if (!db.objectStoreNames.contains('session_cache')) {
            db.createObjectStore('session_cache', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('technical_logs')) {
            db.createObjectStore('technical_logs', { keyPath: 'id' });
          }
        },
      });
    }
    return dbPromise;
  };

  return {
    async getAll(store) {
      const db = await getDb();
      return db.getAll(store as never) as Promise<never>;
    },
    async getAllFromIndex(store, index, query) {
      const db = await getDb();
      return db.getAllFromIndex(store as never, index as never, query as never) as Promise<never>;
    },
    async get(store, key) {
      const db = await getDb();
      return db.get(store as never, key as never) as Promise<never>;
    },
    async put(store, value) {
      const db = await getDb();
      await db.put(store as never, value as never);
    },
    async putMany(store, values) {
      if (values.length === 0) return;
      const db = await getDb();
      const tx = db.transaction(store as never, 'readwrite');
      for (const item of values) {
        await tx.store.put(item as never);
      }
      await tx.done;
    },
    async replaceAll(store, values) {
      const db = await getDb();
      const tx = db.transaction(store as never, 'readwrite');
      await tx.store.clear();
      for (const item of values) {
        await tx.store.put(item as never);
      }
      await tx.done;
    },
    async delete(store, key) {
      const db = await getDb();
      await db.delete(store as never, key as never);
    },
    async clear(stores) {
      const db = await getDb();
      await Promise.all(stores.map((s) => db.clear(s as never)));
    },
    async count(store) {
      const db = await getDb();
      return db.count(store as never);
    },
    getMeta(key: string): string | null {
      if (typeof localStorage === 'undefined') return null;
      try {
        return localStorage.getItem(`${WEB_SYNC_META_PREFIX}${key}`);
      } catch {
        return null;
      }
    },
    setMeta(key: string, value: string): void {
      if (typeof localStorage === 'undefined') return;
      try {
        localStorage.setItem(`${WEB_SYNC_META_PREFIX}${key}`, value);
      } catch {
        // Ignore quota errors on web storage
      }
    },
  };
}

/**
 * Creates a pure Web IndexedDB storage adapter.
 * Intentionally excludes @capacitor-community/sqlite, IDB->SQLite migration,
 * and embedded snapshot.json auto-import/export.
 */
export function createIndexedDbAdapter(
  backend: IndexedDbBackend = createBrowserIndexedDbBackend()
): LocalStorageAdapter {
  const getAllContactsRaw = (): Promise<Contact[]> => backend.getAll('contacts');
  const getAllDistrictsRaw = (): Promise<DistrictEntry[]> => backend.getAll('districts');
  const getAllGeoLocationsRaw = (): Promise<GeoLocationNode[]> => backend.getAll('geo_locations');

  const getSyncMetaValue = async (key: string): Promise<string | null> => {
    return backend.getMeta(key);
  };

  const setSyncMetaValue = async (key: string, value: string): Promise<void> => {
    backend.setMeta(key, value);
  };

  const setSyncMetaValues = async (entries: Record<string, string>): Promise<void> => {
    for (const [key, value] of Object.entries(entries)) {
      backend.setMeta(key, value);
    }
  };

  const getLastSyncAt = async (collection: SyncCollectionKey): Promise<number> => {
    const raw = await getSyncMetaValue(mapCollectionToMetaKey(collection));
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  };

  const setLastSyncAt = async (collection: SyncCollectionKey, timestamp: number): Promise<void> => {
    const safeTs = Number.isFinite(timestamp) && timestamp > 0 ? Math.floor(timestamp) : 0;
    await setSyncMetaValue(mapCollectionToMetaKey(collection), String(safeTs));
  };

  const getPendingMutations = async (): Promise<PendingMutation[]> => {
    const items = await backend.getAll('pending_mutations');
    return [...items].sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  };

  return {
    kind: 'indexeddb',

    async ensureLocalDatabaseReady(): Promise<void> {
      // Web IndexedDB needs no SQLite init, no migration, and no snapshot.json import.
    },

    async exportLocalSnapshotBundleFile(): Promise<SnapshotBundle> {
      throw new Error('تجهيز لقطة البناء متاح في نسخة أندرويد (APK) فقط.');
    },

    async hasLocalDirectoryData(): Promise<boolean> {
      const [cCount, gCount, dCount] = await Promise.all([
        backend.count('contacts'),
        backend.count('geo_locations'),
        backend.count('districts'),
      ]);
      return cCount > 0 || gCount > 0 || dCount > 0;
    },

    getSyncMetaValue,
    setSyncMetaValue,
    setSyncMetaValues,
    getLastSyncAt,
    setLastSyncAt,

    async mergeAndSaveContactsDelta(incomingContacts: Contact[]): Promise<Contact[]> {
      const [localContacts, pendingMutations] = await Promise.all([
        getAllContactsRaw(),
        getPendingMutations(),
      ]);
      const pendingIds = new Set(
        pendingMutations
          .filter((m) => m.type === 'create' || m.type === 'update')
          .map((m) => m.targetId)
      );
      const mergedAll = mergeTimestampedRecords(incomingContacts, localContacts, pendingIds);
      if (incomingContacts.length > 0) {
        const mergedById = new Map(mergedAll.map((c) => [c.id, c]));
        const toPut: Contact[] = [];
        for (const inc of incomingContacts) {
          const finalDoc = mergedById.get(inc.id);
          if (finalDoc) toPut.push(finalDoc);
        }
        await backend.putMany('contacts', toPut);
      }
      return filterActiveRecords(mergedAll);
    },

    async mergeAndSaveGeoDelta(incomingNodes: GeoLocationNode[]): Promise<GeoLocationNode[]> {
      const [localNodes, pendingMutations] = await Promise.all([
        getAllGeoLocationsRaw(),
        getPendingMutations(),
      ]);
      const pendingIds = new Set(
        pendingMutations.filter((m) => m.type === 'geo_upsert').map((m) => m.targetId)
      );
      const mergedAll = mergeTimestampedRecords(incomingNodes, localNodes, pendingIds);
      if (incomingNodes.length > 0) {
        const mergedById = new Map(mergedAll.map((n) => [n.id, n]));
        const toPut: GeoLocationNode[] = [];
        for (const inc of incomingNodes) {
          const finalDoc = mergedById.get(inc.id);
          if (finalDoc) toPut.push(finalDoc);
        }
        await backend.putMany('geo_locations', toPut);
      }
      return filterActiveRecords(mergedAll);
    },

    async mergeAndSaveDistrictsDelta(
      incomingDistricts: DistrictEntry[]
    ): Promise<DistrictEntry[]> {
      const [localDistricts, pendingMutations] = await Promise.all([
        getAllDistrictsRaw(),
        getPendingMutations(),
      ]);
      const pendingIds = new Set(
        pendingMutations.filter((m) => m.type === 'district_create').map((m) => m.targetId)
      );
      const mergedAll = mergeTimestampedRecords(incomingDistricts, localDistricts, pendingIds);
      if (incomingDistricts.length > 0) {
        const mergedById = new Map(mergedAll.map((d) => [d.id, d]));
        const toPut: DistrictEntry[] = [];
        for (const inc of incomingDistricts) {
          const finalDoc = mergedById.get(inc.id);
          if (finalDoc) toPut.push(finalDoc);
        }
        await backend.putMany('districts', toPut);
      }
      return filterActiveRecords(mergedAll);
    },

    async getAllCachedContacts(): Promise<Contact[]> {
      const all = await backend.getAll('contacts');
      return filterActiveRecords(all);
    },

    async replaceAllCachedContacts(contacts: Contact[]): Promise<Contact[]> {
      const [localContacts, pendingMutations] = await Promise.all([
        getAllContactsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeContactsPreservingLocal(contacts, localContacts, pendingMutations);
      await backend.replaceAll('contacts', merged);
      return filterActiveRecords(merged);
    },

    async putCachedContact(contact: Contact): Promise<void> {
      await backend.put('contacts', contact);
    },

    async deleteCachedContact(id: string): Promise<void> {
      await backend.delete('contacts', id);
    },

    async getAllCachedDistricts(): Promise<DistrictEntry[]> {
      const all = await backend.getAll('districts');
      return filterActiveRecords(all);
    },

    async replaceAllCachedDistricts(districts: DistrictEntry[]): Promise<DistrictEntry[]> {
      const [localDistricts, pendingMutations] = await Promise.all([
        getAllDistrictsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeDistrictsPreservingLocal(districts, localDistricts, pendingMutations);
      await backend.replaceAll('districts', merged);
      return filterActiveRecords(merged);
    },

    async putCachedDistrict(district: DistrictEntry): Promise<void> {
      await backend.put('districts', district);
    },

    async putCachedDistricts(districts: DistrictEntry[]): Promise<void> {
      await backend.putMany('districts', districts);
    },

    async getAllCachedGeoLocations(): Promise<GeoLocationNode[]> {
      const all = await backend.getAll('geo_locations');
      return filterActiveRecords(all);
    },

    async getCachedGeoLocationsByParent(parentId: string): Promise<GeoLocationNode[]> {
      const items = await backend.getAllFromIndex('geo_locations', 'by-parentId', parentId);
      return filterActiveRecords(items);
    },

    async getCachedGeoLocationsByGovernorate(governorateName: string): Promise<GeoLocationNode[]> {
      const target = governorateName.trim();
      const all = await backend.getAll('geo_locations');
      return filterActiveRecords(all).filter((n) => n.governorateName.trim() === target);
    },

    async putCachedGeoLocations(nodes: GeoLocationNode[]): Promise<void> {
      await backend.putMany('geo_locations', nodes);
    },

    async replaceAllCachedGeoLocations(nodes: GeoLocationNode[]): Promise<GeoLocationNode[]> {
      const [localNodes, pendingMutations] = await Promise.all([
        getAllGeoLocationsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeGeoLocationsPreservingLocal(nodes, localNodes, pendingMutations);
      await backend.replaceAll('geo_locations', merged);
      return filterActiveRecords(merged);
    },

    async deleteCachedGeoLocation(id: string): Promise<void> {
      await backend.delete('geo_locations', id);
    },

    async replaceAllCachedChangeRequests(reqs: ChangeRequest[]): Promise<void> {
      await backend.replaceAll('change_requests', reqs);
    },

    async getAllCachedChangeRequests(): Promise<ChangeRequest[]> {
      return backend.getAll('change_requests');
    },

    async enqueueMutation(mutation: PendingMutation): Promise<void> {
      await backend.put('pending_mutations', mutation);
    },

    getPendingMutations,

    async removePendingMutation(id: string): Promise<void> {
      await backend.delete('pending_mutations', id);
    },

    async updatePendingMutation(mutation: PendingMutation): Promise<void> {
      await backend.put('pending_mutations', mutation);
    },

    async cacheSessionAccount(account: UserAccount): Promise<void> {
      await backend.put('session_cache', {
        key: 'current_account',
        account,
        cachedAt: Date.now(),
      });
    },

    async getCachedSessionAccount(): Promise<UserAccount | null> {
      const row = await backend.get('session_cache', 'current_account');
      return row ? row.account : null;
    },

    async clearUserSessionCache(): Promise<void> {
      await backend.clear(['change_requests', 'pending_mutations', 'session_cache']);
    },

    async clearSensitiveLocalCache(): Promise<void> {
      await backend.clear([
        'contacts',
        'districts',
        'geo_locations',
        'change_requests',
        'pending_mutations',
        'session_cache',
      ]);
    },

    async logTechnicalErrorSilently(context: string, error: unknown): Promise<void> {
      try {
        await backend.put('technical_logs', {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          context,
          message: error instanceof Error ? error.message : String(error),
          timestamp: Date.now(),
        });
      } catch {
        // Silent internal maintenance logging never surfaces to user
      }
    },
  };
}
