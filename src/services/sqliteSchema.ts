import type {
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
} from '../types/contact';

export const SQLITE_DATABASE_NAME = 'contacts_manager_sqlite';
export const SQLITE_SCHEMA_VERSION = 1;

export interface SqlStatementItem {
  statement: string;
  values?: unknown[];
}

export const SQLITE_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );`,

  `CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    governorateName TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_contacts_updatedAt ON contacts(updatedAt);`,
  `CREATE INDEX IF NOT EXISTS idx_contacts_deleted ON contacts(deleted);`,
  `CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts(name);`,
  `CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone);`,
  `CREATE INDEX IF NOT EXISTS idx_contacts_governorate ON contacts(governorateName);`,

  `CREATE TABLE IF NOT EXISTS geo_locations (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT '',
    parentId TEXT NOT NULL DEFAULT '',
    governorateName TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_geo_updatedAt ON geo_locations(updatedAt);`,
  `CREATE INDEX IF NOT EXISTS idx_geo_deleted ON geo_locations(deleted);`,
  `CREATE INDEX IF NOT EXISTS idx_geo_level ON geo_locations(level);`,
  `CREATE INDEX IF NOT EXISTS idx_geo_parentId ON geo_locations(parentId);`,
  `CREATE INDEX IF NOT EXISTS idx_geo_name ON geo_locations(name);`,
  `CREATE INDEX IF NOT EXISTS idx_geo_governorate ON geo_locations(governorateName);`,

  `CREATE TABLE IF NOT EXISTS districts (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    governorateName TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_districts_updatedAt ON districts(updatedAt);`,
  `CREATE INDEX IF NOT EXISTS idx_districts_deleted ON districts(deleted);`,
  `CREATE INDEX IF NOT EXISTS idx_districts_name ON districts(name);`,
  `CREATE INDEX IF NOT EXISTS idx_districts_governorate ON districts(governorateName);`,

  `CREATE TABLE IF NOT EXISTS sync_queue (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    createdAt INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_sync_queue_createdAt ON sync_queue(createdAt);`,

  `CREATE TABLE IF NOT EXISTS change_requests (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_change_requests_status ON change_requests(status);`,

  `CREATE TABLE IF NOT EXISTS session_cache (
    key TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    cachedAt INTEGER NOT NULL DEFAULT 0
  );`,

  `CREATE TABLE IF NOT EXISTS technical_logs (
    id TEXT PRIMARY KEY NOT NULL,
    context TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    timestamp INTEGER NOT NULL DEFAULT 0
  );`,
];

export const SYNC_META_KEYS = {
  SCHEMA_VERSION: 'sqlite_schema_version',
  IDB_MIGRATED: 'idb_migrated_v1',
  SNAPSHOT_VERSION: 'snapshot_version',
  SNAPSHOT_EXPORTED_AT: 'snapshot_exported_at',
  LAST_SYNC_CONTACTS: 'lastSyncAt_contacts',
  LAST_SYNC_GEO: 'lastSyncAt_geo',
  LAST_SYNC_DISTRICTS: 'lastSyncAt_districts',
} as const;

function toNumericTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      const ms = maybeTs.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000;
    }
  }
  return 0;
}

export function buildContactUpsertStatement(contact: Contact): SqlStatementItem {
  const phonesJoined = Array.isArray(contact.normalizedPhones) && contact.normalizedPhones.length > 0
    ? contact.normalizedPhones.join(' ')
    : Array.isArray(contact.phones)
      ? contact.phones.join(' ')
      : '';
  return {
    statement: `INSERT OR REPLACE INTO contacts (id, data, name, phone, governorateName, updatedAt, deleted) VALUES (?, ?, ?, ?, ?, ?, ?);`,
    values: [
      contact.id,
      JSON.stringify(contact),
      String(contact.name || ''),
      phonesJoined,
      String(contact.governorate || ''),
      toNumericTimestamp(contact.updatedAt),
      contact.deleted === true ? 1 : 0,
    ],
  };
}

export function buildGeoUpsertStatement(node: GeoLocationNode): SqlStatementItem {
  return {
    statement: `INSERT OR REPLACE INTO geo_locations (id, data, name, level, parentId, governorateName, updatedAt, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    values: [
      node.id,
      JSON.stringify(node),
      String(node.name || ''),
      String(node.level || ''),
      String(node.parentId || ''),
      String(node.governorateName || ''),
      toNumericTimestamp(node.updatedAt),
      node.deleted === true ? 1 : 0,
    ],
  };
}

export function buildDistrictUpsertStatement(district: DistrictEntry): SqlStatementItem {
  return {
    statement: `INSERT OR REPLACE INTO districts (id, data, name, governorateName, updatedAt, deleted) VALUES (?, ?, ?, ?, ?, ?);`,
    values: [
      district.id,
      JSON.stringify(district),
      String(district.name || ''),
      String(district.governorate || ''),
      toNumericTimestamp(district.updatedAt),
      district.deleted === true ? 1 : 0,
    ],
  };
}

export function buildSyncQueueUpsertStatement(mutation: PendingMutation): SqlStatementItem {
  const createdAt = toNumericTimestamp(mutation.createdAt);
  return {
    statement: `INSERT OR REPLACE INTO sync_queue (id, data, createdAt, updatedAt) VALUES (?, ?, ?, ?);`,
    values: [mutation.id, JSON.stringify(mutation), createdAt, createdAt],
  };
}

export function buildSyncMetaUpsertStatement(key: string, value: string): SqlStatementItem {
  return {
    statement: `INSERT OR REPLACE INTO sync_meta (key, value, updatedAt) VALUES (?, ?, ?);`,
    values: [key, value, Date.now()],
  };
}

export function parseJsonRow<T>(row: Record<string, unknown>): T | null {
  const raw = row.data;
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Returns non-destructive schema migration statements to bring storedVersion up to SQLITE_SCHEMA_VERSION.
 * Never drops tables or deletes existing rows.
 */
export function getConservativeMigrationStatements(storedVersion: number): SqlStatementItem[] {
  const statements: SqlStatementItem[] = [];
  if (storedVersion < 1) {
    for (const ddl of SQLITE_SCHEMA_STATEMENTS) {
      statements.push({ statement: ddl });
    }
    statements.push(
      buildSyncMetaUpsertStatement(
        SYNC_META_KEYS.SCHEMA_VERSION,
        String(SQLITE_SCHEMA_VERSION)
      )
    );
  }
  return statements;
}
