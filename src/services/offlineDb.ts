import type {
  ChangeRequest,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import type { SnapshotBundle } from './snapshotBundle';
import { createIndexedDbAdapter } from './indexedDbAdapter';
import {
  isNativeSqliteRuntime,
  type LocalStorageAdapter,
  type SyncCollectionKey,
} from './storageAdapter';

export type { SyncCollectionKey };

const indexedDbAdapter: LocalStorageAdapter = createIndexedDbAdapter();
let nativeAdapterPromise: Promise<LocalStorageAdapter> | null = null;

/**
 * Selects the runtime storage adapter:
 * - Native Android (Capacitor APK): SQLite adapter (dynamically imported)
 * - Web browser (and VITE_BUILD_TARGET=web): IndexedDB adapter
 */
async function getActiveAdapter(): Promise<LocalStorageAdapter> {
  if (!isNativeSqliteRuntime()) {
    return indexedDbAdapter;
  }
  if (!nativeAdapterPromise) {
    nativeAdapterPromise = import('./sqliteAdapter')
      .then((mod) => mod.createSqliteAdapter())
      .catch((err) => {
        console.warn(
          '[offlineDb] SQLite adapter failed to load, falling back to IndexedDB:',
          err
        );
        nativeAdapterPromise = null;
        return indexedDbAdapter;
      });
  }
  return nativeAdapterPromise;
}

// ---------- Sync Metadata Helpers ----------

export async function getSyncMetaValue(key: string): Promise<string | null> {
  return (await getActiveAdapter()).getSyncMetaValue(key);
}

export async function setSyncMetaValue(key: string, value: string): Promise<void> {
  return (await getActiveAdapter()).setSyncMetaValue(key, value);
}

export async function setSyncMetaValues(entries: Record<string, string>): Promise<void> {
  return (await getActiveAdapter()).setSyncMetaValues(entries);
}

export async function getLastSyncAt(collection: SyncCollectionKey): Promise<number> {
  return (await getActiveAdapter()).getLastSyncAt(collection);
}

export async function setLastSyncAt(
  collection: SyncCollectionKey,
  timestamp: number
): Promise<void> {
  return (await getActiveAdapter()).setLastSyncAt(collection, timestamp);
}

// ---------- Bootstrap & Snapshot Helpers ----------

export async function ensureLocalDatabaseReady(): Promise<void> {
  return (await getActiveAdapter()).ensureLocalDatabaseReady();
}

export async function exportLocalSnapshotBundleFile(): Promise<SnapshotBundle> {
  return (await getActiveAdapter()).exportLocalSnapshotBundleFile();
}

export async function hasLocalDirectoryData(): Promise<boolean> {
  return (await getActiveAdapter()).hasLocalDirectoryData();
}

// ---------- Delta Merge Helpers (for incremental meta/* sync) ----------

export async function mergeAndSaveContactsDelta(incomingContacts: Contact[]): Promise<Contact[]> {
  return (await getActiveAdapter()).mergeAndSaveContactsDelta(incomingContacts);
}

export async function mergeAndSaveGeoDelta(
  incomingNodes: GeoLocationNode[]
): Promise<GeoLocationNode[]> {
  return (await getActiveAdapter()).mergeAndSaveGeoDelta(incomingNodes);
}

export async function mergeAndSaveDistrictsDelta(
  incomingDistricts: DistrictEntry[]
): Promise<DistrictEntry[]> {
  return (await getActiveAdapter()).mergeAndSaveDistrictsDelta(incomingDistricts);
}

// ---------- Original Public API (Signatures Strictly Preserved) ----------

export async function getAllCachedContacts(): Promise<Contact[]> {
  return (await getActiveAdapter()).getAllCachedContacts();
}

export async function replaceAllCachedContacts(contacts: Contact[]): Promise<Contact[]> {
  return (await getActiveAdapter()).replaceAllCachedContacts(contacts);
}

export async function putCachedContact(contact: Contact): Promise<void> {
  return (await getActiveAdapter()).putCachedContact(contact);
}

export async function deleteCachedContact(id: string): Promise<void> {
  return (await getActiveAdapter()).deleteCachedContact(id);
}

export async function getAllCachedDistricts(): Promise<DistrictEntry[]> {
  return (await getActiveAdapter()).getAllCachedDistricts();
}

export async function replaceAllCachedDistricts(
  districts: DistrictEntry[]
): Promise<DistrictEntry[]> {
  return (await getActiveAdapter()).replaceAllCachedDistricts(districts);
}

export async function putCachedDistrict(district: DistrictEntry): Promise<void> {
  return (await getActiveAdapter()).putCachedDistrict(district);
}

export async function putCachedDistricts(districts: DistrictEntry[]): Promise<void> {
  return (await getActiveAdapter()).putCachedDistricts(districts);
}

export async function getAllCachedGeoLocations(): Promise<GeoLocationNode[]> {
  return (await getActiveAdapter()).getAllCachedGeoLocations();
}

export async function getCachedGeoLocationsByParent(parentId: string): Promise<GeoLocationNode[]> {
  return (await getActiveAdapter()).getCachedGeoLocationsByParent(parentId);
}

export async function getCachedGeoLocationsByGovernorate(
  governorateName: string
): Promise<GeoLocationNode[]> {
  return (await getActiveAdapter()).getCachedGeoLocationsByGovernorate(governorateName);
}

export async function putCachedGeoLocations(nodes: GeoLocationNode[]): Promise<void> {
  return (await getActiveAdapter()).putCachedGeoLocations(nodes);
}

export async function replaceAllCachedGeoLocations(
  nodes: GeoLocationNode[]
): Promise<GeoLocationNode[]> {
  return (await getActiveAdapter()).replaceAllCachedGeoLocations(nodes);
}

export async function deleteCachedGeoLocation(id: string): Promise<void> {
  return (await getActiveAdapter()).deleteCachedGeoLocation(id);
}

export async function replaceAllCachedChangeRequests(reqs: ChangeRequest[]): Promise<void> {
  return (await getActiveAdapter()).replaceAllCachedChangeRequests(reqs);
}

export async function getAllCachedChangeRequests(): Promise<ChangeRequest[]> {
  return (await getActiveAdapter()).getAllCachedChangeRequests();
}

export async function enqueueMutation(mutation: PendingMutation): Promise<void> {
  return (await getActiveAdapter()).enqueueMutation(mutation);
}

export async function getPendingMutations(): Promise<PendingMutation[]> {
  return (await getActiveAdapter()).getPendingMutations();
}

export async function removePendingMutation(id: string): Promise<void> {
  return (await getActiveAdapter()).removePendingMutation(id);
}

export async function updatePendingMutation(mutation: PendingMutation): Promise<void> {
  return (await getActiveAdapter()).updatePendingMutation(mutation);
}

export async function cacheSessionAccount(account: UserAccount): Promise<void> {
  return (await getActiveAdapter()).cacheSessionAccount(account);
}

export async function getCachedSessionAccount(): Promise<UserAccount | null> {
  return (await getActiveAdapter()).getCachedSessionAccount();
}

export async function clearUserSessionCache(): Promise<void> {
  // Clears only 'change_requests', 'pending_mutations', and 'session_cache'
  return (await getActiveAdapter()).clearUserSessionCache();
}

export async function clearSensitiveLocalCache(): Promise<void> {
  return (await getActiveAdapter()).clearSensitiveLocalCache();
}

export async function logTechnicalErrorSilently(context: string, error: unknown): Promise<void> {
  return (await getActiveAdapter()).logTechnicalErrorSilently(context, error);
}
