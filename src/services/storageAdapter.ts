import { Capacitor } from '@capacitor/core';
import type {
  ChangeRequest,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import type { SnapshotBundle } from './snapshotBundle';
import { SYNC_META_KEYS } from './sqliteSchema';

export type SyncCollectionKey = 'contacts' | 'geo' | 'districts';

export function mapCollectionToMetaKey(collection: SyncCollectionKey): string {
  if (collection === 'contacts') return SYNC_META_KEYS.LAST_SYNC_CONTACTS;
  if (collection === 'geo') return SYNC_META_KEYS.LAST_SYNC_GEO;
  return SYNC_META_KEYS.LAST_SYNC_DISTRICTS;
}

/**
 * Selects the native SQLite runtime strictly on Capacitor native platforms
 * and never when explicitly building the web target (VITE_BUILD_TARGET=web).
 */
export function isNativeSqliteRuntime(): boolean {
  const buildTarget =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_BUILD_TARGET
      : undefined;
  if (buildTarget === 'web') {
    return false;
  }
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export interface LocalStorageAdapter {
  readonly kind: 'sqlite' | 'indexeddb';

  ensureLocalDatabaseReady(): Promise<void>;
  exportLocalSnapshotBundleFile(): Promise<SnapshotBundle>;
  hasLocalDirectoryData(): Promise<boolean>;

  getSyncMetaValue(key: string): Promise<string | null>;
  setSyncMetaValue(key: string, value: string): Promise<void>;
  setSyncMetaValues(entries: Record<string, string>): Promise<void>;
  getLastSyncAt(collection: SyncCollectionKey): Promise<number>;
  setLastSyncAt(collection: SyncCollectionKey, timestamp: number): Promise<void>;

  mergeAndSaveContactsDelta(incomingContacts: Contact[]): Promise<Contact[]>;
  mergeAndSaveGeoDelta(incomingNodes: GeoLocationNode[]): Promise<GeoLocationNode[]>;
  mergeAndSaveDistrictsDelta(incomingDistricts: DistrictEntry[]): Promise<DistrictEntry[]>;

  getAllCachedContacts(): Promise<Contact[]>;
  replaceAllCachedContacts(contacts: Contact[]): Promise<Contact[]>;
  putCachedContact(contact: Contact): Promise<void>;
  deleteCachedContact(id: string): Promise<void>;

  getAllCachedDistricts(): Promise<DistrictEntry[]>;
  replaceAllCachedDistricts(districts: DistrictEntry[]): Promise<DistrictEntry[]>;
  putCachedDistrict(district: DistrictEntry): Promise<void>;
  putCachedDistricts(districts: DistrictEntry[]): Promise<void>;

  getAllCachedGeoLocations(): Promise<GeoLocationNode[]>;
  getCachedGeoLocationsByParent(parentId: string): Promise<GeoLocationNode[]>;
  getCachedGeoLocationsByGovernorate(governorateName: string): Promise<GeoLocationNode[]>;
  putCachedGeoLocations(nodes: GeoLocationNode[]): Promise<void>;
  replaceAllCachedGeoLocations(nodes: GeoLocationNode[]): Promise<GeoLocationNode[]>;
  deleteCachedGeoLocation(id: string): Promise<void>;

  replaceAllCachedChangeRequests(reqs: ChangeRequest[]): Promise<void>;
  getAllCachedChangeRequests(): Promise<ChangeRequest[]>;

  enqueueMutation(mutation: PendingMutation): Promise<void>;
  getPendingMutations(): Promise<PendingMutation[]>;
  removePendingMutation(id: string): Promise<void>;
  updatePendingMutation(mutation: PendingMutation): Promise<void>;

  cacheSessionAccount(account: UserAccount): Promise<void>;
  getCachedSessionAccount(): Promise<UserAccount | null>;
  clearUserSessionCache(): Promise<void>;
  clearSensitiveLocalCache(): Promise<void>;

  logTechnicalErrorSilently(context: string, error: unknown): Promise<void>;
}
