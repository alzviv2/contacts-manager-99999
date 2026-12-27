import type { Contact, DistrictEntry, GeoLocationNode } from '../types/contact';
import { downloadBlobFile } from '../utils/browserHelpers';
import { SYNC_META_KEYS } from './sqliteSchema';
import { mergeTimestampedRecords } from './syncMerge';

export interface SnapshotBundle {
  version: number;
  exportedAt: number;
  contacts: Contact[];
  geo_locations: GeoLocationNode[];
  districts: DistrictEntry[];
}

export interface SnapshotLocalStorageAdapter {
  getAllContactsRaw: () => Promise<Contact[]>;
  getAllGeoLocationsRaw: () => Promise<GeoLocationNode[]>;
  getAllDistrictsRaw: () => Promise<DistrictEntry[]>;
  getPendingTargetIds: () => Promise<Set<string>>;
  saveMergedContacts: (contacts: Contact[]) => Promise<void>;
  saveMergedGeoLocations: (nodes: GeoLocationNode[]) => Promise<void>;
  saveMergedDistricts: (districts: DistrictEntry[]) => Promise<void>;
  getSyncMetaValue: (key: string) => Promise<string | null>;
  setSyncMetaValues: (entries: Record<string, string>) => Promise<void>;
}

/**
 * Validates whether a parsed JSON payload is a valid SnapshotBundle.
 */
export function isValidSnapshotBundle(raw: unknown): raw is SnapshotBundle {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<SnapshotBundle>;
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version) || obj.version <= 0) {
    return false;
  }
  if (typeof obj.exportedAt !== 'number' || !Number.isFinite(obj.exportedAt) || obj.exportedAt <= 0) {
    return false;
  }
  return (
    Array.isArray(obj.contacts) &&
    Array.isArray(obj.geo_locations) &&
    Array.isArray(obj.districts)
  );
}

/**
 * Computes merged snapshot records without deleting newer local records and while respecting deleted: true.
 */
export function mergeSnapshotIntoLocal(
  snapshot: SnapshotBundle,
  localContacts: Contact[],
  localGeo: GeoLocationNode[],
  localDistricts: DistrictEntry[],
  pendingTargetIds: Set<string> = new Set()
): {
  contacts: Contact[];
  geo_locations: GeoLocationNode[];
  districts: DistrictEntry[];
} {
  return {
    contacts: mergeTimestampedRecords(snapshot.contacts, localContacts, pendingTargetIds),
    geo_locations: mergeTimestampedRecords(snapshot.geo_locations, localGeo, pendingTargetIds),
    districts: mergeTimestampedRecords(snapshot.districts, localDistricts, pendingTargetIds),
  };
}

/**
 * Builds an unencrypted snapshot.json strictly from local storage (zero Firestore reads).
 */
export async function buildLocalSnapshotBundle(
  adapter: Pick<
    SnapshotLocalStorageAdapter,
    'getAllContactsRaw' | 'getAllGeoLocationsRaw' | 'getAllDistrictsRaw' | 'getSyncMetaValue'
  >
): Promise<SnapshotBundle> {
  const [contacts, geo_locations, districts, prevVersionRaw] = await Promise.all([
    adapter.getAllContactsRaw(),
    adapter.getAllGeoLocationsRaw(),
    adapter.getAllDistrictsRaw(),
    adapter.getSyncMetaValue(SYNC_META_KEYS.SNAPSHOT_VERSION),
  ]);

  const now = Date.now();
  const prevVersion = Number(prevVersionRaw) || 0;
  // Monotonic integer version ensures newly exported snapshots always exceed older embedded versions
  const version = Math.max(Math.floor(now / 1000), prevVersion + 1);

  return {
    version,
    exportedAt: now,
    contacts,
    geo_locations,
    districts,
  };
}

/**
 * Triggers browser/WebView download of unencrypted snapshot.json built from local storage only.
 */
export async function downloadSnapshotBundleFile(
  adapter: Pick<
    SnapshotLocalStorageAdapter,
    'getAllContactsRaw' | 'getAllGeoLocationsRaw' | 'getAllDistrictsRaw' | 'getSyncMetaValue'
  >
): Promise<SnapshotBundle> {
  const bundle = await buildLocalSnapshotBundle(adapter);
  const json = JSON.stringify(bundle);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  downloadBlobFile(blob, 'snapshot.json');
  return bundle;
}

/**
 * Imports bundled ./snapshot.json on first launch or whenever snapshot.version > stored snapshot_version.
 * - Newer updatedAt wins; never deletes newer local records.
 * - Respects deleted: true.
 * - Sets lastSyncAt per collection to snapshot.exportedAt (NOT install time).
 * - Silently skips if snapshot.json does not exist.
 */
export async function importEmbeddedSnapshotIfNeeded(
  adapter: SnapshotLocalStorageAdapter,
  snapshotUrl = './snapshot.json'
): Promise<{ imported: boolean; version?: number; exportedAt?: number; skippedReason?: string }> {
  if (typeof fetch !== 'function') {
    return { imported: false, skippedReason: 'no_fetch' };
  }

  let response: Response;
  try {
    response = await fetch(snapshotUrl, { cache: 'no-cache' });
  } catch {
    return { imported: false, skippedReason: 'snapshot_unavailable' };
  }

  if (!response.ok) {
    return { imported: false, skippedReason: 'snapshot_not_found' };
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    // Vite SPA fallback returned index.html because snapshot.json is absent
    return { imported: false, skippedReason: 'snapshot_absent_html_fallback' };
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return { imported: false, skippedReason: 'invalid_json' };
  }

  if (!isValidSnapshotBundle(parsed)) {
    return { imported: false, skippedReason: 'invalid_schema' };
  }

  const storedVersionRaw = await adapter.getSyncMetaValue(SYNC_META_KEYS.SNAPSHOT_VERSION);
  const storedVersion = Number(storedVersionRaw) || 0;
  if (parsed.version <= storedVersion) {
    return {
      imported: false,
      version: parsed.version,
      exportedAt: parsed.exportedAt,
      skippedReason: 'already_imported_version',
    };
  }

  const [localContacts, localGeo, localDistricts, pendingTargetIds] = await Promise.all([
    adapter.getAllContactsRaw(),
    adapter.getAllGeoLocationsRaw(),
    adapter.getAllDistrictsRaw(),
    adapter.getPendingTargetIds(),
  ]);

  const merged = mergeSnapshotIntoLocal(
    parsed,
    localContacts,
    localGeo,
    localDistricts,
    pendingTargetIds
  );

  await adapter.saveMergedContacts(merged.contacts);
  await adapter.saveMergedGeoLocations(merged.geo_locations);
  await adapter.saveMergedDistricts(merged.districts);

  // Set lastSyncAt per collection to snapshot.exportedAt (NEVER install time)
  const exportedAtStr = String(parsed.exportedAt);
  await adapter.setSyncMetaValues({
    [SYNC_META_KEYS.SNAPSHOT_VERSION]: String(parsed.version),
    [SYNC_META_KEYS.SNAPSHOT_EXPORTED_AT]: exportedAtStr,
    [SYNC_META_KEYS.LAST_SYNC_CONTACTS]: exportedAtStr,
    [SYNC_META_KEYS.LAST_SYNC_GEO]: exportedAtStr,
    [SYNC_META_KEYS.LAST_SYNC_DISTRICTS]: exportedAtStr,
  });

  return {
    imported: true,
    version: parsed.version,
    exportedAt: parsed.exportedAt,
  };
}
