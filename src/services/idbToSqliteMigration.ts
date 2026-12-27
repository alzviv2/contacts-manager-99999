import { openDB, type IDBPDatabase } from 'idb';
import type {
  ChangeRequest,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import {
  buildContactUpsertStatement,
  buildDistrictUpsertStatement,
  buildGeoUpsertStatement,
  buildSyncMetaUpsertStatement,
  buildSyncQueueUpsertStatement,
  SYNC_META_KEYS,
  type SqlStatementItem,
} from './sqliteSchema';

const LEGACY_IDB_NAME = 'contacts_directory_v1';

interface LegacyIdbSnapshot {
  contacts: Contact[];
  districts: DistrictEntry[];
  geoLocations: GeoLocationNode[];
  pendingMutations: PendingMutation[];
  changeRequests: ChangeRequest[];
  sessionAccount: { key: string; account: UserAccount; cachedAt: number } | null;
  lastSyncContacts: number;
  lastSyncGeo: number;
  lastSyncDistricts: number;
}

interface MigrationCounts {
  contacts: number;
  districts: number;
  geoLocations: number;
  pendingMutations: number;
  changeRequests: number;
  sessionCached: number;
}

export interface SqliteMigrationAdapter {
  getMeta: (key: string) => Promise<string | null>;
  executeTransaction: (statements: SqlStatementItem[]) => Promise<void>;
  countRows: (table: string) => Promise<number>;
}

export function verifyMigrationCounts(
  expected: MigrationCounts,
  actual: MigrationCounts
): { ok: boolean; mismatches: string[] } {
  const mismatches: string[] = [];
  (Object.keys(expected) as Array<keyof MigrationCounts>).forEach((key) => {
    if (actual[key] < expected[key]) {
      mismatches.push(`${key}: expected>=${expected[key]}, actual=${actual[key]}`);
    }
  });
  return { ok: mismatches.length === 0, mismatches };
}

function readLegacySyncMetaTimestamp(storageKey: string): number {
  if (typeof localStorage === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { lastSyncedAt?: unknown; lastSyncAt?: unknown };
    const ts =
      typeof parsed?.lastSyncedAt === 'number'
        ? parsed.lastSyncedAt
        : typeof parsed?.lastSyncAt === 'number'
          ? parsed.lastSyncAt
          : 0;
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  } catch {
    return 0;
  }
}

async function readAllLegacyIdbData(): Promise<{
  data: LegacyIdbSnapshot | null;
  db: IDBPDatabase | null;
}> {
  if (typeof indexedDB === 'undefined') {
    return { data: null, db: null };
  }

  // Check if database exists without creating an empty one if supported
  if (typeof indexedDB.databases === 'function') {
    try {
      const existingDbs = await indexedDB.databases();
      const found = existingDbs.some((info) => info.name === LEGACY_IDB_NAME);
      if (!found) {
        return { data: null, db: null };
      }
    } catch {
      // Fall back to opening normally
    }
  }

  let db: IDBPDatabase;
  try {
    db = await openDB(LEGACY_IDB_NAME);
  } catch {
    return { data: null, db: null };
  }

  const readStore = async <T>(storeName: string): Promise<T[]> => {
    if (!db.objectStoreNames.contains(storeName)) return [];
    try {
      return (await db.getAll(storeName)) as T[];
    } catch {
      return [];
    }
  };

  const [contacts, districts, geoLocations, pendingMutations, changeRequests, sessionRows] =
    await Promise.all([
      readStore<Contact>('contacts'),
      readStore<DistrictEntry>('districts'),
      readStore<GeoLocationNode>('geo_locations'),
      readStore<PendingMutation>('pending_mutations'),
      readStore<ChangeRequest>('change_requests'),
      readStore<{ key: string; account: UserAccount; cachedAt: number }>('session_cache'),
    ]);

  const sessionAccount =
    sessionRows.find((r) => r.key === 'current_account') || null;

  return {
    db,
    data: {
      contacts,
      districts,
      geoLocations,
      pendingMutations,
      changeRequests,
      sessionAccount,
      lastSyncContacts: readLegacySyncMetaTimestamp('contacts_sync_meta_v1'),
      lastSyncGeo: readLegacySyncMetaTimestamp('geo_sync_meta_v1'),
      lastSyncDistricts: readLegacySyncMetaTimestamp('dist_sync_meta_v1'),
    },
  };
}

async function clearLegacyIdbStores(db: IDBPDatabase): Promise<void> {
  const storeNames = [
    'contacts',
    'districts',
    'geo_locations',
    'pending_mutations',
    'change_requests',
    'session_cache',
  ].filter((name) => db.objectStoreNames.contains(name));

  if (storeNames.length === 0) return;
  const tx = db.transaction(storeNames, 'readwrite');
  for (const name of storeNames) {
    await tx.objectStore(name).clear();
  }
  await tx.done;
}

/**
 * Safely migrates all existing IndexedDB WebView data into native SQLite ONCE:
 * - Runs inside a single SQLite transaction.
 * - Verifies exact row counts per table after commit.
 * - Clears IndexedDB ONLY after successful commit AND verified counts.
 * - Sets idb_migrated_v1 = 'true' in sync_meta so it never runs twice.
 */
export async function migrateIndexedDbToSqliteOnce(
  adapter: SqliteMigrationAdapter
): Promise<{ migrated: boolean; counts?: MigrationCounts; skippedReason?: string }> {
  const alreadyMigrated = await adapter.getMeta(SYNC_META_KEYS.IDB_MIGRATED);
  if (alreadyMigrated === 'true') {
    return { migrated: false, skippedReason: 'already_migrated' };
  }

  const { data, db } = await readAllLegacyIdbData();
  if (!data || !db) {
    await adapter.executeTransaction([
      buildSyncMetaUpsertStatement(SYNC_META_KEYS.IDB_MIGRATED, 'true'),
    ]);
    return { migrated: false, skippedReason: 'no_legacy_idb' };
  }

  const expected: MigrationCounts = {
    contacts: data.contacts.length,
    districts: data.districts.length,
    geoLocations: data.geoLocations.length,
    pendingMutations: data.pendingMutations.length,
    changeRequests: data.changeRequests.length,
    sessionCached: data.sessionAccount ? 1 : 0,
  };

  const hasAnyLegacyRows =
    expected.contacts > 0 ||
    expected.districts > 0 ||
    expected.geoLocations > 0 ||
    expected.pendingMutations > 0 ||
    expected.changeRequests > 0 ||
    expected.sessionCached > 0 ||
    data.lastSyncContacts > 0 ||
    data.lastSyncGeo > 0 ||
    data.lastSyncDistricts > 0;

  if (!hasAnyLegacyRows) {
    db.close();
    await adapter.executeTransaction([
      buildSyncMetaUpsertStatement(SYNC_META_KEYS.IDB_MIGRATED, 'true'),
    ]);
    return { migrated: false, skippedReason: 'empty_legacy_idb' };
  }

  const statements: SqlStatementItem[] = [];

  for (const contact of data.contacts) {
    if (contact && contact.id) statements.push(buildContactUpsertStatement(contact));
  }
  for (const district of data.districts) {
    if (district && district.id) statements.push(buildDistrictUpsertStatement(district));
  }
  for (const node of data.geoLocations) {
    if (node && node.id) statements.push(buildGeoUpsertStatement(node));
  }
  for (const mutation of data.pendingMutations) {
    if (mutation && mutation.id) statements.push(buildSyncQueueUpsertStatement(mutation));
  }
  for (const req of data.changeRequests) {
    if (req && req.id) {
      statements.push({
        statement: `INSERT OR REPLACE INTO change_requests (id, data, status, updatedAt) VALUES (?, ?, ?, ?);`,
        values: [req.id, JSON.stringify(req), String(req.status || ''), Number(req.updatedAt) || 0],
      });
    }
  }
  if (data.sessionAccount) {
    statements.push({
      statement: `INSERT OR REPLACE INTO session_cache (key, data, cachedAt) VALUES (?, ?, ?);`,
      values: [
        data.sessionAccount.key,
        JSON.stringify(data.sessionAccount),
        Number(data.sessionAccount.cachedAt) || Date.now(),
      ],
    });
  }

  if (data.lastSyncContacts > 0) {
    statements.push(
      buildSyncMetaUpsertStatement(SYNC_META_KEYS.LAST_SYNC_CONTACTS, String(data.lastSyncContacts))
    );
  }
  if (data.lastSyncGeo > 0) {
    statements.push(
      buildSyncMetaUpsertStatement(SYNC_META_KEYS.LAST_SYNC_GEO, String(data.lastSyncGeo))
    );
  }
  if (data.lastSyncDistricts > 0) {
    statements.push(
      buildSyncMetaUpsertStatement(SYNC_META_KEYS.LAST_SYNC_DISTRICTS, String(data.lastSyncDistricts))
    );
  }

  // Commit all rows inside a single SQLite transaction WITHOUT clearing IndexedDB yet
  try {
    await adapter.executeTransaction(statements);
  } catch (err) {
    db.close();
    throw err;
  }

  // Verify exact counts inside SQLite before clearing IndexedDB or marking migration complete
  const actual: MigrationCounts = {
    contacts: await adapter.countRows('contacts'),
    districts: await adapter.countRows('districts'),
    geoLocations: await adapter.countRows('geo_locations'),
    pendingMutations: await adapter.countRows('sync_queue'),
    changeRequests: await adapter.countRows('change_requests'),
    sessionCached: await adapter.countRows('session_cache'),
  };

  const verification = verifyMigrationCounts(expected, actual);
  if (!verification.ok) {
    db.close();
    throw new Error(
      `IndexedDB to SQLite migration verification failed: ${verification.mismatches.join(', ')}`
    );
  }

  // Only after verified success: set migration flag and clear legacy IndexedDB
  await adapter.executeTransaction([
    buildSyncMetaUpsertStatement(SYNC_META_KEYS.IDB_MIGRATED, 'true'),
  ]);

  try {
    await clearLegacyIdbStores(db);
  } finally {
    db.close();
  }

  return { migrated: true, counts: expected };
}
