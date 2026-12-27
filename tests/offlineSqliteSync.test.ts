import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildContactUpsertStatement,
  buildDistrictUpsertStatement,
  buildGeoUpsertStatement,
  getConservativeMigrationStatements,
  SQLITE_SCHEMA_STATEMENTS,
  SQLITE_SCHEMA_VERSION,
  SYNC_META_KEYS,
} from '../src/services/sqliteSchema';
import { verifyMigrationCounts } from '../src/services/idbToSqliteMigration';
import {
  buildLocalSnapshotBundle,
  importEmbeddedSnapshotIfNeeded,
  isValidSnapshotBundle,
  mergeSnapshotIntoLocal,
  type SnapshotBundle,
  type SnapshotLocalStorageAdapter,
} from '../src/services/snapshotBundle';
import {
  computeDeltaCursorMillis,
  filterActiveRecords,
  mergeTimestampedRecords,
} from '../src/services/syncMerge';
import { computeRetryDelayMs, MAX_RETRY_ATTEMPTS } from '../src/services/syncService';
import type { Contact, DistrictEntry, GeoLocationNode } from '../src/types/contact';

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 'c_1',
    name: 'أحمد محمد',
    batchNumber: '41',
    country: 'اليمن',
    governorate: 'صنعاء',
    district: 'السبعين',
    subDistrict: '',
    village: '',
    street: 'شارع تعز',
    phones: ['777123456'],
    normalizedPhones: ['777123456'],
    version: 1,
    createdBy: 'u_admin',
    updatedBy: 'u_admin',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeGeo(overrides: Partial<GeoLocationNode> = {}): GeoLocationNode {
  return {
    id: 'geo_1',
    level: 'governorate',
    name: 'حجة',
    normalizedName: 'حجه',
    parentId: '',
    country: 'اليمن',
    governorateName: 'حجة',
    createdBy: 'u_admin',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeDistrict(overrides: Partial<DistrictEntry> = {}): DistrictEntry {
  return {
    id: 'dist_1',
    country: 'اليمن',
    governorate: 'حجة',
    name: 'حجة',
    entryType: 'district',
    createdBy: 'u_admin',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

test('SQLite schema defines required tables, indexes, and conservative non-destructive migrations', () => {
  const joined = SQLITE_SCHEMA_STATEMENTS.join('\n');
  for (const table of ['contacts', 'geo_locations', 'districts', 'sync_queue', 'sync_meta']) {
    assert.match(joined, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
  }
  for (const idx of [
    'idx_contacts_updatedAt',
    'idx_contacts_deleted',
    'idx_contacts_name',
    'idx_contacts_phone',
    'idx_geo_level',
    'idx_geo_parentId',
    'idx_geo_updatedAt',
    'idx_geo_deleted',
    'idx_districts_updatedAt',
    'idx_districts_deleted',
    'idx_sync_queue_createdAt',
  ]) {
    assert.match(joined, new RegExp(`CREATE INDEX IF NOT EXISTS ${idx}\\b`));
  }
  assert.doesNotMatch(joined, /DROP TABLE/i);
  assert.doesNotMatch(joined, /DELETE FROM/i);

  const initialMigration = getConservativeMigrationStatements(0);
  assert.ok(initialMigration.length > SQLITE_SCHEMA_STATEMENTS.length);
  const upToDate = getConservativeMigrationStatements(SQLITE_SCHEMA_VERSION);
  assert.equal(upToDate.length, 0);

  const cStmt = buildContactUpsertStatement(makeContact({ deleted: true }));
  assert.equal(cStmt.values?.[6], 1);
  const gStmt = buildGeoUpsertStatement(makeGeo({ deleted: false }));
  assert.equal(gStmt.values?.[7], 0);
  const dStmt = buildDistrictUpsertStatement(makeDistrict({ deleted: true }));
  assert.equal(dStmt.values?.[5], 1);
});

test('Migration count verification blocks clearing IndexedDB on any mismatch', () => {
  const okRes = verifyMigrationCounts(
    { contacts: 10, districts: 2, geoLocations: 5, pendingMutations: 1, changeRequests: 0, sessionCached: 1 },
    { contacts: 10, districts: 2, geoLocations: 5, pendingMutations: 1, changeRequests: 0, sessionCached: 1 }
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.mismatches.length, 0);

  const badRes = verifyMigrationCounts(
    { contacts: 10, districts: 2, geoLocations: 5, pendingMutations: 1, changeRequests: 0, sessionCached: 1 },
    { contacts: 9, districts: 2, geoLocations: 5, pendingMutations: 1, changeRequests: 0, sessionCached: 1 }
  );
  assert.equal(badRes.ok, false);
  assert.equal(badRes.mismatches.length, 1);
});

test('Snapshot merge preserves newer local records, respects deleted: true, and sets lastSyncAt = exportedAt', async () => {
  const localContacts = [
    makeContact({ id: 'c_newer_local', name: 'محلي أحدث', updatedAt: 5000 }),
    makeContact({ id: 'c_older_local', name: 'قديم', updatedAt: 1000 }),
    makeContact({ id: 'c_pending_local', name: 'معدل محليا معلق', updatedAt: 1000 }),
  ];
  const snapshot: SnapshotBundle = {
    version: 10,
    exportedAt: 4000,
    contacts: [
      makeContact({ id: 'c_newer_local', name: 'لقطة أقدم', updatedAt: 3000 }),
      makeContact({ id: 'c_older_local', name: 'محدث من اللقطة', updatedAt: 3500 }),
      makeContact({ id: 'c_deleted_snap', name: 'محذوف', updatedAt: 3900, deleted: true }),
      makeContact({ id: 'c_pending_local', name: 'من اللقطة', updatedAt: 3900 }),
    ],
    geo_locations: [makeGeo({ id: 'geo_snap', updatedAt: 3800 })],
    districts: [makeDistrict({ id: 'dist_snap', updatedAt: 3800 })],
  };
  assert.equal(isValidSnapshotBundle(snapshot), true);

  const merged = mergeSnapshotIntoLocal(
    snapshot,
    localContacts,
    [],
    [],
    new Set(['c_pending_local'])
  );

  const byId = new Map(merged.contacts.map((c) => [c.id, c]));
  assert.equal(byId.get('c_newer_local')?.name, 'محلي أحدث');
  assert.equal(byId.get('c_older_local')?.name, 'محدث من اللقطة');
  assert.equal(byId.get('c_deleted_snap')?.deleted, true);
  assert.equal(byId.get('c_pending_local')?.name, 'معدل محليا معلق');

  const activeOnly = filterActiveRecords(merged.contacts);
  assert.equal(activeOnly.some((c) => c.id === 'c_deleted_snap'), false);

  // Build snapshot strictly from local adapter
  const metaStore = new Map<string, string>();
  let savedContacts: Contact[] = [...localContacts];
  let savedGeo: GeoLocationNode[] = [];
  let savedDist: DistrictEntry[] = [];

  const adapter: SnapshotLocalStorageAdapter = {
    getAllContactsRaw: async () => savedContacts,
    getAllGeoLocationsRaw: async () => savedGeo,
    getAllDistrictsRaw: async () => savedDist,
    getPendingTargetIds: async () => new Set(['c_pending_local']),
    saveMergedContacts: async (list) => {
      savedContacts = list;
    },
    saveMergedGeoLocations: async (list) => {
      savedGeo = list;
    },
    saveMergedDistricts: async (list) => {
      savedDist = list;
    },
    getSyncMetaValue: async (key) => metaStore.get(key) ?? null,
    setSyncMetaValues: async (entries) => {
      for (const [k, v] of Object.entries(entries)) {
        metaStore.set(k, v);
      }
    },
  };

  const built = await buildLocalSnapshotBundle(adapter);
  assert.ok(built.version > 0);
  assert.equal(built.contacts.length, 3);

  // Mock fetch to verify importEmbeddedSnapshotIfNeeded sets lastSyncAt = snapshot.exportedAt
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(snapshot), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    const res = await importEmbeddedSnapshotIfNeeded(adapter, './snapshot.json');
    assert.equal(res.imported, true);
    assert.equal(metaStore.get(SYNC_META_KEYS.SNAPSHOT_VERSION), '10');
    assert.equal(metaStore.get(SYNC_META_KEYS.LAST_SYNC_CONTACTS), '4000');
    assert.equal(metaStore.get(SYNC_META_KEYS.LAST_SYNC_GEO), '4000');
    assert.equal(metaStore.get(SYNC_META_KEYS.LAST_SYNC_DISTRICTS), '4000');

    // Second run with same version skips cleanly
    const res2 = await importEmbeddedSnapshotIfNeeded(adapter, './snapshot.json');
    assert.equal(res2.imported, false);
    assert.equal(res2.skippedReason, 'already_imported_version');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Delta cursor overlap window and mergeTimestampedRecords soft-delete rules', () => {
  assert.equal(computeDeltaCursorMillis(0), 0);
  assert.equal(computeDeltaCursorMillis(3000), 0);
  assert.equal(computeDeltaCursorMillis(20000), 15000);

  const local = [makeContact({ id: 'c_1', updatedAt: 1000, deleted: false })];
  const incoming = [makeContact({ id: 'c_1', updatedAt: 1000, deleted: true })];
  const merged = mergeTimestampedRecords(incoming, local);
  assert.equal(merged[0]?.deleted, true);
  assert.equal(filterActiveRecords(merged).length, 0);
});

test('Background sync uses exponential backoff and capped retry limit', () => {
  assert.ok(MAX_RETRY_ATTEMPTS >= 5);
  assert.equal(computeRetryDelayMs(0), 5000);
  assert.equal(computeRetryDelayMs(1), 15000);
  assert.equal(computeRetryDelayMs(2), 45000);
  assert.ok(computeRetryDelayMs(10) <= 5 * 60 * 1000);
});
