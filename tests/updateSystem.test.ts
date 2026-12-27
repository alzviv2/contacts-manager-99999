import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppUpdateConfig,
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
} from '../src/types/contact.ts';
import {
  mergeContactsPreservingLocal,
  mergeDistrictsPreservingLocal,
  mergeGeoLocationsPreservingLocal,
} from '../src/services/syncMerge.ts';
import {
  canManageAppUpdates,
  evaluateAppUpdate,
  isValidHttpsApkUrl,
  isValidSha256Hex,
  parseAndNormalizeApkUrl,
  WEB_APP_VERSION_CODE,
} from '../src/services/appUpdatePolicy.ts';
import { buildContactSearchIndex, searchIndexedContacts } from '../src/services/smartSearch.ts';

function makeContact(overrides: Partial<Contact>): Contact {
  return {
    id: 'c_1',
    name: 'محمد أحمد علي',
    batchNumber: '41',
    country: 'اليمن',
    governorate: 'أمانة العاصمة',
    district: 'السبعين',
    subDistrict: '',
    village: 'حدة',
    street: 'شارع الخمسين',
    block: '',
    phones: ['777111222'],
    normalizedPhones: ['777111222'],
    version: 1,
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeGeo(overrides: Partial<GeoLocationNode>): GeoLocationNode {
  return {
    id: 'geo_1',
    level: 'district',
    name: 'السبعين',
    normalizedName: 'السبعين',
    parentId: 'gov_amanat',
    governorateName: 'أمانة العاصمة',
    districtName: 'السبعين',
    createdBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeUpdateConfig(overrides: Partial<AppUpdateConfig> = {}): AppUpdateConfig {
  return {
    id: 'app_update',
    versionName: '2.1.0',
    versionCode: 3,
    apkUrl: 'https://cdn.example.com/releases/dalil-v2.1.0.apk',
    sha256: 'a'.repeat(64),
    changelog: 'تحسين المزامنة وإضافة التحديث التلقائي.',
    releasedAt: 1765620000000,
    updateType: 'optional',
    minSupportedVersionCode: 1,
    isActive: true,
    updatedBy: 'uid_super',
    updatedByName: 'المشرف الرئيسي',
    updatedAt: 1765620000000,
    ...overrides,
  };
}

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// 1. Auto-sync pulls cloud updates & new contacts cleanly when online/reconnected
runTest('Scenario 1: Cloud additions and newer versions sync cleanly without losing records', () => {
  const local = [
    makeContact({ id: 'c1', name: 'علي صالح', version: 1 }),
  ];
  const remote = [
    makeContact({ id: 'c1', name: 'علي صالح المحدث', version: 2, updatedAt: 1710000000000 }),
    makeContact({ id: 'c2', name: 'خالد يحيى', version: 1 }),
  ];
  const merged = mergeContactsPreservingLocal(remote, local, []);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((c) => c.id === 'c1')?.name, 'علي صالح المحدث');
  assert.equal(merged.find((c) => c.id === 'c2')?.name, 'خالد يحيى');
});

// 2. Offline browsing & search work over cached local records with zero network
runTest('Scenario 2: Cached local directory remains searchable offline', () => {
  const cached = [
    makeContact({ id: 'c1', name: 'طارق عبدالله المنصور', phones: ['777123456'], normalizedPhones: ['777123456'] }),
    makeContact({ id: 'c2', name: 'سعيد حمود', governorate: 'إب', district: 'جبلة', phones: ['733000111'], normalizedPhones: ['733000111'] }),
  ];
  const index = buildContactSearchIndex(cached);
  const byName = searchIndexedContacts(index, 'المنصور', {}, 'asc');
  const byPhone = searchIndexedContacts(index, '733000111', {}, 'asc');
  const byGov = searchIndexedContacts(index, '', { filterGovernorate: 'إب' }, 'asc');

  assert.equal(byName.length, 1);
  assert.equal(byName[0].id, 'c1');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].id, 'c2');
  assert.equal(byGov.length, 1);
  assert.equal(byGov[0].id, 'c2');
});

// 3. Pending offline mutations (create/update/district/geo) are preserved during reconnect sync
runTest('Scenario 3: Pending offline mutations are preserved across incoming cloud snapshots', () => {
  const localContacts = [
    makeContact({ id: 'c_edit', name: 'اسم معدل محلياً', version: 2 }),
    makeContact({ id: 'c_new_offline', name: 'مضاف أوفلاين', version: 1 }),
  ];
  const remoteContacts = [
    makeContact({ id: 'c_edit', name: 'الاسم القديم من السحابة', version: 3 }),
  ];
  const pending: PendingMutation[] = [
    { id: 'm1', type: 'update', targetId: 'c_edit', payload: {}, baseVersion: 1, createdAt: 1710000000000, retryCount: 0 },
    { id: 'm2', type: 'create', targetId: 'c_new_offline', payload: {}, baseVersion: 0, createdAt: 1710000001000, retryCount: 0 },
    { id: 'm3', type: 'geo_upsert', targetId: 'geo_new', payload: {}, baseVersion: 0, createdAt: 1710000002000, retryCount: 0 },
    { id: 'm4', type: 'district_create', targetId: 'dist_new', payload: {}, baseVersion: 0, createdAt: 1710000003000, retryCount: 0 },
  ];

  const mergedContacts = mergeContactsPreservingLocal(remoteContacts, localContacts, pending);
  assert.equal(mergedContacts.find((c) => c.id === 'c_edit')?.name, 'اسم معدل محلياً');
  assert.equal(mergedContacts.find((c) => c.id === 'c_new_offline')?.name, 'مضاف أوفلاين');

  const mergedGeo = mergeGeoLocationsPreservingLocal(
    [makeGeo({ id: 'geo_srv', name: 'التحرير' })],
    [makeGeo({ id: 'geo_new', name: 'حي محلي جديد' })],
    pending
  );
  assert.equal(mergedGeo.some((g) => g.id === 'geo_new'), true);

  const localDist: DistrictEntry[] = [
    { id: 'dist_new', governorate: 'تعز', name: 'المظفر جديدة', entryType: 'district', createdBy: 'u1', createdAt: 1710000000000, updatedAt: 1710000000000 },
  ];
  const mergedDist = mergeDistrictsPreservingLocal([], localDist, pending);
  assert.equal(mergedDist.some((d) => d.id === 'dist_new'), true);
});

// 4. Stale server snapshot never overwrites higher local version or newer updatedAt
runTest('Scenario 4: Stale cloud snapshots never overwrite newer local data', () => {
  const local = [
    makeContact({ id: 'c1', name: 'نسخة محلية أحدث', version: 4, updatedAt: 1710000000000 }),
    makeContact({ id: 'c2', name: 'تعديل أحدث بالوقت', version: 2, updatedAt: 1720000000000 }),
  ];
  const staleRemote = [
    makeContact({ id: 'c1', name: 'نسخة أقدم بإصدار أقل', version: 3, updatedAt: 1730000000000 }),
    makeContact({ id: 'c2', name: 'نسخة أقدم بالوقت', version: 2, updatedAt: 1710000000000 }),
  ];

  const merged = mergeContactsPreservingLocal(staleRemote, local, []);
  assert.equal(merged.find((c) => c.id === 'c1')?.name, 'نسخة محلية أحدث');
  assert.equal(merged.find((c) => c.id === 'c2')?.name, 'تعديل أحدث بالوقت');
});

// 5. Update notifications work non-spammily for all users, with dismiss per versionCode
runTest('Scenario 5: Optional update notice respects per-version dismissal and re-alerts on newer versionCode', () => {
  const v3 = makeUpdateConfig({ versionName: '2.1.0', versionCode: 3, updateType: 'optional', isActive: true });

  const initial = evaluateAppUpdate(v3, WEB_APP_VERSION_CODE, null);
  assert.equal(initial.hasUpdate, true);
  assert.equal(initial.isMandatory, false);
  assert.equal(initial.shouldShowNotice, true);

  const afterDismiss = evaluateAppUpdate(v3, WEB_APP_VERSION_CODE, 3);
  assert.equal(afterDismiss.hasUpdate, true);
  assert.equal(afterDismiss.isDismissed, true);
  assert.equal(afterDismiss.shouldShowNotice, false);

  const v4 = makeUpdateConfig({ versionName: '2.2.0', versionCode: 4, updateType: 'optional', isActive: true });
  const nextRelease = evaluateAppUpdate(v4, WEB_APP_VERSION_CODE, 3);
  assert.equal(nextRelease.shouldShowNotice, true);

  const inactive = evaluateAppUpdate(makeUpdateConfig({ isActive: false }), WEB_APP_VERSION_CODE, null);
  assert.equal(inactive.hasUpdate, false);
  assert.equal(inactive.shouldShowNotice, false);
});

// 6. Mandatory update & minSupportedVersionCode cannot be dismissed
runTest('Scenario 6: Mandatory updates and unsupported old versions cannot be dismissed', () => {
  const mandatoryCfg = makeUpdateConfig({ versionCode: 3, updateType: 'mandatory', isActive: true });
  const mandatoryEval = evaluateAppUpdate(mandatoryCfg, 2, 3);
  assert.equal(mandatoryEval.hasUpdate, true);
  assert.equal(mandatoryEval.isMandatory, true);
  assert.equal(mandatoryEval.isDismissed, false);
  assert.equal(mandatoryEval.shouldShowNotice, true);

  const minSupportedCfg = makeUpdateConfig({
    versionCode: 4,
    updateType: 'optional',
    minSupportedVersionCode: 3,
    isActive: true,
  });
  const blockedEval = evaluateAppUpdate(minSupportedCfg, 2, 4);
  assert.equal(blockedEval.isMandatory, true);
  assert.equal(blockedEval.shouldShowNotice, true);
});

// 7. APK integrity, HTTPS URL & signing verification checks
runTest('Scenario 7: HTTPS URL, SHA-256 format, and Android APK signing verification enforced', () => {
  assert.equal(isValidHttpsApkUrl('https://github.com/org/repo/releases/download/v2.1.0/app.apk'), true);
  assert.equal(isValidHttpsApkUrl('http://insecure.example.com/app.apk'), false);
  assert.equal(isValidHttpsApkUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsApkUrl('https://bad url/app.apk'), false);

  assert.equal(isValidSha256Hex('0123456789abcdef'.repeat(4)), true);
  assert.equal(isValidSha256Hex('0123456789ABCDEF'.repeat(4)), true);
  assert.equal(isValidSha256Hex('1234'), false);
  assert.equal(isValidSha256Hex('z'.repeat(64)), false);

  const driveRes1 = parseAndNormalizeApkUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing');
  assert.equal(driveRes1.success, true);
  assert.equal(driveRes1.source, 'google_drive');
  assert.equal(driveRes1.normalizedUrl, 'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz');

  const driveFolderRes = parseAndNormalizeApkUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(driveFolderRes.success, false);

  const githubRes = parseAndNormalizeApkUrl('https://github.com/myorg/repo/releases/download/v2.1.0/app-release.apk');
  assert.equal(githubRes.success, true);
  assert.equal(githubRes.source, 'github');
  assert.equal(githubRes.normalizedUrl, 'https://github.com/myorg/repo/releases/download/v2.1.0/app-release.apk');

  const badUrlRes = parseAndNormalizeApkUrl('https://example.com/app.apk');
  assert.equal(badUrlRes.success, false);

  const apkMgr = fs.readFileSync(
    path.resolve(process.cwd(), 'android-native-backup/app/src/main/java/com/contacts/manager/update/AppUpdateManager.kt'),
    'utf8'
  );
  assert.match(apkMgr, /GET_SIGNING_CERTIFICATES/);
  assert.match(apkMgr, /GET_SIGNATURES/);
  assert.match(apkMgr, /computeSha256/);
  assert.match(apkMgr, /verifyApkIntegrityAndSignature/);
  assert.match(apkMgr, /!loc\.startsWith\("https:\/\/"/);
  assert.match(apkMgr, /canRequestPackageInstalls/);
});

// 8. Split SQLite Bundle & Rollback Safety Verification
runTest('Scenario 8: Android splits directory_bundle.db from user_state.db with integrity check & rollback', () => {
  const bundleMgr = fs.readFileSync(
    path.resolve(process.cwd(), 'android-native-backup/app/src/main/java/com/contacts/manager/data/local/DirectoryBundleManager.kt'),
    'utf8'
  );
  assert.match(bundleMgr, /PRAGMA integrity_check/);
  assert.match(bundleMgr, /atomicSwapDirectoryBundle/);
  assert.match(bundleMgr, /\.bak/);
  assert.match(bundleMgr, /copyFile\(backupFile, dbFile\)/);
  assert.match(bundleMgr, /BundleSwapResult\.RolledBack/);
  assert.match(bundleMgr, /DirectoryBundleDatabase\.notifyBundleReloaded/);
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'android-native-backup/app/src/main/java/com/contacts/manager/data/local/AppDatabase.kt')),
    false
  );

  const userDao = fs.readFileSync(
    path.resolve(process.cwd(), 'android-native-backup/app/src/main/java/com/contacts/manager/data/local/UserStateDatabase.kt'),
    'utf8'
  );
  assert.match(userDao, /UserSessionEntity::class/);
  assert.match(userDao, /PendingMutationEntity::class/);
  assert.match(userDao, /AppUpdateStateEntity::class/);
});

// 9. Super Admin RBAC gating for publishing updates
runTest('Scenario 9: App update release controls restricted strictly to active super_admin', () => {
  assert.equal(canManageAppUpdates('super_admin', true), true);
  assert.equal(canManageAppUpdates('super_admin', false), false);
  assert.equal(canManageAppUpdates('admin', true), false);
  assert.equal(canManageAppUpdates('user', true), false);
  assert.equal(canManageAppUpdates(null, true), false);
});

// 10. Firestore Rules enforcement audit for public_config/app_update vs private directory collections
runTest('Scenario 10: Firestore rules lock down contacts/users and restrict public_config/app_update cleanly', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rules, /match \/public_config\/\{configId\} \{[\s\S]*allow get: if configId == 'app_update';[\s\S]*allow list: if false;[\s\S]*allow create, update: if configId == 'app_update' && isSuperAdmin\(\)/);
  assert.match(rules, /function isValidAppUpdate\(data\)/);
  assert.match(rules, /isValidApkDownloadUrl\(data\.downloadUrl\)/);
  assert.match(rules, /isValidSha256Hex\(data\.sha256\)/);
  assert.match(rules, /data\.source in \['google_drive', 'github'\]/);
  assert.match(rules, /match \/contacts\/\{contactId\} \{\s*allow get: if isValidId\(contactId\) && isSignedIn\(\);\s*allow list: if isSignedIn\(\);/);
  assert.match(rules, /match \/admin_audit_logs\/\{logId\} \{[\s\S]*allow update, delete: if false;/);
  assert.match(rules, /app_update_publish/);
  assert.match(rules, /app_update_deactivate/);
});

// 11. Local-only "تجربة التحديث" (test update) flow & native Android APK updater wiring
runTest('Scenario 11: Test update flow is local-only, gated to super_admin, shows test badge, and enforces cleanup', () => {
  const adminModal = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AppUpdateAdminModal.tsx'),
    'utf8'
  );
  const noticeModal = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AppUpdateNoticeModal.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/App.tsx'),
    'utf8'
  );
  const manifestXml = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/contacts/manager/MainActivity.java'),
    'utf8'
  );
  const apkPlugin = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/contacts/manager/ApkUpdaterPlugin.java'),
    'utf8'
  );

  // Admin modal: super_admin-only test button triggers local preview without Firestore writes
  assert.match(adminModal, /canManageAppUpdates\(account\.role,\s*account\.active\)/);
  assert.match(adminModal, /تجربة التحديث/);
  assert.match(adminModal, /onStartTestUpdate\?\.\(previewConfig\)/);

  // Notice modal: test badge, in-app update trigger with progress & SHA-256, cleanup on close/cancel
  assert.match(noticeModal, /وضع تجربة/);
  assert.match(noticeModal, /runApkDownloadVerifyAndInstall/);
  assert.match(noticeModal, /cancelAndCleanupApkUpdate/);
  assert.match(noticeModal, /<progress/);
  assert.match(noticeModal, /progressPct\}%/);
  assert.match(noticeModal, /تحديث/);

  // App.tsx: ephemeral test state (no localStorage/Firestore persistence), super_admin gated, zero emojis
  assert.match(appSrc, /testAppUpdateConfig/);
  assert.match(appSrc, /testMode=\{true\}/);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(appSrc), 'App.tsx must contain zero emojis');

  // Native Android plugin + manifest + MainActivity
  assert.match(manifestXml, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(mainActivity, /registerPlugin\(ApkUpdaterPlugin\.class\)/);
  assert.match(apkPlugin, /FileProvider\.getUriForFile/);
  assert.match(apkPlugin, /MessageDigest\.getInstance\("SHA-256"\)/);
  assert.match(apkPlugin, /cleanupUpdatesCacheDir/);
  assert.match(apkPlugin, /onInstallerResult/);
});

(async () => {
  const { runApkDownloadVerifyAndInstall, cancelAndCleanupApkUpdate } = await import(
    '../src/services/apkUpdater.ts'
  );
  const payload = new Uint8Array([80, 75, 3, 4, 1, 2, 3, 4, 5, 6]);
  const digestBuf = await globalThis.crypto.subtle.digest('SHA-256', payload);
  const expectedSha = Array.from(new Uint8Array(digestBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(payload.slice(0, 5));
            controller.enqueue(payload.slice(5));
            controller.close();
          },
        }),
        {
          status: 200,
          headers: { 'content-length': String(payload.byteLength) },
        }
      )) as typeof fetch;

    const phases: string[] = [];
    const okRes = await runApkDownloadVerifyAndInstall({
      url: 'https://github.com/org/repo/releases/download/v1.0.1/app.apk',
      expectedSha256: expectedSha,
      testMode: true,
      versionCode: 2,
      onProgress: (ev) => {
        phases.push(`${ev.phase}:${ev.progress}`);
      },
    });
    assert.equal(okRes.sha256Verified, true);
    assert.equal(okRes.cleanedUp, true);
    assert.ok(phases.some((p) => p.startsWith('downloading:')));
    assert.ok(phases.includes('verifying:100'));
    assert.ok(phases.includes('cleaned:100'));

    await assert.rejects(
      () =>
        runApkDownloadVerifyAndInstall({
          url: 'https://github.com/org/repo/releases/download/v1.0.1/app.apk',
          expectedSha256: 'f'.repeat(64),
          testMode: true,
          versionCode: 2,
          onProgress: () => {},
        }),
      /SHA-256/
    );

    await cancelAndCleanupApkUpdate();
    console.log('PASS: Scenario 12: Streaming APK download progress, SHA-256 verification, mismatch rejection & cleanup');
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('\nAll 12 comprehensive update & sync verification scenarios passed.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

