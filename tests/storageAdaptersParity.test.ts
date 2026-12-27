import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  createIndexedDbAdapter,
  type ContactsOfflineDB,
  type IndexedDbBackend,
} from '../src/services/indexedDbAdapter';
import { createSqliteAdapter, type SqliteDriver } from '../src/services/sqliteAdapter';
import type { SqlStatementItem } from '../src/services/sqliteSchema';
import type { LocalStorageAdapter } from '../src/services/storageAdapter';
import type {
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
  UserAccount,
} from '../src/types/contact';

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
    level: 'district',
    name: 'السبعين',
    normalizedName: 'السبعين',
    parentId: 'gov_sanaa',
    country: 'اليمن',
    governorateName: 'صنعاء',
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
    governorate: 'صنعاء',
    name: 'السبعين',
    entryType: 'district',
    createdBy: 'u_admin',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeMutation(overrides: Partial<PendingMutation> = {}): PendingMutation {
  return {
    id: 'mut_1',
    type: 'update',
    targetId: 'c_1',
    baseVersion: 1,
    payload: { id: 'c_1', name: 'تعديل محلي معلق' },
    createdAt: 5000,
    retryCount: 0,
    ...overrides,
  };
}

function createInMemoryIndexedDbBackend(): IndexedDbBackend {
  const stores = new Map<string, Map<string, Record<string, unknown>>>();
  const meta = new Map<string, string>();

  const getStore = (name: string) => {
    let s = stores.get(name);
    if (!s) {
      s = new Map();
      stores.set(name, s);
    }
    return s;
  };

  const getKey = (storeName: string, value: Record<string, unknown>): string => {
    if (storeName === 'session_cache') return String(value.key);
    return String(value.id);
  };

  return {
    async getAll(store) {
      return Array.from(getStore(String(store)).values()) as never;
    },
    async getAllFromIndex(store, index, query) {
      const idxKey = String(index).replace(/^by-/, '');
      return Array.from(getStore(String(store)).values()).filter(
        (row) => row[idxKey] === query
      ) as never;
    },
    async get(store, key) {
      return getStore(String(store)).get(String(key)) as never;
    },
    async put(store, value) {
      const rec = value as unknown as Record<string, unknown>;
      getStore(String(store)).set(getKey(String(store), rec), structuredClone(rec));
    },
    async putMany(store, values) {
      const s = getStore(String(store));
      for (const value of values) {
        const rec = value as unknown as Record<string, unknown>;
        s.set(getKey(String(store), rec), structuredClone(rec));
      }
    },
    async replaceAll(store, values) {
      const s = getStore(String(store));
      s.clear();
      for (const value of values) {
        const rec = value as unknown as Record<string, unknown>;
        s.set(getKey(String(store), rec), structuredClone(rec));
      }
    },
    async delete(store, key) {
      getStore(String(store)).delete(String(key));
    },
    async clear(storeList) {
      for (const st of storeList as Array<keyof ContactsOfflineDB>) {
        getStore(String(st)).clear();
      }
    },
    async count(store) {
      return getStore(String(store)).size;
    },
    getMeta(key) {
      return meta.get(key) ?? null;
    },
    setMeta(key, value) {
      meta.set(key, value);
    },
  };
}

function createInMemorySqliteDriver(): SqliteDriver {
  type Row = Record<string, unknown>;
  const tables: Record<string, Map<string, Row>> = {
    sync_meta: new Map(),
    contacts: new Map(),
    geo_locations: new Map(),
    districts: new Map(),
    sync_queue: new Map(),
    change_requests: new Map(),
    session_cache: new Map(),
    technical_logs: new Map(),
  };

  const execOne = (statement: string, values: unknown[] = []): Row[] => {
    const sql = statement.trim().replace(/\s+/g, ' ');

    if (/^INSERT OR REPLACE INTO sync_meta\b/i.test(sql)) {
      tables.sync_meta.set(String(values[0]), {
        key: String(values[0]),
        value: String(values[1]),
        updatedAt: Number(values[2]) || 0,
      });
      return [];
    }
    if (/^SELECT value FROM sync_meta WHERE key = \?/i.test(sql)) {
      const row = tables.sync_meta.get(String(values[0]));
      return row ? [{ value: row.value }] : [];
    }

    if (/^INSERT OR REPLACE INTO contacts\b/i.test(sql)) {
      tables.contacts.set(String(values[0]), {
        id: String(values[0]),
        data: String(values[1]),
        name: String(values[2]),
        phone: String(values[3]),
        governorateName: String(values[4]),
        updatedAt: Number(values[5]) || 0,
        deleted: Number(values[6]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO geo_locations\b/i.test(sql)) {
      tables.geo_locations.set(String(values[0]), {
        id: String(values[0]),
        data: String(values[1]),
        name: String(values[2]),
        level: String(values[3]),
        parentId: String(values[4]),
        governorateName: String(values[5]),
        updatedAt: Number(values[6]) || 0,
        deleted: Number(values[7]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO districts\b/i.test(sql)) {
      tables.districts.set(String(values[0]), {
        id: String(values[0]),
        data: String(values[1]),
        name: String(values[2]),
        governorateName: String(values[3]),
        updatedAt: Number(values[4]) || 0,
        deleted: Number(values[5]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO sync_queue\b/i.test(sql)) {
      tables.sync_queue.set(String(values[0]), {
        id: String(values[0]),
        data: String(values[1]),
        createdAt: Number(values[2]) || 0,
        updatedAt: Number(values[3]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO change_requests\b/i.test(sql)) {
      tables.change_requests.set(String(values[0]), {
        id: String(values[0]),
        data: String(values[1]),
        status: String(values[2]),
        updatedAt: Number(values[3]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO session_cache\b/i.test(sql)) {
      tables.session_cache.set(String(values[0]), {
        key: String(values[0]),
        data: String(values[1]),
        cachedAt: Number(values[2]) || 0,
      });
      return [];
    }
    if (/^INSERT OR REPLACE INTO technical_logs\b/i.test(sql)) {
      tables.technical_logs.set(String(values[0]), {
        id: String(values[0]),
        context: String(values[1]),
        message: String(values[2]),
        timestamp: Number(values[3]) || 0,
      });
      return [];
    }

    const delWhereId = sql.match(/^DELETE FROM (\w+) WHERE id = \?;?$/i);
    if (delWhereId) {
      tables[delWhereId[1]]?.delete(String(values[0]));
      return [];
    }
    const delAll = sql.match(/^DELETE FROM (\w+);?$/i);
    if (delAll) {
      tables[delAll[1]]?.clear();
      return [];
    }

    const countMatch = sql.match(/^SELECT COUNT\(\*\) AS cnt FROM (\w+);?$/i);
    if (countMatch) {
      return [{ cnt: tables[countMatch[1]]?.size ?? 0 }];
    }

    if (/^SELECT data FROM geo_locations WHERE parentId = \? AND deleted = 0;?$/i.test(sql)) {
      return Array.from(tables.geo_locations.values())
        .filter((r) => r.parentId === String(values[0]) && r.deleted === 0)
        .map((r) => ({ data: r.data }));
    }
    if (/^SELECT data FROM geo_locations WHERE governorateName = \? AND deleted = 0;?$/i.test(sql)) {
      return Array.from(tables.geo_locations.values())
        .filter((r) => r.governorateName === String(values[0]) && r.deleted === 0)
        .map((r) => ({ data: r.data }));
    }
    if (/^SELECT data FROM sync_queue ORDER BY createdAt ASC;?$/i.test(sql)) {
      return Array.from(tables.sync_queue.values())
        .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
        .map((r) => ({ data: r.data }));
    }
    if (/^SELECT data FROM session_cache WHERE key = \? LIMIT 1;?$/i.test(sql)) {
      const row = tables.session_cache.get(String(values[0]));
      return row ? [{ data: row.data }] : [];
    }

    const activeMatch = sql.match(/^SELECT data FROM (\w+) WHERE deleted = 0;?$/i);
    if (activeMatch) {
      return Array.from(tables[activeMatch[1]]?.values() ?? [])
        .filter((r) => r.deleted === 0)
        .map((r) => ({ data: r.data }));
    }
    const allMatch = sql.match(/^SELECT data FROM (\w+);?$/i);
    if (allMatch) {
      return Array.from(tables[allMatch[1]]?.values() ?? []).map((r) => ({ data: r.data }));
    }

    throw new Error(`Unsupported test SQL statement: ${sql}`);
  };

  return {
    async ensureInitialized() {},
    async executeSet(statements: SqlStatementItem[]) {
      for (const s of statements) {
        execOne(s.statement, s.values);
      }
    },
    async run(statement: string, values?: unknown[]) {
      execOne(statement, values);
    },
    async query<T extends Record<string, unknown>>(statement: string, values?: unknown[]) {
      return execOne(statement, values) as T[];
    },
  };
}

async function runParitySuite(adapter: LocalStorageAdapter): Promise<{
  contactsAfterAdd: string[];
  contactsAfterUpdate: string | undefined;
  contactsAfterSoftDelete: string[];
  geoByParent: string[];
  geoByGov: string[];
  deltaContactNames: Record<string, string>;
  deltaActiveIds: string[];
  deltaGeoActiveIds: string[];
  deltaDistrictActiveIds: string[];
  pendingOrder: string[];
  lastSyncContacts: number;
  contactsPreservedAfterLogout: string[];
  sessionClearedAfterLogout: boolean;
}> {
  await adapter.ensureLocalDatabaseReady();
  assert.equal(await adapter.hasLocalDirectoryData(), false);

  // 1. Add contacts, districts, geo nodes
  await adapter.putCachedContact(makeContact({ id: 'c_1', name: 'أحمد', updatedAt: 1000 }));
  await adapter.putCachedContact(
    makeContact({ id: 'c_2', name: 'محمد', governorate: 'تعز', updatedAt: 1500 })
  );
  await adapter.putCachedGeoLocations([
    makeGeo({ id: 'g_1', parentId: 'gov_sanaa', governorateName: 'صنعاء', name: 'السبعين' }),
    makeGeo({ id: 'g_2', parentId: 'gov_sanaa', governorateName: ' صنعاء ', name: 'الوحدة' }),
    makeGeo({ id: 'g_3', parentId: 'gov_taiz', governorateName: 'تعز', name: 'المظفر' }),
  ]);
  await adapter.putCachedDistricts([
    makeDistrict({ id: 'd_1', name: 'السبعين', updatedAt: 1000 }),
    makeDistrict({ id: 'd_2', name: 'الوحدة', updatedAt: 1200 }),
  ]);
  assert.equal(await adapter.hasLocalDirectoryData(), true);

  const contactsAfterAdd = (await adapter.getAllCachedContacts()).map((c) => c.id).sort();

  // 2. Update contact
  await adapter.putCachedContact(makeContact({ id: 'c_1', name: 'أحمد المحدث', updatedAt: 3000 }));
  const contactsAfterUpdate = (await adapter.getAllCachedContacts()).find(
    (c) => c.id === 'c_1'
  )?.name;

  // 3. Soft delete contact, geo, and district
  await adapter.putCachedContact(
    makeContact({ id: 'c_2', name: 'محمد', governorate: 'تعز', updatedAt: 3500, deleted: true })
  );
  await adapter.putCachedGeoLocations([
    makeGeo({
      id: 'g_2',
      parentId: 'gov_sanaa',
      governorateName: 'صنعاء',
      name: 'الوحدة',
      updatedAt: 3500,
      deleted: true,
    }),
  ]);
  await adapter.putCachedDistrict(
    makeDistrict({ id: 'd_2', name: 'الوحدة', updatedAt: 3500, deleted: true })
  );

  const contactsAfterSoftDelete = (await adapter.getAllCachedContacts()).map((c) => c.id).sort();

  // 4. Search / filter by parent and trimmed governorate
  const geoByParent = (await adapter.getCachedGeoLocationsByParent('gov_sanaa'))
    .map((g) => g.id)
    .sort();
  const geoByGov = (await adapter.getCachedGeoLocationsByGovernorate('صنعاء'))
    .map((g) => g.id)
    .sort();

  // 5. Pending mutations ordering + protection during delta merge
  await adapter.enqueueMutation(makeMutation({ id: 'm_late', targetId: 'c_3', createdAt: 9000 }));
  await adapter.enqueueMutation(makeMutation({ id: 'm_early', targetId: 'c_1', createdAt: 4000 }));
  const pendingOrder = (await adapter.getPendingMutations()).map((m) => m.id);

  // Add a pending local contact c_3
  await adapter.putCachedContact(makeContact({ id: 'c_3', name: 'معلق محليا', updatedAt: 2000 }));

  // Delta merge after lastSyncAt
  await adapter.setLastSyncAt('contacts', 4000);
  const lastSyncContacts = await adapter.getLastSyncAt('contacts');

  const mergedContacts = await adapter.mergeAndSaveContactsDelta([
    // Older than local c_1 (3000) -> local c_1 must win
    makeContact({ id: 'c_1', name: 'قادم قديم', updatedAt: 2500 }),
    // Newer than local c_3 (2000), but c_3 has pending mutation -> local c_3 must win
    makeContact({ id: 'c_3', name: 'قادم يريد استبدال المعلق', updatedAt: 9999 }),
    // Brand new remote contact -> must be added
    makeContact({ id: 'c_4', name: 'جديد من المزامنة', updatedAt: 4500 }),
    // Equal timestamp soft delete -> deleted: true wins
    makeContact({ id: 'c_5', name: 'سجل مؤقت', updatedAt: 5000, deleted: true }),
  ]);

  const deltaContactNames: Record<string, string> = {};
  for (const c of mergedContacts) {
    deltaContactNames[c.id] = c.name;
  }
  const deltaActiveIds = (await adapter.getAllCachedContacts()).map((c) => c.id).sort();

  const mergedGeo = await adapter.mergeAndSaveGeoDelta([
    makeGeo({
      id: 'g_3',
      parentId: 'gov_taiz',
      governorateName: 'تعز',
      name: 'المظفر',
      updatedAt: 5000,
      deleted: true,
    }),
    makeGeo({
      id: 'g_4',
      parentId: 'gov_sanaa',
      governorateName: 'صنعاء',
      name: 'معين',
      updatedAt: 5000,
    }),
  ]);
  const deltaGeoActiveIds = mergedGeo.map((g) => g.id).sort();

  const mergedDistricts = await adapter.mergeAndSaveDistrictsDelta([
    makeDistrict({ id: 'd_1', name: 'السبعين المحدث', updatedAt: 5000 }),
  ]);
  const deltaDistrictActiveIds = mergedDistricts.map((d) => d.id).sort();

  // 6. Session cache & logout preserve directory records
  const account: UserAccount = {
    uid: 'u_1',
    email: 'admin@example.com',
    displayName: 'مدير',
    role: 'admin',
    active: true,
    createdAt: 1000,
    updatedAt: 1000,
  };
  await adapter.cacheSessionAccount(account);
  assert.equal((await adapter.getCachedSessionAccount())?.uid, 'u_1');

  await adapter.clearUserSessionCache();
  const sessionClearedAfterLogout = (await adapter.getCachedSessionAccount()) === null;
  const contactsPreservedAfterLogout = (await adapter.getAllCachedContacts()).map((c) => c.id).sort();

  return {
    contactsAfterAdd,
    contactsAfterUpdate,
    contactsAfterSoftDelete,
    geoByParent,
    geoByGov,
    deltaContactNames,
    deltaActiveIds,
    deltaGeoActiveIds,
    deltaDistrictActiveIds,
    pendingOrder,
    lastSyncContacts,
    contactsPreservedAfterLogout,
    sessionClearedAfterLogout,
  };
}

test('IndexedDB and SQLite adapters behave identically for CRUD, soft deletes, search, and delta sync', async () => {
  const idbAdapter = createIndexedDbAdapter(createInMemoryIndexedDbBackend());
  const sqliteAdapter = createSqliteAdapter(createInMemorySqliteDriver(), {
    enableSnapshotBootstrap: false,
  });

  const idbResult = await runParitySuite(idbAdapter);
  const sqliteResult = await runParitySuite(sqliteAdapter);

  assert.deepEqual(idbResult, sqliteResult);
  assert.deepEqual(idbResult.contactsAfterAdd, ['c_1', 'c_2']);
  assert.equal(idbResult.contactsAfterUpdate, 'أحمد المحدث');
  assert.deepEqual(idbResult.contactsAfterSoftDelete, ['c_1']);
  assert.deepEqual(idbResult.geoByParent, ['g_1']);
  assert.deepEqual(idbResult.geoByGov, ['g_1']);
  assert.deepEqual(idbResult.pendingOrder, ['m_early', 'm_late']);
  assert.equal(idbResult.lastSyncContacts, 4000);
  assert.equal(idbResult.deltaContactNames.c_1, 'أحمد المحدث');
  assert.equal(idbResult.deltaContactNames.c_3, 'معلق محليا');
  assert.equal(idbResult.deltaContactNames.c_4, 'جديد من المزامنة');
  assert.deepEqual(idbResult.deltaActiveIds, ['c_1', 'c_3', 'c_4']);
  assert.deepEqual(idbResult.deltaGeoActiveIds, ['g_1', 'g_4']);
  assert.deepEqual(idbResult.deltaDistrictActiveIds, ['d_1']);
  assert.equal(idbResult.sessionClearedAfterLogout, true);
  assert.deepEqual(idbResult.contactsPreservedAfterLogout, ['c_1', 'c_3', 'c_4']);
});

test('Web IndexedDB adapter skips snapshot.json import and blocks snapshot export', async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('fetch should never be called on web adapter bootstrap');
  };
  try {
    const idbAdapter = createIndexedDbAdapter(createInMemoryIndexedDbBackend());
    await idbAdapter.ensureLocalDatabaseReady();
    assert.equal(fetchCalled, false);
    await assert.rejects(() => idbAdapter.exportLocalSnapshotBundleFile());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Web isolation: no static sqlite import in offlineDb, snapshot button gated, build scripts present', () => {
  const offlineSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/offlineDb.ts'), 'utf8');
  assert.ok(!offlineSrc.includes('@capacitor-community/sqlite'));
  assert.ok(offlineSrc.includes("import('./sqliteAdapter')"));

  const sqliteAdapterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/sqliteAdapter.ts'),
    'utf8'
  );
  assert.ok(sqliteAdapterSrc.includes("import type { CapacitorSQLitePlugin } from '@capacitor-community/sqlite'"));
  assert.ok(sqliteAdapterSrc.includes("await import('@capacitor-community/sqlite')"));
  assert.ok(!/^import\s+\{[^}]*CapacitorSQLite[^}]*\}\s+from\s+'@capacitor-community\/sqlite'/m.test(sqliteAdapterSrc));

  const idbAdapterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/indexedDbAdapter.ts'),
    'utf8'
  );
  assert.ok(!/from\s+['"]@capacitor-community\/sqlite['"]/.test(idbAdapterSrc));
  assert.ok(!/import\s*\(\s*['"]@capacitor-community\/sqlite['"]/.test(idbAdapterSrc));
  assert.ok(!/from\s+['"]\.\/idbToSqliteMigration['"]/.test(idbAdapterSrc));
  assert.ok(!idbAdapterSrc.includes('importEmbeddedSnapshotIfNeeded'));

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /'settings\.snapshot_bundle':[\s\S]*?available:\s*Boolean\(isNativeSqliteRuntime\(\)\s*&&\s*account\)/);

  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  assert.ok(pkg.scripts?.['build:web']?.includes('VITE_BUILD_TARGET=web'));
  assert.ok(pkg.scripts?.['build:web']?.includes('VITE_INCLUDE_SNAPSHOT=false'));
  assert.ok(pkg.scripts?.['build:apk']?.includes('VITE_BUILD_TARGET=android'));
  assert.ok(pkg.scripts?.['build:apk']?.includes('cap sync android'));
});
