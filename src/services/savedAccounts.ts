import { deleteApp, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeAuth,
  updateCurrentUser,
  type Persistence,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, applyAuthPersistence } from '../firebase';
import { cacheSessionAccount } from './offlineDb';
import type { UserAccount } from '../types/contact';

const SAVED_ACCOUNT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SAVED_ACCOUNTS_DB_NAME = 'contacts_saved_accounts_v1';
const SAVED_ACCOUNTS_DB_VERSION = 1;
const STORE_ACCOUNTS = 'saved_accounts';
const STORE_KEYSTORE = 'keystore';
const MASTER_KEY_ID = 'device_aes_gcm_key_v1';

interface EncryptedSessionPayload {
  iv: string;
  ciphertext: string;
  keyVersion: number;
}

export interface FirebaseUserSnapshot {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAnonymous: boolean;
  displayName?: string;
  photoURL?: string;
  phoneNumber?: string;
  tenantId?: string;
  createdAt?: string;
  lastLoginAt?: string;
  providerData?: Array<Record<string, unknown>>;
  stsTokenManager: {
    refreshToken: string;
    accessToken?: string;
    expirationTime?: number;
    apiKey?: string;
  };
  apiKey?: string;
  appName?: string;
  cachedProfile?: UserAccount;
}

export interface SavedAccountRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  initial: string;
  providerId: string;
  savedAt: number;
  lastUsedAt: number;
  sessionExpiresAt: number;
  sessionExpired: boolean;
  encryptedSession: EncryptedSessionPayload | null;
}

export type PublicSavedAccount = Omit<SavedAccountRecord, 'encryptedSession'> & {
  hasEncryptedSession: boolean;
};

export interface SavedAccountsStoreAdapter {
  getAllRecords(): Promise<SavedAccountRecord[]>;
  getRecord(uid: string): Promise<SavedAccountRecord | undefined>;
  putRecord(record: SavedAccountRecord): Promise<void>;
  deleteRecord(uid: string): Promise<void>;
  getKeyEntry(): Promise<unknown>;
  putKeyEntry(entry: unknown): Promise<void>;
}

interface StoredRawKeyEntry {
  kind: 'raw_jwk';
  jwk: JsonWebKey;
}

interface StoredCryptoKeyEntry {
  kind: 'crypto_key';
  key: CryptoKey;
}

export function sanitizeSafePhotoUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function computeAccountInitial(displayName: string, email: string): string {
  const cleanName = String(displayName || '').trim();
  if (cleanName.length > 0) {
    const firstChar = Array.from(cleanName)[0] || '';
    if (firstChar) {
      return /[a-z]/.test(firstChar) ? firstChar.toUpperCase() : firstChar;
    }
  }
  const cleanEmail = String(email || '').trim();
  if (cleanEmail.length > 0) {
    const firstChar = Array.from(cleanEmail)[0] || '';
    if (firstChar) {
      return /[a-z]/.test(firstChar) ? firstChar.toUpperCase() : firstChar;
    }
  }
  return 'ح';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openSavedAccountsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SAVED_ACCOUNTS_DB_NAME, SAVED_ACCOUNTS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ACCOUNTS)) {
        db.createObjectStore(STORE_ACCOUNTS, { keyPath: 'uid' });
      }
      if (!db.objectStoreNames.contains(STORE_KEYSTORE)) {
        db.createObjectStore(STORE_KEYSTORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open saved accounts DB'));
  });
}

function runIdbRequest<T>(
  mode: IDBTransactionMode,
  storeName: string,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openSavedAccountsDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = fn(store);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB request error'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
        tx.onabort = () => db.close();
      })
  );
}

function createIndexedDbSavedAccountsStore(): SavedAccountsStoreAdapter {
  return {
    async getAllRecords(): Promise<SavedAccountRecord[]> {
      if (typeof indexedDB === 'undefined') return [];
      const rows = await runIdbRequest<SavedAccountRecord[]>('readonly', STORE_ACCOUNTS, (s) =>
        s.getAll()
      );
      return Array.isArray(rows) ? rows : [];
    },
    async getRecord(uid: string): Promise<SavedAccountRecord | undefined> {
      if (typeof indexedDB === 'undefined') return undefined;
      return runIdbRequest<SavedAccountRecord | undefined>('readonly', STORE_ACCOUNTS, (s) =>
        s.get(uid)
      );
    },
    async putRecord(record: SavedAccountRecord): Promise<void> {
      if (typeof indexedDB === 'undefined') return;
      await runIdbRequest('readwrite', STORE_ACCOUNTS, (s) => s.put(record));
    },
    async deleteRecord(uid: string): Promise<void> {
      if (typeof indexedDB === 'undefined') return;
      await runIdbRequest('readwrite', STORE_ACCOUNTS, (s) => s.delete(uid));
    },
    async getKeyEntry(): Promise<unknown> {
      if (typeof indexedDB === 'undefined') return undefined;
      const row = await runIdbRequest<{ id: string; value: unknown } | undefined>(
        'readonly',
        STORE_KEYSTORE,
        (s) => s.get(MASTER_KEY_ID)
      );
      return row?.value;
    },
    async putKeyEntry(value: unknown): Promise<void> {
      if (typeof indexedDB === 'undefined') return;
      await runIdbRequest('readwrite', STORE_KEYSTORE, (s) =>
        s.put({ id: MASTER_KEY_ID, value })
      );
    },
  };
}

function getWebCrypto(): SubtleCrypto | null {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    return null;
  }
  return globalThis.crypto.subtle;
}

async function resolveOrCreateDeviceKey(
  store: SavedAccountsStoreAdapter
): Promise<CryptoKey | null> {
  const subtle = getWebCrypto();
  if (!subtle) return null;

  const existing = await store.getKeyEntry().catch(() => undefined);
  if (existing && typeof existing === 'object') {
    const entry = existing as Partial<StoredCryptoKeyEntry> | Partial<StoredRawKeyEntry>;
    if (entry.kind === 'crypto_key' && 'key' in entry && entry.key) {
      return entry.key;
    }
    if (entry.kind === 'raw_jwk' && 'jwk' in entry && entry.jwk) {
      try {
        return await subtle.importKey(
          'jwk',
          entry.jwk,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt']
        );
      } catch {
        // Key entry corrupted; regenerate below
      }
    }
  }

  // Prefer non-extractable CryptoKey persisted via IndexedDB structured clone
  try {
    const nonExtractableKey = await subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    await store.putKeyEntry({
      kind: 'crypto_key',
      key: nonExtractableKey,
    } satisfies StoredCryptoKeyEntry);
    return nonExtractableKey;
  } catch {
    // Fallback for WebViews/stores unable to structured-clone CryptoKey: store JWK inside IDB keystore
    try {
      const extractableKey = await subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
      const jwk = await subtle.exportKey('jwk', extractableKey);
      await store.putKeyEntry({
        kind: 'raw_jwk',
        jwk,
      } satisfies StoredRawKeyEntry);
      return extractableKey;
    } catch {
      return null;
    }
  }
}

async function encryptSessionSnapshot(
  store: SavedAccountsStoreAdapter,
  snapshot: FirebaseUserSnapshot
): Promise<EncryptedSessionPayload | null> {
  const subtle = getWebCrypto();
  if (!subtle || typeof globalThis.crypto?.getRandomValues !== 'function') {
    return null;
  }
  const key = await resolveOrCreateDeviceKey(store);
  if (!key) return null;

  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );

  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    keyVersion: 1,
  };
}

async function decryptSessionSnapshot(
  store: SavedAccountsStoreAdapter,
  payload: EncryptedSessionPayload | null | undefined
): Promise<FirebaseUserSnapshot | null> {
  if (!payload || !payload.iv || !payload.ciphertext) return null;
  const subtle = getWebCrypto();
  if (!subtle) return null;

  const key = await resolveOrCreateDeviceKey(store);
  if (!key) return null;

  try {
    const ivBytes = base64ToBytes(payload.iv);
    const cipherBytes = base64ToBytes(payload.ciphertext);
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBytes) },
      key,
      new Uint8Array(cipherBytes)
    );
    const decoded = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(decoded) as FirebaseUserSnapshot;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.stsTokenManager?.refreshToken) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractFirebaseUserSnapshot(
  firebaseUser: User,
  account?: UserAccount | null
): FirebaseUserSnapshot | null {
  const raw =
    typeof firebaseUser.toJSON === 'function'
      ? (firebaseUser.toJSON() as Record<string, unknown>)
      : null;
  if (!raw || typeof raw.uid !== 'string') return null;

  const sts = raw.stsTokenManager as Record<string, unknown> | undefined;
  const refreshToken =
    (sts && typeof sts.refreshToken === 'string' && sts.refreshToken) ||
    firebaseUser.refreshToken ||
    '';

  if (!refreshToken) return null;

  const email =
    (typeof raw.email === 'string' && raw.email) ||
    firebaseUser.email ||
    account?.email ||
    '';
  if (!email) return null;

  const snapshot: FirebaseUserSnapshot = {
    uid: raw.uid,
    email,
    emailVerified: Boolean(raw.emailVerified ?? firebaseUser.emailVerified),
    isAnonymous: Boolean(raw.isAnonymous ?? firebaseUser.isAnonymous),
    displayName:
      account?.displayName ||
      (typeof raw.displayName === 'string' ? raw.displayName : undefined) ||
      firebaseUser.displayName ||
      undefined,
    photoURL:
      sanitizeSafePhotoUrl(
        (typeof raw.photoURL === 'string' ? raw.photoURL : null) ?? firebaseUser.photoURL
      ) || undefined,
    phoneNumber:
      typeof raw.phoneNumber === 'string' ? raw.phoneNumber : undefined,
    tenantId: typeof raw.tenantId === 'string' ? raw.tenantId : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    lastLoginAt: typeof raw.lastLoginAt === 'string' ? raw.lastLoginAt : undefined,
    providerData: Array.isArray(raw.providerData)
      ? (raw.providerData as Array<Record<string, unknown>>)
      : undefined,
    stsTokenManager: {
      refreshToken,
      accessToken: sts && typeof sts.accessToken === 'string' ? sts.accessToken : undefined,
      expirationTime:
        sts && typeof sts.expirationTime === 'number' ? sts.expirationTime : undefined,
      apiKey: sts && typeof sts.apiKey === 'string' ? sts.apiKey : undefined,
    },
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : undefined,
    appName: typeof raw.appName === 'string' ? raw.appName : undefined,
    ...(account ? { cachedProfile: { ...account } } : {}),
  };

  return snapshot;
}

function resolvePrimaryProviderId(
  snapshot: FirebaseUserSnapshot | null,
  fallback?: string
): string {
  const providers = snapshot?.providerData;
  if (Array.isArray(providers) && providers.length > 0) {
    const hasPassword = providers.some((p) => p?.providerId === 'password');
    if (hasPassword) return 'password';
    const first = providers[0]?.providerId;
    if (typeof first === 'string' && first) return first;
  }
  return fallback || 'password';
}

function toPublicSavedAccount(
  rec: SavedAccountRecord,
  now: number = Date.now()
): PublicSavedAccount {
  return {
    uid: rec.uid,
    email: rec.email,
    displayName: rec.displayName,
    photoURL: rec.photoURL,
    initial: rec.initial,
    providerId: rec.providerId,
    savedAt: rec.savedAt,
    lastUsedAt: rec.lastUsedAt,
    sessionExpiresAt: rec.sessionExpiresAt,
    sessionExpired:
      rec.sessionExpired ||
      !rec.encryptedSession ||
      now > rec.sessionExpiresAt,
    hasEncryptedSession: Boolean(rec.encryptedSession),
  };
}

interface VerifyTokenRefreshResult {
  valid: boolean;
  expired: boolean;
  networkError?: boolean;
  idToken?: string;
  refreshToken?: string;
  expirationTime?: number;
}

async function verifyAndRefreshFirebaseToken(
  refreshToken: string,
  apiKey: string = firebaseConfig.apiKey
): Promise<VerifyTokenRefreshResult> {
  if (!refreshToken || !apiKey) {
    return { valid: false, expired: true };
  }
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      }
    );
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errObj =
        json.error && typeof json.error === 'object'
          ? (json.error as Record<string, unknown>)
          : null;
      const errMsg = String(errObj?.message || '');
      const isAuthRevoked =
        res.status === 400 ||
        res.status === 401 ||
        res.status === 403 ||
        /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|PROJECT_NUMBER_MISMATCH/i.test(
          errMsg
        );
      return { valid: false, expired: isAuthRevoked };
    }
    const idToken = typeof json.id_token === 'string' ? json.id_token : '';
    const nextRefresh =
      typeof json.refresh_token === 'string' && json.refresh_token
        ? json.refresh_token
        : refreshToken;
    const expiresSec = Number(json.expires_in) || 3600;
    if (!idToken) {
      return { valid: false, expired: true };
    }
    return {
      valid: true,
      expired: false,
      idToken,
      refreshToken: nextRefresh,
      expirationTime: Date.now() + expiresSec * 1000,
    };
  } catch {
    return { valid: false, expired: false, networkError: true };
  }
}

async function restoreFirebaseAuthUserFromSnapshot(
  snapshot: FirebaseUserSnapshot
): Promise<void> {
  const uniqueName = `saved_account_restore_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const appOptions: FirebaseOptions = {
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    messagingSenderId: firebaseConfig.messagingSenderId,
    appId: firebaseConfig.appId,
  };

  const persistenceKey = `firebase:authUser:${firebaseConfig.apiKey}:${uniqueName}`;
  const seededSnapshot: FirebaseUserSnapshot = {
    ...snapshot,
    apiKey: firebaseConfig.apiKey,
    appName: uniqueName,
    stsTokenManager: {
      ...snapshot.stsTokenManager,
      apiKey: firebaseConfig.apiKey,
    },
  };

  const memMap = new Map<string, unknown>([[persistenceKey, seededSnapshot]]);

  class SeededMemoryPersistence {
    static type = 'NONE' as const;
    readonly type = 'NONE' as const;
    async _isAvailable(): Promise<boolean> {
      return true;
    }
    async _set(k: string, v: unknown): Promise<void> {
      memMap.set(k, v);
    }
    async _get(k: string): Promise<unknown> {
      return memMap.get(k) ?? null;
    }
    async _remove(k: string): Promise<void> {
      memMap.delete(k);
    }
    _addListener(): void {}
    _removeListener(): void {}
  }

  const secondaryApp = initializeApp(appOptions, uniqueName);
  try {
    const secondaryAuth = initializeAuth(secondaryApp, {
      persistence: SeededMemoryPersistence as unknown as Persistence,
    });
    await secondaryAuth.authStateReady();
    if (!secondaryAuth.currentUser) {
      throw new Error('SAVED_SESSION_INVALID');
    }
    await applyAuthPersistence(true);
    await updateCurrentUser(auth, secondaryAuth.currentUser);
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

type RestoreSavedAccountResult =
  | { status: 'restored'; snapshot: FirebaseUserSnapshot }
  | { status: 'expired'; reason: string }
  | { status: 'error'; reason: string };

export function createSavedAccountsService(
  store: SavedAccountsStoreAdapter,
  options?: {
    tokenVerifier?: (refreshToken: string) => Promise<VerifyTokenRefreshResult>;
    sessionTtlMs?: number;
    nowProvider?: () => number;
  }
) {
  const tokenVerifier =
    options?.tokenVerifier ??
    ((rt: string) => verifyAndRefreshFirebaseToken(rt, firebaseConfig.apiKey));
  const sessionTtlMs = options?.sessionTtlMs ?? SAVED_ACCOUNT_SESSION_TTL_MS;
  const nowProvider = options?.nowProvider ?? (() => Date.now());

  return {
    async listSavedAccounts(): Promise<PublicSavedAccount[]> {
      const now = nowProvider();
      const records = await store.getAllRecords();
      return records
        .slice()
        .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
        .map((rec) => toPublicSavedAccount(rec, now));
    },

    async saveAuthenticatedAccount(params: {
      snapshot: FirebaseUserSnapshot;
      account?: UserAccount | null;
      now?: number;
    }): Promise<PublicSavedAccount> {
      const now = params.now ?? nowProvider();
      const { snapshot, account } = params;
      const existing = await store.getRecord(snapshot.uid);

      const displayName = (
        account?.displayName ||
        snapshot.displayName ||
        snapshot.email.split('@')[0] ||
        'حساب محفوظ'
      ).trim();
      const email = (account?.email || snapshot.email).trim().toLowerCase();
      const photoURL = sanitizeSafePhotoUrl(snapshot.photoURL) ?? existing?.photoURL ?? null;
      const initial = computeAccountInitial(displayName, email);
      const providerId = resolvePrimaryProviderId(snapshot, existing?.providerId);

      let resolvedCachedProfile = account ? { ...account } : snapshot.cachedProfile;
      if (!resolvedCachedProfile && existing?.encryptedSession) {
        const previousSnapshot = await decryptSessionSnapshot(store, existing.encryptedSession);
        if (previousSnapshot?.cachedProfile) {
          resolvedCachedProfile = previousSnapshot.cachedProfile;
        }
      }

      // Strip any accidental password-like keys defensively (never store passwords)
      const safeSnapshot: FirebaseUserSnapshot = {
        uid: snapshot.uid,
        email,
        emailVerified: Boolean(snapshot.emailVerified),
        isAnonymous: Boolean(snapshot.isAnonymous),
        displayName,
        ...(photoURL ? { photoURL } : {}),
        ...(snapshot.phoneNumber ? { phoneNumber: snapshot.phoneNumber } : {}),
        ...(snapshot.tenantId ? { tenantId: snapshot.tenantId } : {}),
        ...(snapshot.createdAt ? { createdAt: snapshot.createdAt } : {}),
        ...(snapshot.lastLoginAt ? { lastLoginAt: snapshot.lastLoginAt } : {}),
        ...(snapshot.providerData ? { providerData: snapshot.providerData } : {}),
        stsTokenManager: {
          refreshToken: snapshot.stsTokenManager.refreshToken,
          ...(snapshot.stsTokenManager.accessToken
            ? { accessToken: snapshot.stsTokenManager.accessToken }
            : {}),
          ...(snapshot.stsTokenManager.expirationTime
            ? { expirationTime: snapshot.stsTokenManager.expirationTime }
            : {}),
        },
        ...(resolvedCachedProfile ? { cachedProfile: { ...resolvedCachedProfile } } : {}),
      };

      const encryptedSession = await encryptSessionSnapshot(store, safeSnapshot);

      const record: SavedAccountRecord = {
        uid: snapshot.uid,
        email,
        displayName,
        photoURL,
        initial,
        providerId,
        savedAt: existing?.savedAt ?? now,
        lastUsedAt: now,
        sessionExpiresAt: now + sessionTtlMs,
        sessionExpired: encryptedSession === null,
        encryptedSession,
      };

      await store.putRecord(record);
      return toPublicSavedAccount(record, now);
    },

    async markSessionExpired(uid: string): Promise<void> {
      const existing = await store.getRecord(uid);
      if (!existing) return;
      await store.putRecord({
        ...existing,
        sessionExpired: true,
        encryptedSession: null,
      });
    },

    async removeSavedAccount(uid: string): Promise<void> {
      await store.deleteRecord(uid);
    },

    async decryptSavedSessionForTest(
      uid: string
    ): Promise<FirebaseUserSnapshot | null> {
      const rec = await store.getRecord(uid);
      if (!rec) return null;
      return decryptSessionSnapshot(store, rec.encryptedSession);
    },

    async prepareSavedSessionForSignIn(
      uid: string,
      opts?: { online?: boolean; now?: number }
    ): Promise<RestoreSavedAccountResult> {
      const now = opts?.now ?? Date.now();
      const online = opts?.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine);
      const rec = await store.getRecord(uid);
      if (!rec) {
        return { status: 'expired', reason: 'لم يعد الحساب محفوظاً على هذا الجهاز.' };
      }

      if (rec.sessionExpired || now > rec.sessionExpiresAt || !rec.encryptedSession) {
        await this.markSessionExpired(uid);
        return {
          status: 'expired',
          reason: 'انتهت صلاحية الجلسة المحفوظة لهذا الحساب؛ أدخل كلمة المرور للمتابعة.',
        };
      }

      const decrypted = await decryptSessionSnapshot(store, rec.encryptedSession);
      if (!decrypted || !decrypted.stsTokenManager?.refreshToken) {
        await this.markSessionExpired(uid);
        return {
          status: 'expired',
          reason: 'تعذر التحقق من الجلسة المحفوظة؛ أدخل كلمة المرور للمتابعة.',
        };
      }

      if (online) {
        const verified = await tokenVerifier(decrypted.stsTokenManager.refreshToken);
        if (!verified.valid) {
          if (verified.expired) {
            await this.markSessionExpired(uid);
            return {
              status: 'expired',
              reason: 'انتهت صلاحية الجلسة المحفوظة لهذا الحساب؛ أدخل كلمة المرور للمتابعة.',
            };
          }
          return {
            status: 'error',
            reason: 'تعذر الاتصال بخادم المصادقة؛ تحقق من اتصالك بالإنترنت وحاول مجدداً.',
          };
        }

        const refreshedSnapshot: FirebaseUserSnapshot = {
          ...decrypted,
          stsTokenManager: {
            ...decrypted.stsTokenManager,
            accessToken: verified.idToken ?? decrypted.stsTokenManager.accessToken,
            refreshToken: verified.refreshToken ?? decrypted.stsTokenManager.refreshToken,
            expirationTime: verified.expirationTime ?? decrypted.stsTokenManager.expirationTime,
          },
        };

        const reEncrypted = await encryptSessionSnapshot(store, refreshedSnapshot);
        await store.putRecord({
          ...rec,
          lastUsedAt: now,
          sessionExpired: false,
          encryptedSession: reEncrypted ?? rec.encryptedSession,
        });

        return { status: 'restored', snapshot: refreshedSnapshot };
      }

      await store.putRecord({
        ...rec,
        lastUsedAt: now,
      });
      return { status: 'restored', snapshot: decrypted };
    },
  };
}

const defaultStore = createIndexedDbSavedAccountsStore();
const defaultService = createSavedAccountsService(defaultStore);

export const listSavedAccounts = () => defaultService.listSavedAccounts();
export const removeSavedAccountFromDevice = (uid: string) =>
  defaultService.removeSavedAccount(uid);

export async function saveAuthenticatedAccountToDevice(
  firebaseUser: User,
  account?: UserAccount | null
): Promise<PublicSavedAccount | null> {
  const snapshot = extractFirebaseUserSnapshot(firebaseUser, account);
  if (!snapshot) return null;
  return defaultService.saveAuthenticatedAccount({ snapshot, account });
}

export async function signInWithSavedAccountOnDevice(
  uid: string
): Promise<RestoreSavedAccountResult> {
  const prep = await defaultService.prepareSavedSessionForSignIn(uid);
  if (prep.status !== 'restored') {
    return prep;
  }
  try {
    if (
      typeof navigator !== 'undefined' &&
      !navigator.onLine &&
      prep.snapshot.cachedProfile
    ) {
      await cacheSessionAccount(prep.snapshot.cachedProfile).catch(() => {});
    }
    await restoreFirebaseAuthUserFromSnapshot(prep.snapshot);
    return prep;
  } catch {
    await defaultService.markSessionExpired(uid);
    return {
      status: 'expired',
      reason: 'انتهت صلاحية الجلسة المحفوظة لهذا الحساب؛ أدخل كلمة المرور للمتابعة.',
    };
  }
}
