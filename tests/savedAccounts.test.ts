import assert from 'node:assert/strict';
import {
  computeAccountInitial,
  createSavedAccountsService,
  sanitizeSafePhotoUrl,
  type FirebaseUserSnapshot,
  type SavedAccountRecord,
  type SavedAccountsStoreAdapter,
} from '../src/services/savedAccounts';

function createMemoryStore(): SavedAccountsStoreAdapter {
  const records = new Map<string, SavedAccountRecord>();
  let keyEntry: unknown = undefined;

  return {
    async getAllRecords() {
      return Array.from(records.values());
    },
    async getRecord(uid: string) {
      return records.get(uid);
    },
    async putRecord(record: SavedAccountRecord) {
      records.set(record.uid, record);
    },
    async deleteRecord(uid: string) {
      records.delete(uid);
    },
    async getKeyEntry() {
      return keyEntry;
    },
    async putKeyEntry(entry: unknown) {
      keyEntry = entry;
    },
  };
}

async function run() {
  // 1. Initial & safe photoURL helpers
  assert.equal(computeAccountInitial('أحمد علي', 'ahmed@example.com'), 'أ');
  assert.equal(computeAccountInitial('tarek', 'tarek@example.com'), 'T');
  assert.equal(computeAccountInitial('', 'user@example.com'), 'U');
  assert.equal(sanitizeSafePhotoUrl('https://lh3.googleusercontent.com/a/avatar.jpg'), 'https://lh3.googleusercontent.com/a/avatar.jpg');
  assert.equal(sanitizeSafePhotoUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafePhotoUrl('data:text/html,<script>alert(1)</script>'), null);

  const store = createMemoryStore();
  let verifierBehavior: 'valid' | 'expired' | 'network_error' = 'valid';
  let fakeNow = Date.now();

  const service = createSavedAccountsService(store, {
    sessionTtlMs: 1000 * 60 * 60, // 1 hour
    nowProvider: () => fakeNow,
    tokenVerifier: async (rt: string) => {
      if (verifierBehavior === 'expired') {
        return { valid: false, expired: true };
      }
      if (verifierBehavior === 'network_error') {
        return { valid: false, expired: false, networkError: true };
      }
      return {
        valid: true,
        expired: false,
        idToken: `fresh-id-for-${rt}`,
        refreshToken: `rotated-${rt}`,
        expirationTime: fakeNow + 3600_000,
      };
    },
  });

  // Empty store initially
  assert.equal((await service.listSavedAccounts()).length, 0);

  // 2. Save authenticated account with secret refresh token (never any password)
  const secretRefreshToken = 'SUPER_SECRET_REFRESH_TOKEN_XYZ_987';
  const snapshot1: FirebaseUserSnapshot & { password?: string } = {
    uid: 'uid-1',
    email: 'Sara@Example.com',
    emailVerified: true,
    isAnonymous: false,
    displayName: 'سارة محمد',
    photoURL: 'https://example.com/sara.png',
    providerData: [{ providerId: 'password', uid: 'sara@example.com' }],
    stsTokenManager: {
      refreshToken: secretRefreshToken,
      accessToken: 'ACCESS_TOKEN_1',
      expirationTime: fakeNow + 3600_000,
    },
    password: 'SHOULD_NEVER_BE_STORED',
  };

  const saved1 = await service.saveAuthenticatedAccount({
    snapshot: snapshot1,
    now: fakeNow + 10_000,
  });

  assert.equal(saved1.uid, 'uid-1');
  assert.equal(saved1.displayName, 'سارة محمد');
  assert.equal(saved1.email, 'sara@example.com');
  assert.equal(saved1.initial, 'س');
  assert.equal(saved1.photoURL, 'https://example.com/sara.png');
  assert.equal(saved1.sessionExpired, false);
  assert.equal(saved1.hasEncryptedSession, true);

  // Verify raw stored record has encrypted session and zero plaintext tokens or passwords
  const rawStored = await store.getRecord('uid-1');
  assert.ok(rawStored?.encryptedSession);
  const rawJson = JSON.stringify(rawStored);
  assert.equal(rawJson.includes(secretRefreshToken), false);
  assert.equal(rawJson.includes('ACCESS_TOKEN_1'), false);
  assert.equal(rawJson.includes('SHOULD_NEVER_BE_STORED'), false);

  // Verify decryption works cleanly via Web Crypto AES-GCM
  const decrypted = await service.decryptSavedSessionForTest('uid-1');
  assert.ok(decrypted);
  assert.equal(decrypted!.stsTokenManager.refreshToken, secretRefreshToken);
  assert.equal((decrypted as unknown as Record<string, unknown>).password, undefined);

  // 3. Save a second account without photo (uses first letter fallback)
  await service.saveAuthenticatedAccount({
    snapshot: {
      uid: 'uid-2',
      email: 'ali@example.com',
      emailVerified: true,
      isAnonymous: false,
      displayName: 'علي حسن',
      providerData: [{ providerId: 'google.com', uid: 'ali@example.com' }],
      stsTokenManager: {
        refreshToken: 'RT_ALI_2',
        accessToken: 'AT_ALI_2',
      },
    },
    now: fakeNow + 20_000,
  });

  const listed = await service.listSavedAccounts();
  assert.equal(listed.length, 2);
  // Ordered most-recently-used first
  assert.equal(listed[0].uid, 'uid-2');
  assert.equal(listed[1].uid, 'uid-1');
  assert.equal(listed[0].photoURL, null);
  assert.equal(listed[0].initial, 'ع');

  // 4. Click saved account -> verifies & rotates token
  verifierBehavior = 'valid';
  const prep1 = await service.prepareSavedSessionForSignIn('uid-1', { online: true, now: fakeNow + 30_000 });
  assert.equal(prep1.status, 'restored');
  if (prep1.status === 'restored') {
    assert.equal(prep1.snapshot.stsTokenManager.accessToken, `fresh-id-for-${secretRefreshToken}`);
    assert.equal(prep1.snapshot.stsTokenManager.refreshToken, `rotated-${secretRefreshToken}`);
  }

  // 5. Transient network error preserves encrypted session (doesn't wipe it)
  verifierBehavior = 'network_error';
  const netFail = await service.prepareSavedSessionForSignIn('uid-1', { online: true, now: fakeNow + 31_000 });
  assert.equal(netFail.status, 'error');
  const afterNetFail = await store.getRecord('uid-1');
  assert.ok(afterNetFail?.encryptedSession);
  assert.equal(afterNetFail?.sessionExpired, false);

  // 6. Offline mode restores valid non-expired encrypted session
  const offlineRestore = await service.prepareSavedSessionForSignIn('uid-1', { online: false, now: fakeNow + 32_000 });
  assert.equal(offlineRestore.status, 'restored');

  // 7. Server-rejected expired/revoked token marks account expired & wipes token, keeping card
  verifierBehavior = 'expired';
  const expiredRes = await service.prepareSavedSessionForSignIn('uid-1', { online: true, now: fakeNow + 35_000 });
  assert.equal(expiredRes.status, 'expired');
  const recAfterExpiry = await store.getRecord('uid-1');
  assert.ok(recAfterExpiry);
  assert.equal(recAfterExpiry!.sessionExpired, true);
  assert.equal(recAfterExpiry!.encryptedSession, null);

  // 8. Local TTL expiration on uid-2 also transitions to expired
  const ttlExpired = await service.prepareSavedSessionForSignIn('uid-2', {
    online: false,
    now: fakeNow + 20_000 + 1000 * 60 * 60 + 1,
  });
  assert.equal(ttlExpired.status, 'expired');

  // 9. Remove account removes ONLY from saved list on device, leaves other accounts untouched
  await service.removeSavedAccount('uid-1');
  const remaining = await service.listSavedAccounts();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].uid, 'uid-2');

  await service.removeSavedAccount('uid-2');
  assert.equal((await service.listSavedAccounts()).length, 0);

  console.log('SAVED_ACCOUNTS_ALL_TESTS_PASSED');
}

void run();
