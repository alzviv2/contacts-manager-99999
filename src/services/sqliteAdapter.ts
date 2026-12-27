import type { CapacitorSQLitePlugin } from '@capacitor-community/sqlite';
import type {
  ChangeRequest,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import {
  migrateIndexedDbToSqliteOnce,
  type SqliteMigrationAdapter,
} from './idbToSqliteMigration';
import {
  downloadSnapshotBundleFile,
  importEmbeddedSnapshotIfNeeded,
  type SnapshotBundle,
  type SnapshotLocalStorageAdapter,
} from './snapshotBundle';
import {
  buildContactUpsertStatement,
  buildDistrictUpsertStatement,
  buildGeoUpsertStatement,
  buildSyncMetaUpsertStatement,
  buildSyncQueueUpsertStatement,
  getConservativeMigrationStatements,
  parseJsonRow,
  SQLITE_DATABASE_NAME,
  SQLITE_SCHEMA_STATEMENTS,
  SQLITE_SCHEMA_VERSION,
  SYNC_META_KEYS,
  type SqlStatementItem,
} from './sqliteSchema';
import {
  isNativeSqliteRuntime,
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

export interface SqliteDriver {
  ensureInitialized(): Promise<void>;
  executeSet(statements: SqlStatementItem[], transaction?: boolean): Promise<void>;
  run(statement: string, values?: unknown[]): Promise<void>;
  query<T extends Record<string, unknown>>(statement: string, values?: unknown[]): Promise<T[]>;
}

let cachedPlugin: CapacitorSQLitePlugin | null = null;

async function loadCapacitorSqlitePlugin(): Promise<CapacitorSQLitePlugin> {
  if (!isNativeSqliteRuntime()) {
    throw new Error('SQLite plugin is only available on native platforms.');
  }
  if (!cachedPlugin) {
    // Dynamic import strictly inside the native branch so web builds never bundle it
    const mod = await import('@capacitor-community/sqlite');
    cachedPlugin = mod.CapacitorSQLite;
  }
  return cachedPlugin;
}

function createNativeSqliteDriver(): SqliteDriver {
  let initPromise: Promise<void> | null = null;

  const execSet = async (statements: SqlStatementItem[], transaction = true): Promise<void> => {
    if (statements.length === 0) return;
    const sqlite = await loadCapacitorSqlitePlugin();
    await sqlite.executeSet({
      database: SQLITE_DATABASE_NAME,
      set: statements.map((s) => ({
        statement: s.statement,
        values: s.values ?? [],
      })),
      transaction,
    });
  };

  const runStmt = async (statement: string, values: unknown[] = []): Promise<void> => {
    const sqlite = await loadCapacitorSqlitePlugin();
    await sqlite.run({
      database: SQLITE_DATABASE_NAME,
      statement,
      values,
      transaction: true,
    });
  };

  const queryRows = async <T extends Record<string, unknown>>(
    statement: string,
    values: unknown[] = []
  ): Promise<T[]> => {
    const sqlite = await loadCapacitorSqlitePlugin();
    const res = await sqlite.query({
      database: SQLITE_DATABASE_NAME,
      statement,
      values,
    });
    return Array.isArray(res.values) ? (res.values as T[]) : [];
  };

  const ensureInitialized = async (): Promise<void> => {
    if (!initPromise) {
      initPromise = (async () => {
        const sqlite = await loadCapacitorSqlitePlugin();
        try {
          await sqlite.createConnection({
            database: SQLITE_DATABASE_NAME,
            encrypted: false,
            mode: 'no-encryption',
            version: SQLITE_SCHEMA_VERSION,
            readonly: false,
          });
        } catch {
          // Connection may already exist across hot reloads / resume
        }

        const isOpenRes = await sqlite.isDBOpen({ database: SQLITE_DATABASE_NAME });
        if (!isOpenRes.result) {
          await sqlite.open({ database: SQLITE_DATABASE_NAME });
        }

        // Ensure core tables exist first (non-destructive)
        await execSet(
          SQLITE_SCHEMA_STATEMENTS.map((statement) => ({ statement })),
          true
        );

        // Read schema version conservatively and apply any future migrations
        const metaRows = await queryRows<{ value?: string }>(
          `SELECT value FROM sync_meta WHERE key = ? LIMIT 1;`,
          [SYNC_META_KEYS.SCHEMA_VERSION]
        );
        const storedVersion =
          metaRows.length > 0 && metaRows[0]?.value ? Number(metaRows[0].value) || 0 : 0;
        const migrationStatements = getConservativeMigrationStatements(storedVersion);
        if (migrationStatements.length > 0) {
          await execSet(migrationStatements, true);
        }

        // One-time safe migration from legacy WebView IndexedDB -> SQLite
        const migrationAdapter: SqliteMigrationAdapter = {
          getMeta: async (key: string) => {
            const rows = await queryRows<{ value?: string }>(
              `SELECT value FROM sync_meta WHERE key = ? LIMIT 1;`,
              [key]
            );
            return rows.length > 0 && typeof rows[0]?.value === 'string'
              ? rows[0].value
              : null;
          },
          executeTransaction: async (statements: SqlStatementItem[]) => {
            await execSet(statements, true);
          },
          countRows: async (table: string) => {
            const allowedTables = new Set([
              'contacts',
              'districts',
              'geo_locations',
              'sync_queue',
              'change_requests',
              'session_cache',
            ]);
            if (!allowedTables.has(table)) return 0;
            const rows = await queryRows<{ cnt?: number }>(
              `SELECT COUNT(*) AS cnt FROM ${table};`
            );
            return Number(rows[0]?.cnt) || 0;
          },
        };

        await migrateIndexedDbToSqliteOnce(migrationAdapter);
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  };

  return {
    ensureInitialized,
    executeSet: execSet,
    run: runStmt,
    query: queryRows,
  };
}

/**
 * Creates a native SQLite storage adapter supporting one-time IndexedDB migration
 * and optional embedded snapshot.json auto-import/export.
 */
export function createSqliteAdapter(
  driver: SqliteDriver = createNativeSqliteDriver(),
  options: { enableSnapshotBootstrap?: boolean } = { enableSnapshotBootstrap: true }
): LocalStorageAdapter {
  let bootstrapPromise: Promise<void> | null = null;

  const ensureReady = async (): Promise<void> => {
    await driver.ensureInitialized();
  };

  const getSyncMetaValue = async (key: string): Promise<string | null> => {
    await ensureReady();
    const rows = await driver.query<{ value?: string }>(
      `SELECT value FROM sync_meta WHERE key = ? LIMIT 1;`,
      [key]
    );
    return rows.length > 0 && typeof rows[0]?.value === 'string' ? rows[0].value : null;
  };

  const setSyncMetaValue = async (key: string, value: string): Promise<void> => {
    await ensureReady();
    const stmt = buildSyncMetaUpsertStatement(key, value);
    await driver.run(stmt.statement, stmt.values);
  };

  const setSyncMetaValues = async (entries: Record<string, string>): Promise<void> => {
    const keys = Object.keys(entries);
    if (keys.length === 0) return;
    await ensureReady();
    await driver.executeSet(
      keys.map((key) => buildSyncMetaUpsertStatement(key, entries[key])),
      true
    );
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

  const getAllContactsRaw = async (): Promise<Contact[]> => {
    await ensureReady();
    const rows = await driver.query<Record<string, unknown>>(`SELECT data FROM contacts;`);
    return rows.map((r) => parseJsonRow<Contact>(r)).filter((x): x is Contact => x !== null);
  };

  const getAllDistrictsRaw = async (): Promise<DistrictEntry[]> => {
    await ensureReady();
    const rows = await driver.query<Record<string, unknown>>(`SELECT data FROM districts;`);
    return rows
      .map((r) => parseJsonRow<DistrictEntry>(r))
      .filter((x): x is DistrictEntry => x !== null);
  };

  const getAllGeoLocationsRaw = async (): Promise<GeoLocationNode[]> => {
    await ensureReady();
    const rows = await driver.query<Record<string, unknown>>(`SELECT data FROM geo_locations;`);
    return rows
      .map((r) => parseJsonRow<GeoLocationNode>(r))
      .filter((x): x is GeoLocationNode => x !== null);
  };

  const saveContactsAllRaw = async (contacts: Contact[]): Promise<void> => {
    await ensureReady();
    const statements: SqlStatementItem[] = [
      { statement: `DELETE FROM contacts;` },
      ...contacts.map((c) => buildContactUpsertStatement(c)),
    ];
    await driver.executeSet(statements, true);
  };

  const saveDistrictsAllRaw = async (districts: DistrictEntry[]): Promise<void> => {
    await ensureReady();
    const statements: SqlStatementItem[] = [
      { statement: `DELETE FROM districts;` },
      ...districts.map((d) => buildDistrictUpsertStatement(d)),
    ];
    await driver.executeSet(statements, true);
  };

  const saveGeoLocationsAllRaw = async (nodes: GeoLocationNode[]): Promise<void> => {
    await ensureReady();
    const statements: SqlStatementItem[] = [
      { statement: `DELETE FROM geo_locations;` },
      ...nodes.map((n) => buildGeoUpsertStatement(n)),
    ];
    await driver.executeSet(statements, true);
  };

  const getPendingMutations = async (): Promise<PendingMutation[]> => {
    await ensureReady();
    const rows = await driver.query<Record<string, unknown>>(
      `SELECT data FROM sync_queue ORDER BY createdAt ASC;`
    );
    return rows
      .map((r) => parseJsonRow<PendingMutation>(r))
      .filter((x): x is PendingMutation => x !== null);
  };

  const logTechnicalErrorSilently = async (context: string, error: unknown): Promise<void> => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const message = error instanceof Error ? error.message : String(error);
    const timestamp = Date.now();
    try {
      await ensureReady();
      await driver.run(
        `INSERT OR REPLACE INTO technical_logs (id, context, message, timestamp) VALUES (?, ?, ?, ?);`,
        [id, context, message, timestamp]
      );
    } catch {
      // Silent internal maintenance logging never surfaces to user
    }
  };

  const createSnapshotAdapter = (): SnapshotLocalStorageAdapter => ({
    getAllContactsRaw,
    getAllGeoLocationsRaw,
    getAllDistrictsRaw,
    getPendingTargetIds: async () => {
      const pending = await getPendingMutations();
      return new Set(pending.map((m) => m.targetId));
    },
    saveMergedContacts: saveContactsAllRaw,
    saveMergedGeoLocations: saveGeoLocationsAllRaw,
    saveMergedDistricts: saveDistrictsAllRaw,
    getSyncMetaValue,
    setSyncMetaValues,
  });

  const ensureLocalDatabaseReady = async (): Promise<void> => {
    if (!bootstrapPromise) {
      bootstrapPromise = (async () => {
        await ensureReady();
        if (options.enableSnapshotBootstrap !== false) {
          try {
            await importEmbeddedSnapshotIfNeeded(createSnapshotAdapter());
          } catch (err) {
            await logTechnicalErrorSilently('embedded_snapshot_import', err);
          }
        }
      })();
    }
    return bootstrapPromise;
  };

  return {
    kind: 'sqlite',

    ensureLocalDatabaseReady,

    async exportLocalSnapshotBundleFile(): Promise<SnapshotBundle> {
      await ensureLocalDatabaseReady();
      return downloadSnapshotBundleFile(createSnapshotAdapter());
    },

    async hasLocalDirectoryData(): Promise<boolean> {
      await ensureReady();
      const [cRows, gRows, dRows] = await Promise.all([
        driver.query<{ cnt?: number }>(`SELECT COUNT(*) AS cnt FROM contacts;`),
        driver.query<{ cnt?: number }>(`SELECT COUNT(*) AS cnt FROM geo_locations;`),
        driver.query<{ cnt?: number }>(`SELECT COUNT(*) AS cnt FROM districts;`),
      ]);
      return (
        (Number(cRows[0]?.cnt) || 0) > 0 ||
        (Number(gRows[0]?.cnt) || 0) > 0 ||
        (Number(dRows[0]?.cnt) || 0) > 0
      );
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
        const changedRows = incomingContacts
          .map((c) => mergedById.get(c.id))
          .filter((c): c is Contact => Boolean(c));
        await driver.executeSet(changedRows.map(buildContactUpsertStatement), true);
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
        const changedRows = incomingNodes
          .map((n) => mergedById.get(n.id))
          .filter((n): n is GeoLocationNode => Boolean(n));
        await driver.executeSet(changedRows.map(buildGeoUpsertStatement), true);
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
        const changedRows = incomingDistricts
          .map((d) => mergedById.get(d.id))
          .filter((d): d is DistrictEntry => Boolean(d));
        await driver.executeSet(changedRows.map(buildDistrictUpsertStatement), true);
      }
      return filterActiveRecords(mergedAll);
    },

    async getAllCachedContacts(): Promise<Contact[]> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM contacts WHERE deleted = 0;`
      );
      return filterActiveRecords(
        rows.map((r) => parseJsonRow<Contact>(r)).filter((x): x is Contact => x !== null)
      );
    },

    async replaceAllCachedContacts(contacts: Contact[]): Promise<Contact[]> {
      const [localContacts, pendingMutations] = await Promise.all([
        getAllContactsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeContactsPreservingLocal(contacts, localContacts, pendingMutations);
      await saveContactsAllRaw(merged);
      return filterActiveRecords(merged);
    },

    async putCachedContact(contact: Contact): Promise<void> {
      await ensureReady();
      const stmt = buildContactUpsertStatement(contact);
      await driver.run(stmt.statement, stmt.values);
    },

    async deleteCachedContact(id: string): Promise<void> {
      await ensureReady();
      await driver.run(`DELETE FROM contacts WHERE id = ?;`, [id]);
    },

    async getAllCachedDistricts(): Promise<DistrictEntry[]> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM districts WHERE deleted = 0;`
      );
      return rows
        .map((r) => parseJsonRow<DistrictEntry>(r))
        .filter((x): x is DistrictEntry => x !== null);
    },

    async replaceAllCachedDistricts(districts: DistrictEntry[]): Promise<DistrictEntry[]> {
      const [localDistricts, pendingMutations] = await Promise.all([
        getAllDistrictsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeDistrictsPreservingLocal(districts, localDistricts, pendingMutations);
      await saveDistrictsAllRaw(merged);
      return filterActiveRecords(merged);
    },

    async putCachedDistrict(district: DistrictEntry): Promise<void> {
      await ensureReady();
      const stmt = buildDistrictUpsertStatement(district);
      await driver.run(stmt.statement, stmt.values);
    },

    async putCachedDistricts(districts: DistrictEntry[]): Promise<void> {
      if (districts.length === 0) return;
      await ensureReady();
      await driver.executeSet(districts.map(buildDistrictUpsertStatement), true);
    },

    async getAllCachedGeoLocations(): Promise<GeoLocationNode[]> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM geo_locations WHERE deleted = 0;`
      );
      return rows
        .map((r) => parseJsonRow<GeoLocationNode>(r))
        .filter((x): x is GeoLocationNode => x !== null);
    },

    async getCachedGeoLocationsByParent(parentId: string): Promise<GeoLocationNode[]> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM geo_locations WHERE parentId = ? AND deleted = 0;`,
        [parentId]
      );
      return rows
        .map((r) => parseJsonRow<GeoLocationNode>(r))
        .filter((x): x is GeoLocationNode => x !== null);
    },

    async getCachedGeoLocationsByGovernorate(governorateName: string): Promise<GeoLocationNode[]> {
      await ensureReady();
      const target = governorateName.trim();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM geo_locations WHERE governorateName = ? AND deleted = 0;`,
        [target]
      );
      return rows
        .map((r) => parseJsonRow<GeoLocationNode>(r))
        .filter((x): x is GeoLocationNode => x !== null);
    },

    async putCachedGeoLocations(nodes: GeoLocationNode[]): Promise<void> {
      if (nodes.length === 0) return;
      await ensureReady();
      await driver.executeSet(nodes.map(buildGeoUpsertStatement), true);
    },

    async replaceAllCachedGeoLocations(nodes: GeoLocationNode[]): Promise<GeoLocationNode[]> {
      const [localNodes, pendingMutations] = await Promise.all([
        getAllGeoLocationsRaw(),
        getPendingMutations(),
      ]);
      const merged = mergeGeoLocationsPreservingLocal(nodes, localNodes, pendingMutations);
      await saveGeoLocationsAllRaw(merged);
      return filterActiveRecords(merged);
    },

    async deleteCachedGeoLocation(id: string): Promise<void> {
      await ensureReady();
      await driver.run(`DELETE FROM geo_locations WHERE id = ?;`, [id]);
    },

    async replaceAllCachedChangeRequests(reqs: ChangeRequest[]): Promise<void> {
      await ensureReady();
      const statements: SqlStatementItem[] = [
        { statement: `DELETE FROM change_requests;` },
        ...reqs.map((req) => ({
          statement: `INSERT OR REPLACE INTO change_requests (id, data, status, updatedAt) VALUES (?, ?, ?, ?);`,
          values: [req.id, JSON.stringify(req), String(req.status || ''), Number(req.updatedAt) || 0],
        })),
      ];
      await driver.executeSet(statements, true);
    },

    async getAllCachedChangeRequests(): Promise<ChangeRequest[]> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(`SELECT data FROM change_requests;`);
      return rows
        .map((r) => parseJsonRow<ChangeRequest>(r))
        .filter((x): x is ChangeRequest => x !== null);
    },

    async enqueueMutation(mutation: PendingMutation): Promise<void> {
      await ensureReady();
      const stmt = buildSyncQueueUpsertStatement(mutation);
      await driver.run(stmt.statement, stmt.values);
    },

    getPendingMutations,

    async removePendingMutation(id: string): Promise<void> {
      await ensureReady();
      await driver.run(`DELETE FROM sync_queue WHERE id = ?;`, [id]);
    },

    async updatePendingMutation(mutation: PendingMutation): Promise<void> {
      await ensureReady();
      const stmt = buildSyncQueueUpsertStatement(mutation);
      await driver.run(stmt.statement, stmt.values);
    },

    async cacheSessionAccount(account: UserAccount): Promise<void> {
      await ensureReady();
      const payload = {
        key: 'current_account',
        account,
        cachedAt: Date.now(),
      };
      await driver.run(
        `INSERT OR REPLACE INTO session_cache (key, data, cachedAt) VALUES (?, ?, ?);`,
        [payload.key, JSON.stringify(payload), payload.cachedAt]
      );
    },

    async getCachedSessionAccount(): Promise<UserAccount | null> {
      await ensureReady();
      const rows = await driver.query<Record<string, unknown>>(
        `SELECT data FROM session_cache WHERE key = ? LIMIT 1;`,
        ['current_account']
      );
      if (rows.length === 0) return null;
      const parsed = parseJsonRow<{ account?: UserAccount }>(rows[0]);
      return parsed?.account ?? null;
    },

    async clearUserSessionCache(): Promise<void> {
      await ensureReady();
      await driver.executeSet(
        [
          { statement: `DELETE FROM change_requests;` },
          { statement: `DELETE FROM sync_queue;` },
          { statement: `DELETE FROM session_cache;` },
        ],
        true
      );
    },

    async clearSensitiveLocalCache(): Promise<void> {
      await ensureReady();
      await driver.executeSet(
        [
          { statement: `DELETE FROM contacts;` },
          { statement: `DELETE FROM districts;` },
          { statement: `DELETE FROM geo_locations;` },
          { statement: `DELETE FROM change_requests;` },
          { statement: `DELETE FROM sync_queue;` },
          { statement: `DELETE FROM session_cache;` },
        ],
        true
      );
    },

    logTechnicalErrorSilently,
  };
}
