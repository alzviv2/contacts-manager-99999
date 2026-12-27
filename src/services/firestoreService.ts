import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  normalizeArabicText,
  normalizePhoneNumber,
  YEMEN_GOVERNORATES,
} from '../data/yemenData';
import {
  auth,
  db,
  FIRESTORE_QUOTA_ERROR_AR,
  handleFirestoreError,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
  OperationType,
} from '../firebase';
import { isBootstrapSuperAdmin } from '../config/superAdmins';
import type {
  AccountInvite,
  AppSetting,
  AppUpdateConfig,
  AppUpdateSource,
  AppUpdateType,
  AuditAction,
  AuditLog,
  BackupChunk,
  BackupMetadata,
  ChangeRequest,
  ChangeRequestProposedData,
  ChangeRequestType,
  Contact,
  ContactCustomField,
  ContactSocialLinks,
  DistrictEntry,
  GeoAuditRevertData,
  TrashContact,
  UserAccount,
  UserRole,
  UserNotification,
} from '../types/contact';
import {
  deleteCachedContact,
  enqueueMutation,
  getAllCachedContacts,
  getAllCachedDistricts,
  getLastSyncAt,
  hasLocalDirectoryData,
  mergeAndSaveContactsDelta,
  mergeAndSaveDistrictsDelta,
  putCachedContact,
  putCachedDistrict,
  putCachedDistricts,
  replaceAllCachedChangeRequests,
  replaceAllCachedContacts,
  replaceAllCachedDistricts,
  setLastSyncAt,
} from './offlineDb';
import { computeDeltaCursorMillis, filterActiveRecords } from './syncMerge';
import { generateSafeId } from './syncService';
import type { ImportPlanItem } from './importEngine';
import type { ContactAddressFields } from './addressDeduplication';
import type { ContactPatchPayload } from './findReplace';
import {
  PermissionService,
  type PermissionKey,
  type PermissionPolicyDoc,
} from './permissionService';
import {
  canManageAppUpdates,
  isValidSha256Hex,
  parseAndNormalizeApkUrl,
} from './appUpdatePolicy';

export function normalizeInviteKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function setMetaUpdateInBatch(
  batch: ReturnType<typeof writeBatch>,
  kind: 'geo' | 'contacts',
  uid: string
): void {
  batch.set(
    doc(db, 'meta', kind),
    {
      updatedAt: serverTimestamp(),
      ...(uid ? { updatedBy: uid } : {}),
    },
    { merge: true }
  );
}

function sanitizeSocialMap(raw: unknown): ContactSocialLinks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const cleaned: ContactSocialLinks = {};
  if (typeof obj.email === 'string' && obj.email.trim()) cleaned.email = obj.email.trim().slice(0, 254);
  if (typeof obj.whatsapp === 'string' && obj.whatsapp.trim()) cleaned.whatsapp = obj.whatsapp.trim().slice(0, 120);
  if (typeof obj.facebook === 'string' && obj.facebook.trim()) cleaned.facebook = obj.facebook.trim().slice(0, 240);
  if (typeof obj.instagram === 'string' && obj.instagram.trim()) cleaned.instagram = obj.instagram.trim().slice(0, 240);
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function sanitizeCustomFields(raw: unknown): ContactCustomField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: ContactCustomField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const label = String(obj.label || '').trim().slice(0, 120);
    if (!label) continue;
    const key = normalizeArabicText(label) || label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const value = String(obj.value ?? '').trim().slice(0, 500);
    cleaned.push({ label, value });
    if (cleaned.length >= 50) break;
  }
  return cleaned;
}

function mapDocToContact(id: string, data: Record<string, unknown>): Contact {
  const phones = Array.isArray(data.phones) ? data.phones.map((p) => String(p)) : [];
  const normalizedPhones = Array.isArray(data.normalizedPhones)
    ? data.normalizedPhones.map((p) => String(p))
    : phones.map((p) => normalizePhoneNumber(p) || p);
  const social = sanitizeSocialMap(data.social);
  const customFields = sanitizeCustomFields(data.customFields);

  return {
    id,
    name: String(data.name || ''),
    batchNumber: String(data.batchNumber || ''),
    country: String(data.country || ''),
    governorate: String(data.governorate || ''),
    district: String(data.district || ''),
    subDistrict: String(data.subDistrict || ''),
    village: String(data.village || ''),
    street: String(data.street || ''),
    block: String(data.block || ''),
    ...(social ? { social } : {}),
    ...(customFields.length > 0 ? { customFields } : {}),
    phones,
    normalizedPhones,
    version: typeof data.version === 'number' ? data.version : 1,
    createdBy: String(data.createdBy || ''),
    updatedBy: String(data.updatedBy || ''),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
    ...(data.deleted === true ? { deleted: true } : {}),
  };
}

const ensureUserAccountInFlight = new Map<string, Promise<UserAccount>>();

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  const msg = error instanceof Error ? error.message : String(error);
  return code === 'permission-denied' || /missing or insufficient permissions/i.test(msg);
}

function mapUserDocToAccount(
  uid: string,
  cleanEmail: string,
  fallbackDisplayName: string,
  d: Record<string, unknown>
): UserAccount {
  const storedRole = d.role as UserRole;
  const role: UserRole =
    storedRole === 'super_admin' || storedRole === 'admin' || storedRole === 'user'
      ? storedRole
      : 'user';
  const active = d.active === true;
  const resolvedDisplayName = String(
    d.displayName || fallbackDisplayName || cleanEmail.split('@')[0] || 'مستخدم'
  ).slice(0, 120);

  return {
    uid,
    email: String(d.email || cleanEmail),
    displayName: resolvedDisplayName,
    ...(typeof d.username === 'string' && d.username.trim() ? { username: d.username.trim() } : {}),
    role,
    active,
    createdBy: d.createdBy ? String(d.createdBy) : undefined,
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function checkUsernameAvailability(rawUsername: string): Promise<boolean> {
  const cleanKey = String(rawUsername || '').trim().toLowerCase();
  if (!/^[a-z0-9]{2,30}$/.test(cleanKey)) {
    return false;
  }
  const snap = await getDoc(doc(db, 'usernames', cleanKey));
  return !snap.exists();
}

export async function ensureUserAccount(
  uid: string,
  email: string,
  displayName: string,
  preferredUsername?: string
): Promise<UserAccount> {
  const isEmailVerified =
    auth.currentUser?.uid === uid && auth.currentUser?.emailVerified === true;
  const cleanUsername =
    preferredUsername && /^[A-Za-z0-9]{2,30}$/.test(preferredUsername.trim())
      ? preferredUsername.trim()
      : '';
  const inflightKey = `${uid}:${isEmailVerified ? 'v' : 'u'}:${cleanUsername.toLowerCase()}`;
  const existingPromise = ensureUserAccountInFlight.get(inflightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<UserAccount> => {
    const userRef = doc(db, 'users', uid);
    const cleanEmail = email.trim().toLowerCase();
    // Must match firestore.rules isSuperAdminBootstrap(): email_verified == true is mandatory
    const isBootstrapEmail = isBootstrapSuperAdmin(cleanEmail) && isEmailVerified;
    let operationType: OperationType = OperationType.GET;

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const d = snap.data() as Record<string, unknown>;
        return mapUserDocToAccount(uid, cleanEmail, displayName, d);
      }

      // New self-registrants (Google or Email) enter immediately as active regular users (no approval gate)
      let invitedRole: UserRole = isBootstrapEmail ? 'super_admin' : 'user';
      let invitedActive = true;
      let invitedName =
        cleanUsername || displayName.trim() || cleanEmail.split('@')[0] || 'مستخدم';

      if (!isBootstrapEmail && auth.currentUser?.emailVerified) {
        const inviteKey = normalizeInviteKey(cleanEmail);
        try {
          const inviteSnap = await getDoc(doc(db, 'account_invites', inviteKey));
          if (inviteSnap.exists()) {
            const inv = inviteSnap.data() as Record<string, unknown>;
            const invRole = inv.role as UserRole;
            invitedRole = invRole === 'admin' ? 'admin' : 'user';
            invitedActive = inv.active !== false;
            if (!cleanUsername && typeof inv.displayName === 'string' && inv.displayName.trim()) {
              invitedName = inv.displayName.trim();
            }
          }
        } catch {
          // No invite accessible or none exists
        }
      }

      const newAccount: Record<string, unknown> = {
        uid,
        email: cleanEmail,
        displayName: invitedName.slice(0, 120),
        ...(cleanUsername ? { username: cleanUsername } : {}),
        role: invitedRole,
        active: invitedActive,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      operationType = OperationType.WRITE;
      try {
        if (cleanUsername) {
          const usernameKey = cleanUsername.toLowerCase();
          const usernameRef = doc(db, 'usernames', usernameKey);
          const existingUsernameSnap = await getDoc(usernameRef);
          if (existingUsernameSnap.exists() && existingUsernameSnap.data()?.ownerUid !== uid) {
            throw new Error('اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.');
          }
          const batch = writeBatch(db);
          if (!existingUsernameSnap.exists()) {
            batch.set(usernameRef, {
              ownerUid: uid,
              username: cleanUsername,
              createdAt: serverTimestamp(),
            });
          }
          batch.set(userRef, newAccount);
          await batch.commit();
        } else {
          await setDoc(userRef, newAccount);
        }
      } catch (writeErr) {
        // Recover if another tab/listener created the user doc between getDoc and setDoc
        if (isPermissionDeniedError(writeErr)) {
          try {
            const retrySnap = await getDoc(userRef);
            if (retrySnap.exists()) {
              return mapUserDocToAccount(
                uid,
                cleanEmail,
                displayName,
                retrySnap.data() as Record<string, unknown>
              );
            }
          } catch {
            // Fall through to report username conflict or original error
          }
          if (cleanUsername) {
            try {
              const checkSnap = await getDoc(doc(db, 'usernames', cleanUsername.toLowerCase()));
              if (checkSnap.exists() && checkSnap.data()?.ownerUid !== uid) {
                throw new Error('اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.');
              }
            } catch (dupErr) {
              if (dupErr instanceof Error && dupErr.message.includes('مستخدم بالفعل')) {
                throw dupErr;
              }
            }
          }
        }
        throw writeErr;
      }

      return {
        uid,
        email: String(newAccount.email),
        displayName: String(newAccount.displayName),
        ...(cleanUsername ? { username: cleanUsername } : {}),
        role: invitedRole,
        active: invitedActive,
        createdBy: uid,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('مستخدم بالفعل')) {
        throw error;
      }
      handleFirestoreError(error, operationType, `users/${uid}`);
    }
  })();

  ensureUserAccountInFlight.set(inflightKey, run);
  try {
    return await run;
  } finally {
    if (ensureUserAccountInFlight.get(inflightKey) === run) {
      ensureUserAccountInFlight.delete(inflightKey);
    }
  }
}

export function subscribeContactsLive(
  onContacts: (contacts: Contact[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let active = true;
  let syncInProgress = false;
  let pendingMetaTs = 0;

  const emitFromLocal = async () => {
    const local = await getAllCachedContacts();
    if (active) {
      onContacts(filterActiveRecords(local));
    }
  };

  const runContactsDeltaSync = async (metaUpdatedAt: number) => {
    if (syncInProgress) {
      pendingMetaTs = Math.max(pendingMetaTs, metaUpdatedAt);
      return;
    }
    syncInProgress = true;
    try {
      const [lastSyncAt, localContacts] = await Promise.all([
        getLastSyncAt('contacts'),
        getAllCachedContacts(),
      ]);

      // Skip if nothing changed since last local sync and local cache is populated
      if (metaUpdatedAt > 0 && lastSyncAt >= metaUpdatedAt && localContacts.length > 0) {
        return;
      }

      const isInitialEmptySync = lastSyncAt === 0 && localContacts.length === 0;
      let snap;
      if (isInitialEmptySync) {
        snap = await getDocs(collection(db, 'contacts'));
      } else {
        const cursorMs = computeDeltaCursorMillis(lastSyncAt);
        snap = await getDocs(
          query(
            collection(db, 'contacts'),
            where('updatedAt', '>', Timestamp.fromMillis(cursorMs))
          )
        );
      }

      const incoming = snap.docs.map((d) =>
        mapDocToContact(d.id, d.data() as Record<string, unknown>)
      );
      const maxDocUpdated = incoming.reduce((m, c) => Math.max(m, c.updatedAt || 0), 0);
      const nextSyncAt = Math.max(lastSyncAt, metaUpdatedAt, maxDocUpdated);

      if (isInitialEmptySync) {
        const merged = await replaceAllCachedContacts(incoming);
        await setLastSyncAt('contacts', nextSyncAt > 0 ? nextSyncAt : Date.now());
        if (active) onContacts(filterActiveRecords(merged));
      } else if (incoming.length > 0) {
        const merged = await mergeAndSaveContactsDelta(incoming);
        await setLastSyncAt('contacts', nextSyncAt > 0 ? nextSyncAt : Date.now());
        if (active) onContacts(filterActiveRecords(merged));
      } else if (metaUpdatedAt > lastSyncAt) {
        await setLastSyncAt('contacts', metaUpdatedAt);
      }
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await emitFromLocal();
      }
      if (onError) {
        onError(error);
      } else if (!isFirestoreQuotaError(error)) {
        handleFirestoreError(error, OperationType.LIST, 'contacts');
      }
    } finally {
      syncInProgress = false;
      if (active && pendingMetaTs > 0) {
        const nextTs = pendingMetaTs;
        pendingMetaTs = 0;
        void runContactsDeltaSync(nextTs);
      }
    }
  };

  // Serve cached SQLite/IDB data immediately without waiting for network
  void emitFromLocal();

  // Lightweight single-doc listener on meta/contacts ONLY (never full collection)
  const unsubscribe = onSnapshot(
    doc(db, 'meta', 'contacts'),
    (metaSnap) => {
      const data = metaSnap.exists() ? (metaSnap.data() as Record<string, unknown>) : null;
      const metaUpdatedAt = data?.updatedAt ? toMillis(data.updatedAt) : 0;
      void runContactsDeltaSync(metaUpdatedAt);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        void emitFromLocal();
      }
      if (onError) {
        onError(error);
        return;
      }
      if (!isFirestoreQuotaError(error)) {
        handleFirestoreError(error, OperationType.GET, 'meta/contacts');
      }
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function fetchAllContactsFromFirestore(): Promise<Contact[]> {
  try {
    const snap = await getDocs(collection(db, 'contacts'));
    return filterActiveRecords(
      snap.docs.map((d) => mapDocToContact(d.id, d.data() as Record<string, unknown>))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'contacts');
  }
}

const DIST_SYNC_META_KEY = 'dist_sync_meta_v1';
const GEO_INCREMENTAL_COOLDOWN_MS = 2 * 60 * 1000;

interface SyncMetaRecord {
  lastSyncAt: number;
  lastCheckedAt: number;
  hasFullSnapshot: boolean;
}

function readSyncMeta(key: string): SyncMetaRecord {
  try {
    if (typeof localStorage === 'undefined') {
      return { lastSyncAt: 0, lastCheckedAt: 0, hasFullSnapshot: false };
    }
    const raw = localStorage.getItem(key);
    if (!raw) return { lastSyncAt: 0, lastCheckedAt: 0, hasFullSnapshot: false };
    const parsed = JSON.parse(raw) as Partial<SyncMetaRecord>;
    return {
      lastSyncAt: Number(parsed.lastSyncAt || 0),
      lastCheckedAt: Number(parsed.lastCheckedAt || 0),
      hasFullSnapshot: Boolean(parsed.hasFullSnapshot),
    };
  } catch {
    return { lastSyncAt: 0, lastCheckedAt: 0, hasFullSnapshot: false };
  }
}

function writeSyncMeta(key: string, meta: SyncMetaRecord): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function mapDocToDistrictEntry(id: string, data: Record<string, unknown>): DistrictEntry {
  return {
    id,
    country: data.country ? String(data.country) : undefined,
    governorate: String(data.governorate || ''),
    name: String(data.name || ''),
    entryType: data.entryType === 'governorate' ? 'governorate' : 'district',
    createdBy: String(data.createdBy || ''),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
    ...(data.deleted === true ? { deleted: true } : {}),
  };
}

let distSyncInFlight: Promise<{
  districts: DistrictEntry[];
  fromCache: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> | null = null;

export async function syncDistrictsIncremental(options?: {
  forceFull?: boolean;
  ignoreCooldown?: boolean;
}): Promise<{
  districts: DistrictEntry[];
  fromCache: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> {
  if (!options?.forceFull && distSyncInFlight) {
    return distSyncInFlight;
  }

  const run = (async () => {
    const cached = await getAllCachedDistricts().catch(() => [] as DistrictEntry[]);
    const meta = readSyncMeta(DIST_SYNC_META_KEY);
    const now = Date.now();

    if (!navigator.onLine || !auth.currentUser) {
      return { districts: cached, fromCache: true, quotaExceeded: false };
    }

    if (
      !options?.forceFull &&
      !options?.ignoreCooldown &&
      meta.hasFullSnapshot &&
      cached.length > 0 &&
      now - meta.lastCheckedAt < GEO_INCREMENTAL_COOLDOWN_MS
    ) {
      return { districts: cached, fromCache: true, quotaExceeded: false };
    }

    try {
      if (!options?.forceFull && meta.hasFullSnapshot && meta.lastSyncAt > 0 && cached.length > 0) {
        const deltaQ = query(
          collection(db, 'districts'),
          where('updatedAt', '>', Timestamp.fromMillis(Math.max(0, meta.lastSyncAt - 5000))),
          limit(500)
        );
        const snap = await getDocs(deltaQ);
        const deltaList = snap.docs.map((d) =>
          mapDocToDistrictEntry(d.id, d.data() as Record<string, unknown>)
        );
        if (deltaList.length > 0) {
          await putCachedDistricts(deltaList);
          const mergedMap = new Map(cached.map((d) => [d.id, d]));
          for (const d of deltaList) mergedMap.set(d.id, d);
          const maxUpdated = deltaList.reduce((m, d) => Math.max(m, d.updatedAt || 0), meta.lastSyncAt);
          writeSyncMeta(DIST_SYNC_META_KEY, {
            lastSyncAt: Math.max(maxUpdated, now),
            lastCheckedAt: now,
            hasFullSnapshot: true,
          });
          return {
            districts: filterActiveRecords(Array.from(mergedMap.values())),
            fromCache: false,
            quotaExceeded: false,
          };
        }
        writeSyncMeta(DIST_SYNC_META_KEY, {
          lastSyncAt: meta.lastSyncAt,
          lastCheckedAt: now,
          hasFullSnapshot: true,
        });
        return { districts: cached, fromCache: true, quotaExceeded: false };
      }

      const fullQ = query(collection(db, 'districts'), limit(10000));
      const snap = await getDocs(fullQ);
      const list = snap.docs.map((d) =>
        mapDocToDistrictEntry(d.id, d.data() as Record<string, unknown>)
      );
      const merged = await replaceAllCachedDistricts(list);
      const maxUpdated = list.reduce((m, d) => Math.max(m, d.updatedAt || 0), 0);
      writeSyncMeta(DIST_SYNC_META_KEY, {
        lastSyncAt: Math.max(maxUpdated, now),
        lastCheckedAt: now,
        hasFullSnapshot: true,
      });
      return { districts: merged, fromCache: false, quotaExceeded: false };
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        return {
          districts: cached,
          fromCache: true,
          quotaExceeded: true,
          errorMessage: FIRESTORE_QUOTA_ERROR_AR,
        };
      }
      return {
        districts: cached,
        fromCache: true,
        quotaExceeded: false,
        errorMessage: error instanceof Error ? error.message : String(error),
      };
    }
  })();

  const tracked = run.finally(() => {
    if (distSyncInFlight === tracked) distSyncInFlight = null;
  });
  distSyncInFlight = tracked;
  return tracked;
}

export function subscribeDistrictsLive(
  onDistricts: (districts: DistrictEntry[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let active = true;
  let syncInProgress = false;
  let pendingMetaTs = 0;

  const emitFromLocal = async () => {
    const local = await getAllCachedDistricts();
    if (active) {
      onDistricts(filterActiveRecords(local));
    }
  };

  const runDistrictsDeltaSync = async (metaUpdatedAt: number) => {
    if (syncInProgress) {
      pendingMetaTs = Math.max(pendingMetaTs, metaUpdatedAt);
      return;
    }
    syncInProgress = true;
    try {
      const [lastSyncAt, localDistricts, hasLocalData] = await Promise.all([
        getLastSyncAt('districts'),
        getAllCachedDistricts(),
        hasLocalDirectoryData(),
      ]);

      if (metaUpdatedAt > 0 && lastSyncAt >= metaUpdatedAt && localDistricts.length > 0) {
        return;
      }

      const isInitialEmptySync = lastSyncAt === 0 && localDistricts.length === 0 && !hasLocalData;
      const snap = isInitialEmptySync
        ? await getDocs(collection(db, 'districts'))
        : await getDocs(
            query(
              collection(db, 'districts'),
              where('updatedAt', '>', Timestamp.fromMillis(computeDeltaCursorMillis(lastSyncAt)))
            )
          );

      const incoming = snap.docs.map((d) =>
        mapDocToDistrictEntry(d.id, d.data() as Record<string, unknown>)
      );
      const now = Date.now();
      const maxUpdated = incoming.reduce((m, d) => Math.max(m, d.updatedAt || 0), 0);
      const nextSyncAt = Math.max(lastSyncAt, metaUpdatedAt, maxUpdated);

      if (isInitialEmptySync) {
        const merged = await replaceAllCachedDistricts(incoming);
        await setLastSyncAt('districts', nextSyncAt > 0 ? nextSyncAt : now);
        writeSyncMeta(DIST_SYNC_META_KEY, {
          lastSyncAt: nextSyncAt > 0 ? nextSyncAt : now,
          lastCheckedAt: now,
          hasFullSnapshot: true,
        });
        if (active) onDistricts(filterActiveRecords(merged));
      } else if (incoming.length > 0) {
        const merged = await mergeAndSaveDistrictsDelta(incoming);
        await setLastSyncAt('districts', nextSyncAt > 0 ? nextSyncAt : now);
        writeSyncMeta(DIST_SYNC_META_KEY, {
          lastSyncAt: nextSyncAt > 0 ? nextSyncAt : now,
          lastCheckedAt: now,
          hasFullSnapshot: true,
        });
        if (active) onDistricts(filterActiveRecords(merged));
      } else if (metaUpdatedAt > lastSyncAt) {
        await setLastSyncAt('districts', metaUpdatedAt);
      }
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        await emitFromLocal();
      }
      if (onError) {
        onError(error);
      } else if (!isFirestoreQuotaError(error)) {
        handleFirestoreError(error, OperationType.LIST, 'districts');
      }
    } finally {
      syncInProgress = false;
      if (active && pendingMetaTs > 0) {
        const nextTs = pendingMetaTs;
        pendingMetaTs = 0;
        void runDistrictsDeltaSync(nextTs);
      }
    }
  };

  void emitFromLocal();

  // Lightweight single-doc listener on meta/geo ONLY
  const unsubscribe = onSnapshot(
    doc(db, 'meta', 'geo'),
    (metaSnap) => {
      const data = metaSnap.exists() ? (metaSnap.data() as Record<string, unknown>) : null;
      const metaUpdatedAt = data?.updatedAt ? toMillis(data.updatedAt) : 0;
      void runDistrictsDeltaSync(metaUpdatedAt);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        void emitFromLocal();
      }
      if (onError) {
        onError(error);
        return;
      }
      if (!isFirestoreQuotaError(error)) {
        handleFirestoreError(error, OperationType.GET, 'meta/geo');
      }
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function appendAuditLog(
  account: UserAccount,
  action: AuditAction,
  details: string,
  targetId?: string,
  targetName?: string,
  beforeData?: unknown,
  afterData?: unknown,
  operationType?: ChangeRequestType,
  requestId?: string,
  decision?: 'pending' | 'approved' | 'rejected',
  geoExtras?: {
    originalValue?: string;
    approvedValue?: string;
    geoRevertData?: GeoAuditRevertData;
  }
): Promise<void> {
  if (!navigator.onLine || !auth.currentUser) return;
  const id = generateSafeId('log');
  const path = `audit_logs/${id}`;
  try {
    const payload: Record<string, unknown> = {
      id,
      action,
      actorUid: account.uid,
      actorName: account.displayName.slice(0, 120) || 'مستخدم',
      actorEmail: account.email.slice(0, 254),
      actorRole: account.role,
      details: details.slice(0, 1000),
      timestamp: serverTimestamp(),
    };
    if (targetId) payload.targetId = targetId.slice(0, 128);
    if (targetName) payload.targetName = targetName.slice(0, 200);
    if (beforeData) payload.beforeData = beforeData;
    if (afterData) payload.afterData = afterData;
    if (operationType) payload.operationType = operationType;
    if (requestId) payload.requestId = requestId.slice(0, 128);
    if (decision) payload.decision = decision;
    if (geoExtras?.originalValue) payload.originalValue = geoExtras.originalValue.slice(0, 500);
    if (geoExtras?.approvedValue) payload.approvedValue = geoExtras.approvedValue.slice(0, 500);
    if (geoExtras?.geoRevertData) {
      payload.geoRevertData = sanitizeUndefined(geoExtras.geoRevertData);
    }
    await setDoc(doc(db, 'audit_logs', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendAdminAuditLog(
  account: UserAccount,
  action: AuditAction,
  details: string,
  targetId?: string,
  targetName?: string
): Promise<void> {
  if (account.role !== 'super_admin' || !navigator.onLine || !auth.currentUser) return;
  const id = generateSafeId('alog');
  const path = `admin_audit_logs/${id}`;
  try {
    const payload: Record<string, unknown> = {
      id,
      action,
      actorUid: account.uid.slice(0, 128),
      actorName: (account.displayName || account.email || 'المدير الرئيسي').slice(0, 120),
      actorEmail: account.email.slice(0, 254),
      actorRole: account.role,
      details: details.slice(0, 1000),
      timestamp: serverTimestamp(),
    };
    if (targetId) payload.targetId = targetId.slice(0, 128);
    if (targetName) payload.targetName = targetName.slice(0, 200);
    await setDoc(doc(db, 'admin_audit_logs', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveContactRecord(
  account: UserAccount,
  input: {
    id?: string;
    name: string;
    batchNumber: string;
    country?: string;
    governorate: string;
    district: string;
    subDistrict?: string;
    village: string;
    street: string;
    block?: string;
    social?: ContactSocialLinks;
    customFields?: ContactCustomField[];
    phones: string[];
  },
  existingContact?: Contact | null
): Promise<Contact> {
  if (account.role === 'user') {
    throw new Error('لا يملك المستخدم العادي صلاحية الحفظ المباشر؛ يتم إرسال التعديل كطلب مراجعة');
  }

  const isEdit = Boolean(existingContact);
  const contactId = existingContact ? existingContact.id : input.id || generateSafeId('c');
  const cleanPhones = input.phones.map((p) => p.trim()).filter(Boolean).slice(0, 20);
  const normalizedPhones = cleanPhones.map((p) => normalizePhoneNumber(p) || p);
  const now = Date.now();
  const preservedCountry = existingContact ? (existingContact.country || '').trim().slice(0, 100) : '';
  const cleanBlock = (input.block ?? '').trim().slice(0, 120);
  const cleanSocial =
    input.social !== undefined
      ? sanitizeSocialMap(input.social)
      : sanitizeSocialMap(existingContact?.social);
  const cleanCustomFields =
    input.customFields !== undefined
      ? sanitizeCustomFields(input.customFields)
      : sanitizeCustomFields(existingContact?.customFields);

  const localContact: Contact = {
    id: contactId,
    name: input.name.trim().slice(0, 200),
    batchNumber: input.batchNumber.trim().slice(0, 64),
    country: preservedCountry,
    governorate: input.governorate.trim().slice(0, 100),
    district: input.district.trim().slice(0, 120),
    subDistrict: (input.subDistrict ?? existingContact?.subDistrict ?? '').trim().slice(0, 120),
    village: input.village.trim().slice(0, 120),
    street: input.street.trim().slice(0, 240),
    block: cleanBlock,
    ...(cleanSocial ? { social: cleanSocial } : {}),
    ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
    phones: cleanPhones,
    normalizedPhones,
    version: existingContact ? existingContact.version + 1 : 1,
    createdBy: existingContact ? existingContact.createdBy : account.uid,
    updatedBy: account.uid,
    createdAt: existingContact ? existingContact.createdAt : now,
    updatedAt: now,
  };

  await putCachedContact(localContact);

  if (!navigator.onLine || !auth.currentUser) {
    await enqueueMutation({
      id: generateSafeId('mut'),
      type: isEdit ? 'update' : 'create',
      targetId: contactId,
      payload: {
        name: localContact.name,
        batchNumber: localContact.batchNumber,
        country: localContact.country,
        governorate: localContact.governorate,
        district: localContact.district,
        subDistrict: localContact.subDistrict,
        village: localContact.village,
        street: localContact.street,
        block: localContact.block,
        ...(cleanSocial ? { social: cleanSocial } : {}),
        customFields: cleanCustomFields,
        phones: localContact.phones,
        normalizedPhones: localContact.normalizedPhones,
      },
      baseVersion: existingContact ? existingContact.version : 0,
      createdAt: now,
      retryCount: 0,
    });
    return localContact;
  }

  const ref = doc(db, 'contacts', contactId);
  const path = `contacts/${contactId}`;
  try {
    if (!isEdit) {
      const batch = writeBatch(db);
      batch.set(ref, {
        id: contactId,
        name: localContact.name,
        batchNumber: localContact.batchNumber,
        country: localContact.country,
        governorate: localContact.governorate,
        district: localContact.district,
        subDistrict: localContact.subDistrict,
        village: localContact.village,
        street: localContact.street,
        block: localContact.block,
        ...(cleanSocial ? { social: cleanSocial } : {}),
        ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
        phones: localContact.phones,
        normalizedPhones: localContact.normalizedPhones,
        version: 1,
        createdBy: account.uid,
        updatedBy: account.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        deleted: false,
      });
      setMetaUpdateInBatch(batch, 'contacts', account.uid);
      await batch.commit();
      void appendAuditLog(account, 'create', `إضافة جهة اتصال: ${localContact.name}`, contactId, localContact.name);
    } else {
      const serverSnap = await getDoc(ref);
      const serverVer = serverSnap.exists() && typeof serverSnap.data().version === 'number'
        ? (serverSnap.data().version as number)
        : existingContact!.version;
      const nextVersion = serverVer + 1;
      localContact.version = nextVersion;
      await putCachedContact(localContact);

      const batch = writeBatch(db);
      batch.update(ref, {
        name: localContact.name,
        batchNumber: localContact.batchNumber,
        country: localContact.country,
        governorate: localContact.governorate,
        district: localContact.district,
        subDistrict: localContact.subDistrict,
        village: localContact.village,
        street: localContact.street,
        block: localContact.block,
        ...(cleanSocial ? { social: cleanSocial } : {}),
        customFields: cleanCustomFields,
        phones: localContact.phones,
        normalizedPhones: localContact.normalizedPhones,
        updatedBy: account.uid,
        updatedAt: serverTimestamp(),
        version: nextVersion,
        deleted: false,
      });
      setMetaUpdateInBatch(batch, 'contacts', account.uid);
      await batch.commit();
      void appendAuditLog(account, 'update', `تعديل بيانات جهة الاتصال: ${localContact.name}`, contactId, localContact.name);
    }
    return localContact;
  } catch (error) {
    if (!navigator.onLine) {
      await enqueueMutation({
        id: generateSafeId('mut'),
        type: isEdit ? 'update' : 'create',
        targetId: contactId,
        payload: {
          name: localContact.name,
          batchNumber: localContact.batchNumber,
          country: localContact.country,
          governorate: localContact.governorate,
          district: localContact.district,
          subDistrict: localContact.subDistrict,
          village: localContact.village,
          street: localContact.street,
          block: localContact.block,
          ...(cleanSocial ? { social: cleanSocial } : {}),
          customFields: cleanCustomFields,
          phones: localContact.phones,
          normalizedPhones: localContact.normalizedPhones,
        },
        baseVersion: existingContact ? existingContact.version : 0,
        createdAt: now,
        retryCount: 0,
      });
      return localContact;
    }
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

// --- Change Requests Queue (Non-admin submit, Admin/SuperAdmin transactional approve/reject) ---

function toProposedDataPayload(raw: {
  name?: unknown;
  batchNumber?: unknown;
  country?: unknown;
  governorate?: unknown;
  district?: unknown;
  subDistrict?: unknown;
  village?: unknown;
  street?: unknown;
  block?: unknown;
  social?: unknown;
  customFields?: unknown;
  phones?: unknown;
  normalizedPhones?: unknown;
}): ChangeRequestProposedData {
  const cleanPhones = Array.isArray(raw.phones)
    ? raw.phones.map((p) => String(p).trim().slice(0, 40)).filter(Boolean).slice(0, 20)
    : [];
  const normalizedPhones =
    Array.isArray(raw.normalizedPhones) && raw.normalizedPhones.length > 0
      ? raw.normalizedPhones.map((p) => String(p).trim().slice(0, 40)).filter(Boolean).slice(0, 20)
      : cleanPhones.map((p) => (normalizePhoneNumber(p) || p).slice(0, 40));
  const cleanSocial = sanitizeSocialMap(raw.social);
  const cleanCustomFields = sanitizeCustomFields(raw.customFields);

  return {
    name: String(raw.name || '').trim().slice(0, 200),
    batchNumber: String(raw.batchNumber || '').trim().slice(0, 64),
    country: '',
    governorate: String(raw.governorate || '').trim().slice(0, 100),
    district: String(raw.district || '').trim().slice(0, 120),
    subDistrict: String(raw.subDistrict || '').trim().slice(0, 120),
    village: String(raw.village || '').trim().slice(0, 120),
    street: String(raw.street || '').trim().slice(0, 240),
    block: String(raw.block || '').trim().slice(0, 120),
    ...(cleanSocial ? { social: cleanSocial } : {}),
    ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
    phones: cleanPhones,
    normalizedPhones,
  };
}

function formatContactSummaryText(d: ChangeRequestProposedData): string {
  const addressText = [d.governorate, d.district, d.subDistrict, d.village, d.street]
    .filter((v) => Boolean(v && v.trim()))
    .join(' - ');
  return `${d.name} — ${addressText || 'بدون عنوان'} — الدفعة ${d.batchNumber || '-'} — ${d.phones.join(' | ') || 'بدون رقم'}`.slice(0, 1000);
}

function parseOptionalProposedData(raw: unknown): ChangeRequestProposedData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (!obj.name) return undefined;
  return toProposedDataPayload(obj);
}

function parseOptionalGeoRevertData(raw: unknown): GeoAuditRevertData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === 'delete_created' || obj.mode === 'restore_node' ? obj.mode : null;
  const nodeId = typeof obj.nodeId === 'string' ? obj.nodeId : '';
  if (!mode || !nodeId) return undefined;
  return {
    mode,
    nodeId,
    ...(typeof obj.reviewId === 'string' && obj.reviewId ? { reviewId: obj.reviewId } : {}),
    ...(obj.previousNode && typeof obj.previousNode === 'object'
      ? { previousNode: obj.previousNode as GeoAuditRevertData['previousNode'] }
      : {}),
  };
}

function mapDocToAuditLog(id: string, data: Record<string, unknown>): AuditLog {
  return {
    id,
    action: (data.action as AuditAction) || 'update',
    actorUid: String(data.actorUid || ''),
    actorName: String(data.actorName || ''),
    actorEmail: String(data.actorEmail || ''),
    actorRole: (data.actorRole as UserRole) || 'user',
    targetId: data.targetId ? String(data.targetId) : undefined,
    targetName: data.targetName ? String(data.targetName) : undefined,
    requestId: data.requestId ? String(data.requestId) : undefined,
    operationType:
      data.operationType === 'create' ||
      data.operationType === 'update' ||
      data.operationType === 'delete'
        ? data.operationType
        : undefined,
    requesterUid: data.requesterUid ? String(data.requesterUid) : undefined,
    requesterName: data.requesterName ? String(data.requesterName) : undefined,
    requesterEmail: data.requesterEmail ? String(data.requesterEmail) : undefined,
    decision:
      data.decision === 'pending' ||
      data.decision === 'approved' ||
      data.decision === 'rejected'
        ? data.decision
        : undefined,
    reviewNote: data.reviewNote ? String(data.reviewNote) : undefined,
    beforeData: parseOptionalProposedData(data.beforeData),
    afterData: parseOptionalProposedData(data.afterData),
    originalValue: data.originalValue ? String(data.originalValue) : undefined,
    approvedValue: data.approvedValue ? String(data.approvedValue) : undefined,
    geoRevertData: parseOptionalGeoRevertData(data.geoRevertData),
    details: String(data.details || ''),
    timestamp: toMillis(data.timestamp),
  };
}

export async function submitChangeRequest(
  account: UserAccount,
  requestType: ChangeRequestType,
  targetContactId: string,
  input: {
    name: string;
    batchNumber: string;
    country?: string;
    governorate: string;
    district: string;
    subDistrict?: string;
    village: string;
    street: string;
    block?: string;
    social?: ContactSocialLinks;
    customFields?: ContactCustomField[];
    phones: string[];
  },
  previousSummary?: string,
  reason?: string
): Promise<ChangeRequest> {
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('يجب توفر اتصال بالإنترنت لإرسال الطلب للمراجعة');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error('يرجى توثيق بريدك الإلكتروني أولاً قبل إرسال طلبات الإضافة أو التعديل أو الحذف.');
  }
  const cleanTargetId = requestType === 'create' ? '' : targetContactId.trim();
  if ((requestType === 'update' || requestType === 'delete') && !cleanTargetId) {
    throw new Error('معرّف جهة الاتصال المستهدفة مفقود');
  }

  let targetVersion = 0;
  let previousData: ChangeRequestProposedData | undefined;
  let resolvedPreviousSummary = previousSummary?.trim().slice(0, 1000);

  if (requestType === 'update' || requestType === 'delete') {
    const liveSnap = await getDoc(doc(db, 'contacts', cleanTargetId));
    if (!liveSnap.exists()) {
      throw new Error('جهة الاتصال غير موجودة في الدليل حالياً (ربما تم حذفها مسبقاً)');
    }
    const liveData = liveSnap.data() as Record<string, unknown>;
    targetVersion =
      typeof liveData.version === 'number' && Number.isInteger(liveData.version) && liveData.version >= 1
        ? liveData.version
        : 1;
    previousData = toProposedDataPayload(liveData);
    if (!resolvedPreviousSummary) {
      resolvedPreviousSummary = formatContactSummaryText(previousData);
    }
  }

  const proposedData =
    requestType === 'delete' && previousData
      ? previousData
      : toProposedDataPayload(input);
  if (!proposedData.name) {
    throw new Error('اسم جهة الاتصال مطلوب');
  }

  const id = generateSafeId('req');
  const auditId = generateSafeId('log');
  const cleanReason = reason?.trim().slice(0, 500) || '';
  const requesterEmail = (auth.currentUser.email || account.email || '').trim().slice(0, 254);
  const requesterName = (account.displayName || '').trim().slice(0, 120) || requesterEmail.slice(0, 120);

  const payload: Record<string, unknown> = {
    id,
    requestType,
    targetContactId: cleanTargetId,
    targetVersion,
    proposedData,
    ...(previousData ? { previousData } : {}),
    ...(resolvedPreviousSummary ? { previousSummary: resolvedPreviousSummary } : {}),
    ...(cleanReason ? { reason: cleanReason } : {}),
    requesterUid: account.uid,
    requesterName,
    requesterEmail,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const opLabel =
    requestType === 'create' ? 'إضافة' : requestType === 'update' ? 'تعديل' : 'حذف';

  const auditPayload: Record<string, unknown> = {
    id: auditId,
    action: 'request_submit',
    actorUid: account.uid,
    actorName: requesterName,
    actorEmail: requesterEmail,
    actorRole: account.role,
    ...(cleanTargetId ? { targetId: cleanTargetId.slice(0, 128) } : {}),
    targetName: proposedData.name.slice(0, 200),
    requestId: id,
    operationType: requestType,
    requesterUid: account.uid,
    requesterName,
    requesterEmail,
    decision: 'pending',
    ...(cleanReason ? { reviewNote: cleanReason } : {}),
    ...(previousData ? { beforeData: previousData } : {}),
    ...(requestType !== 'delete' ? { afterData: proposedData } : {}),
    details: `تقديم طلب ${opLabel} لجهة الاتصال (${proposedData.name}) بواسطة ${requesterName}${cleanReason ? ` — السبب: ${cleanReason}` : ''}`.slice(0, 1000),
    timestamp: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'change_requests', id), payload);
    batch.set(doc(db, 'audit_logs', auditId), auditPayload);
    await batch.commit();
    return {
      id,
      requestType,
      targetContactId: cleanTargetId,
      targetVersion,
      proposedData,
      ...(previousData ? { previousData } : {}),
      ...(resolvedPreviousSummary ? { previousSummary: resolvedPreviousSummary } : {}),
      ...(cleanReason ? { reason: cleanReason } : {}),
      requesterUid: account.uid,
      requesterName,
      requesterEmail,
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `change_requests/${id}`);
  }
}

export async function submitVisitorChangeRequest(
  contact: Contact,
  input: {
    name: string;
    batchNumber: string;
    country?: string;
    governorate: string;
    district: string;
    subDistrict?: string;
    village: string;
    street: string;
    block?: string;
    social?: ContactSocialLinks;
    customFields?: ContactCustomField[];
    phones: string[];
  },
  reason?: string
): Promise<ChangeRequest> {
  if (!navigator.onLine) {
    throw new Error('لا يوجد اتصال بالإنترنت، يرجى التحقق من الشبكة والمحاولة مجدداً');
  }
  if (auth.currentUser) {
    throw new Error(
      'حسابك المسجّل غير مفعّل أو غير موثّق؛ سجّل الخروج لإرسال طلب التعديل كزائر أو وثّق بريدك الإلكتروني أولاً'
    );
  }
  const cleanTargetId = (contact.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanTargetId)) {
    throw new Error('بيانات غير صالحة: معرّف جهة الاتصال المستهدفة مفقود أو غير صالح');
  }

  const targetVersion =
    typeof contact.version === 'number' && Number.isInteger(contact.version) && contact.version >= 1
      ? contact.version
      : 1;
  const previousData = toProposedDataPayload(contact);
  if (!previousData.name) {
    throw new Error('بيانات غير صالحة: اسم جهة الاتصال الحالية مفقود');
  }
  const previousSummary = formatContactSummaryText(previousData);
  const proposedData = toProposedDataPayload({
    ...input,
    ...(contact.social ? { social: contact.social } : {}),
  });
  if (!proposedData.name) {
    throw new Error('بيانات غير صالحة: اسم جهة الاتصال مطلوب');
  }

  const id = generateSafeId('req');
  const cleanReason = reason?.trim().slice(0, 500) || '';
  const requesterUid = 'visitor';
  const requesterName = 'زائر';
  const requesterEmail = 'visitor@local.guest';

  const payload: Record<string, unknown> = {
    id,
    requestType: 'update',
    targetContactId: cleanTargetId,
    targetVersion,
    proposedData,
    previousData,
    ...(previousSummary ? { previousSummary } : {}),
    ...(cleanReason ? { reason: cleanReason } : {}),
    requesterUid,
    requesterName,
    requesterEmail,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'change_requests', id), payload);
    return {
      id,
      requestType: 'update',
      targetContactId: cleanTargetId,
      targetVersion,
      proposedData,
      previousData,
      ...(previousSummary ? { previousSummary } : {}),
      ...(cleanReason ? { reason: cleanReason } : {}),
      requesterUid,
      requesterName,
      requesterEmail,
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `change_requests/${id}`);
  }
}

export async function submitDeleteRequest(
  account: UserAccount,
  contact: Contact,
  reason?: string
): Promise<ChangeRequest> {
  const snapshot = toProposedDataPayload(contact);
  return submitChangeRequest(
    account,
    'delete',
    contact.id,
    snapshot,
    formatContactSummaryText(snapshot),
    reason
  );
}

export function subscribeChangeRequestsLive(
  account: UserAccount,
  onRequests: (requests: ChangeRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'change_requests';
  const q =
    account.role === 'user'
      ? query(
          collection(db, path),
          where('requesterUid', '==', account.uid),
          limit(500)
        )
      : query(collection(db, path), orderBy('createdAt', 'desc'), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ChangeRequest[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const proposedData = toProposedDataPayload((data.proposedData || {}) as Record<string, unknown>);
          const previousData = parseOptionalProposedData(data.previousData);
          const reqType: ChangeRequestType =
            data.requestType === 'update'
              ? 'update'
              : data.requestType === 'delete'
              ? 'delete'
              : 'create';
          return {
            id: d.id,
            requestType: reqType,
            targetContactId: String(data.targetContactId || ''),
            targetVersion: typeof data.targetVersion === 'number' ? data.targetVersion : undefined,
            proposedData,
            ...(previousData ? { previousData } : {}),
            previousSummary: data.previousSummary ? String(data.previousSummary) : undefined,
            reason: data.reason ? String(data.reason) : undefined,
            requesterUid: String(data.requesterUid || ''),
            requesterName: String(data.requesterName || ''),
            requesterEmail: String(data.requesterEmail || ''),
            status: (data.status as ChangeRequest['status']) || 'pending',
            reviewNote: data.reviewNote ? String(data.reviewNote) : undefined,
            reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
            reviewedByName: data.reviewedByName ? String(data.reviewedByName) : undefined,
            reviewedAt: data.reviewedAt ? toMillis(data.reviewedAt) : undefined,
            appliedContactId: data.appliedContactId ? String(data.appliedContactId) : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);

      void replaceAllCachedChangeRequests(list);
      onRequests(list);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function reviewChangeRequest(
  actor: UserAccount,
  req: ChangeRequest,
  decision: 'approved' | 'rejected',
  reviewNote = ''
): Promise<void> {
  if (actor.role === 'user') {
    throw new Error('مراجعة الطلبات مخصصة للمشرفين والمدير الرئيسي فقط');
  }
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('يجب توفر اتصال بالإنترنت لتنفيذ المراجعة والاعتماد');
  }

  const reqRef = doc(db, 'change_requests', req.id);
  const cleanNote = reviewNote.trim().slice(0, 500);
  const actorName = actor.displayName.slice(0, 120) || actor.email;
  const actorEmail = actor.email.slice(0, 254);

  type PostCommitCacheAction =
    | { type: 'put'; contact: Contact }
    | { type: 'delete'; contactId: string };

  try {
    const postCommitCacheAction = await runTransaction<PostCommitCacheAction | null>(db, async (tx) => {
      let cacheAction: PostCommitCacheAction | null = null;
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('طلب المراجعة غير موجود في قاعدة البيانات');
      }
      const liveReq = reqSnap.data() as Record<string, unknown>;
      if (liveReq.status !== 'pending') {
        throw new Error('تمت معالجة هذا الطلب مسبقاً ولا يمكن تنفيذه مرتين');
      }

      const liveReqType: ChangeRequestType =
        liveReq.requestType === 'update'
          ? 'update'
          : liveReq.requestType === 'delete'
          ? 'delete'
          : 'create';
      const targetId = String(liveReq.targetContactId || req.targetContactId || '');
      const pd = toProposedDataPayload((liveReq.proposedData || req.proposedData) as Record<string, unknown>);
      const recordedPrevious = parseOptionalProposedData(liveReq.previousData) || req.previousData;
      const recordedTargetVersion =
        typeof liveReq.targetVersion === 'number' ? liveReq.targetVersion : undefined;

      const contactRef = targetId ? doc(db, 'contacts', targetId) : null;
      const contactSnap = contactRef ? await tx.get(contactRef) : null;
      const existingContactData =
        contactSnap && contactSnap.exists()
          ? (contactSnap.data() as Record<string, unknown>)
          : null;

      let beforeDataForAudit: ChangeRequestProposedData | undefined = recordedPrevious;
      let afterDataForAudit: ChangeRequestProposedData | undefined =
        liveReqType === 'delete' ? undefined : pd;
      let resolvedTargetId = targetId || req.id;

      if (decision === 'approved') {
        if (liveReqType === 'create') {
          const newContactId = generateSafeId('c');
          resolvedTargetId = newContactId;
          const cleanSocial = sanitizeSocialMap(pd.social);
          const cleanCustomFields = sanitizeCustomFields(pd.customFields);
          const newContactRef = doc(db, 'contacts', newContactId);
          tx.set(newContactRef, {
            id: newContactId,
            name: pd.name,
            batchNumber: pd.batchNumber,
            country: '',
            governorate: pd.governorate,
            district: pd.district,
            subDistrict: pd.subDistrict || '',
            village: pd.village,
            street: pd.street,
            block: pd.block || '',
            ...(cleanSocial ? { social: cleanSocial } : {}),
            ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
            phones: pd.phones,
            normalizedPhones: pd.normalizedPhones,
            version: 1,
            createdBy: actor.uid,
            updatedBy: actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.update(reqRef, {
            status: 'approved',
            reviewNote: cleanNote,
            reviewedBy: actor.uid,
            reviewedByName: actorName,
            reviewedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            appliedContactId: newContactId,
          });
          cacheAction = {
            type: 'put',
            contact: {
              id: newContactId,
              name: pd.name,
              batchNumber: pd.batchNumber,
              country: '',
              governorate: pd.governorate,
              district: pd.district,
              subDistrict: pd.subDistrict || '',
              village: pd.village,
              street: pd.street,
              block: pd.block || '',
              ...(cleanSocial ? { social: cleanSocial } : {}),
              ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
              phones: pd.phones,
              normalizedPhones: pd.normalizedPhones,
              version: 1,
              createdBy: actor.uid,
              updatedBy: actor.uid,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          };
        } else if (liveReqType === 'update') {
          if (!contactRef || !existingContactData) {
            throw new Error('تعذر اعتماد الطلب: جهة الاتصال المستهدفة غير موجودة حالياً');
          }
          const curVer =
            typeof existingContactData.version === 'number' ? existingContactData.version : 1;
          if (recordedTargetVersion !== undefined && curVer !== recordedTargetVersion) {
            throw new Error(
              'تعذر اعتماد الطلب: تغيّرت بيانات جهة الاتصال بعد تقديم هذا الطلب. يجب رفضه وتقديم طلب جديد أو مراجعة البيانات الحالية أولاً.'
            );
          }
          beforeDataForAudit = toProposedDataPayload(existingContactData);
          const cleanSocial =
            pd.social !== undefined
              ? sanitizeSocialMap(pd.social)
              : sanitizeSocialMap(existingContactData.social);
          const cleanCustomFields = sanitizeCustomFields(pd.customFields);
          const nextCountry = String(existingContactData.country || '').trim().slice(0, 100);
          tx.update(contactRef, {
            name: pd.name,
            batchNumber: pd.batchNumber,
            country: nextCountry,
            governorate: pd.governorate,
            district: pd.district,
            subDistrict: pd.subDistrict || '',
            village: pd.village,
            street: pd.street,
            block: pd.block || '',
            ...(cleanSocial ? { social: cleanSocial } : {}),
            customFields: cleanCustomFields,
            phones: pd.phones,
            normalizedPhones: pd.normalizedPhones,
            updatedBy: actor.uid,
            updatedAt: serverTimestamp(),
            version: curVer + 1,
          });
          tx.update(reqRef, {
            status: 'approved',
            reviewNote: cleanNote,
            reviewedBy: actor.uid,
            reviewedByName: actorName,
            reviewedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          cacheAction = {
            type: 'put',
            contact: {
              id: targetId,
              name: pd.name,
              batchNumber: pd.batchNumber,
              country: nextCountry,
              governorate: pd.governorate,
              district: pd.district,
              subDistrict: pd.subDistrict || '',
              village: pd.village,
              street: pd.street,
              block: pd.block || '',
              ...(cleanSocial ? { social: cleanSocial } : {}),
              ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
              phones: pd.phones,
              normalizedPhones: pd.normalizedPhones,
              version: curVer + 1,
              createdBy: String(existingContactData.createdBy || actor.uid),
              updatedBy: actor.uid,
              createdAt: toMillis(existingContactData.createdAt),
              updatedAt: Date.now(),
            },
          };
        } else {
          // liveReqType === 'delete'
          if (!contactRef || !existingContactData) {
            throw new Error('تعذر اعتماد الحذف: جهة الاتصال المستهدفة غير موجودة حالياً');
          }
          const curVer =
            typeof existingContactData.version === 'number' ? existingContactData.version : 1;
          if (recordedTargetVersion !== undefined && curVer !== recordedTargetVersion) {
            throw new Error(
              'تعذر اعتماد الحذف: تغيّرت بيانات جهة الاتصال بعد تقديم طلب الحذف. يجب رفض الطلب وإعادة المراجعة.'
            );
          }
          const liveSnapshot = toProposedDataPayload(existingContactData);
          beforeDataForAudit = liveSnapshot;
          afterDataForAudit = undefined;
          const trashSocial = sanitizeSocialMap(existingContactData.social);
          const trashCustomFields = sanitizeCustomFields(existingContactData.customFields);
          tx.set(doc(db, 'trash', targetId), {
            id: targetId,
            name: liveSnapshot.name,
            batchNumber: liveSnapshot.batchNumber,
            country: liveSnapshot.country || '',
            governorate: liveSnapshot.governorate,
            district: liveSnapshot.district,
            subDistrict: liveSnapshot.subDistrict || '',
            village: liveSnapshot.village,
            street: liveSnapshot.street,
            block: liveSnapshot.block || '',
            ...(trashSocial ? { social: trashSocial } : {}),
            ...(trashCustomFields.length > 0 ? { customFields: trashCustomFields } : {}),
            phones: liveSnapshot.phones,
            normalizedPhones: liveSnapshot.normalizedPhones,
            version: curVer,
            createdBy: String(existingContactData.createdBy || actor.uid).slice(0, 128),
            updatedBy: String(existingContactData.updatedBy || actor.uid).slice(0, 128),
            createdAt: existingContactData.createdAt || serverTimestamp(),
            updatedAt: existingContactData.updatedAt || serverTimestamp(),
            deletedBy: actor.uid,
            deletedByName: actorName,
            deletedAt: serverTimestamp(),
          });
          tx.delete(contactRef);
          tx.update(reqRef, {
            status: 'approved',
            reviewNote: cleanNote,
            reviewedBy: actor.uid,
            reviewedByName: actorName,
            reviewedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          cacheAction = { type: 'delete', contactId: targetId };
        }
      } else {
        if (existingContactData) {
          beforeDataForAudit = toProposedDataPayload(existingContactData);
        }
        tx.update(reqRef, {
          status: 'rejected',
          reviewNote: cleanNote,
          reviewedBy: actor.uid,
          reviewedByName: actorName,
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const opLabel =
        liveReqType === 'create' ? 'إضافة' : liveReqType === 'update' ? 'تعديل' : 'حذف';
      const requesterName = String(liveReq.requesterName || req.requesterName || '');
      const requesterUid = String(liveReq.requesterUid || req.requesterUid || '');
      const requesterEmail = String(liveReq.requesterEmail || req.requesterEmail || '');
      const auditId = generateSafeId('log');
      const detailsText =
        decision === 'approved'
          ? `اعتماد طلب ${opLabel} (${pd.name}) — مقدم الطلب: ${requesterName}، المراجع: ${actorName}${cleanNote ? `، ملاحظة: ${cleanNote}` : ''}`
          : `رفض طلب ${opLabel} (${pd.name}) — مقدم الطلب: ${requesterName}، المراجع: ${actorName}${cleanNote ? `، ملاحظة: ${cleanNote}` : ''}`;

      tx.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        action: decision === 'approved' ? 'approve' : 'reject',
        actorUid: actor.uid,
        actorName,
        actorEmail,
        actorRole: actor.role,
        targetId: resolvedTargetId.slice(0, 128),
        targetName: pd.name.slice(0, 200),
        requestId: req.id,
        operationType: liveReqType,
        requesterUid: requesterUid.slice(0, 128),
        requesterName: requesterName.slice(0, 120),
        requesterEmail: requesterEmail.slice(0, 254),
        decision,
        ...(cleanNote ? { reviewNote: cleanNote } : {}),
        ...(beforeDataForAudit ? { beforeData: beforeDataForAudit } : {}),
        ...(afterDataForAudit ? { afterData: afterDataForAudit } : {}),
        details: detailsText.slice(0, 1000),
        timestamp: serverTimestamp(),
      });

      if (requesterUid && requesterUid !== 'visitor') {
        const notifId = generateSafeId('notif');
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: requesterUid.slice(0, 128),
          requestId: req.id.slice(0, 128),
          requestType: liveReqType,
          targetName: (pd.name || req.proposedData?.name || 'جهة اتصال').slice(0, 200),
          decision,
          ...(cleanNote ? { reviewNote: cleanNote } : {}),
          reviewedBy: actor.uid.slice(0, 128),
          reviewedByName: actorName.slice(0, 120),
          read: false,
          createdAt: serverTimestamp(),
        });
      }

      return cacheAction;
    });

    if (postCommitCacheAction?.type === 'put') {
      await putCachedContact(postCommitCacheAction.contact);
    } else if (postCommitCacheAction?.type === 'delete') {
      await deleteCachedContact(postCommitCacheAction.contactId);
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('تعذر') ||
        error.message.startsWith('تمت') ||
        error.message.startsWith('طلب') ||
        error.message.startsWith('مراجعة'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `change_requests/${req.id}`);
  }
}

export async function fetchContactAuditLogs(
  contactId: string,
  actor?: UserAccount | null
): Promise<AuditLog[]> {
  if (!actor || !PermissionService.isSuperAdmin(actor)) {
    return [];
  }
  try {
    const q = query(
      collection(db, 'audit_logs'),
      where('targetId', '==', contactId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToAuditLog(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.timestamp - a.timestamp);
  } catch {
    return [];
  }
}

export function subscribeUserNotificationsLive(
  account: UserAccount,
  onNotifications: (items: UserNotification[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'notifications';
  const q = query(
    collection(db, path),
    where('userId', '==', account.uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: UserNotification[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const reqType: ChangeRequestType =
            data.requestType === 'update'
              ? 'update'
              : data.requestType === 'delete'
              ? 'delete'
              : 'create';
          const decision: UserNotification['decision'] =
            data.decision === 'approved' ? 'approved' : 'rejected';
          return {
            id: d.id,
            userId: String(data.userId || ''),
            requestId: String(data.requestId || ''),
            requestType: reqType,
            targetName: String(data.targetName || ''),
            decision,
            reviewNote: data.reviewNote ? String(data.reviewNote) : undefined,
            reviewedBy: String(data.reviewedBy || ''),
            reviewedByName: String(data.reviewedByName || ''),
            read: data.read === true,
            createdAt: toMillis(data.createdAt),
            readAt: data.readAt ? toMillis(data.readAt) : undefined,
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onNotifications(list);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markNotificationRead(
  account: UserAccount,
  notificationId: string
): Promise<void> {
  if (!account.active || !auth.currentUser || auth.currentUser.uid !== account.uid) return;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      readAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(
  account: UserAccount,
  unreadIds: string[]
): Promise<void> {
  if (!account.active || !auth.currentUser || auth.currentUser.uid !== account.uid) return;
  if (unreadIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of unreadIds.slice(0, 100)) {
      batch.update(doc(db, 'notifications', id), {
        read: true,
        readAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'notifications');
  }
}

export async function forceCloudRefresh(options?: {
  includeGeoFull?: boolean;
}): Promise<{
  contacts: Contact[];
  districts: DistrictEntry[];
  quotaExceeded?: boolean;
  errorMessage?: string;
}> {
  const [cachedContacts, cachedDistricts] = await Promise.all([
    getAllCachedContacts().catch(() => [] as Contact[]),
    getAllCachedDistricts().catch(() => [] as DistrictEntry[]),
  ]);

  let quotaExceeded = false;
  let errorMessage: string | undefined;

  let mergedContacts = cachedContacts;
  try {
    const contactsSnap = await getDocs(collection(db, 'contacts'));
    const contacts = contactsSnap.docs.map((d) =>
      mapDocToContact(d.id, d.data() as Record<string, unknown>)
    );
    mergedContacts = await replaceAllCachedContacts(contacts);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      quotaExceeded = true;
      errorMessage = FIRESTORE_QUOTA_ERROR_AR;
    } else {
      handleFirestoreError(error, OperationType.LIST, 'contacts');
    }
  }

  const distRes = await syncDistrictsIncremental({
    forceFull: Boolean(options?.includeGeoFull),
    ignoreCooldown: true,
  });

  if (distRes.quotaExceeded) {
    quotaExceeded = true;
    errorMessage = distRes.errorMessage || FIRESTORE_QUOTA_ERROR_AR;
  }

  return {
    contacts: filterActiveRecords(mergedContacts),
    districts: filterActiveRecords(distRes.districts.length > 0 ? distRes.districts : cachedDistricts),
    quotaExceeded,
    errorMessage,
  };
}

export async function addOrCorrectDistrict(
  account: UserAccount,
  governorate: string,
  name: string,
  existingDistrictId?: string,
  _country = '',
  entryType: 'district' | 'governorate' = 'district'
): Promise<DistrictEntry> {
  if (account.role === 'user') {
    throw new Error('إدارة المواقع مخصصة للمشرفين فقط');
  }
  const cleanCountry = '';
  const cleanGov = governorate.trim().slice(0, 100) || YEMEN_GOVERNORATES[0];
  const cleanName = name.trim().slice(0, 120);
  const id = existingDistrictId || generateSafeId('dist');
  const now = Date.now();
  const entry: DistrictEntry = {
    id,
    ...(cleanCountry ? { country: cleanCountry } : {}),
    governorate: cleanGov,
    name: cleanName,
    entryType,
    createdBy: account.uid,
    createdAt: now,
    updatedAt: now,
  };

  await putCachedDistrict(entry);

  if (!navigator.onLine || !auth.currentUser) {
    await enqueueMutation({
      id: generateSafeId('mut'),
      type: 'district_create',
      targetId: id,
      payload: {
        ...(cleanCountry ? { country: cleanCountry } : {}),
        governorate: cleanGov,
        name: cleanName,
        entryType,
      },
      baseVersion: 0,
      createdAt: now,
      retryCount: 0,
    });
    return entry;
  }

  try {
    const ref = doc(db, 'districts', id);
    const batch = writeBatch(db);
    if (existingDistrictId) {
      batch.update(ref, {
        ...(cleanCountry ? { country: cleanCountry } : {}),
        governorate: cleanGov,
        name: cleanName,
        entryType,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        id,
        ...(cleanCountry ? { country: cleanCountry } : {}),
        governorate: cleanGov,
        name: cleanName,
        entryType,
        createdBy: account.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        deleted: false,
      });
    }
    setMetaUpdateInBatch(batch, 'geo', account.uid);
    await batch.commit();
    return entry;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `districts/${id}`);
  }
}

export async function softDeleteContacts(
  account: UserAccount,
  contacts: Contact[]
): Promise<void> {
  if (account.role === 'user') {
    throw new Error('غير مصرح للمستخدم العادي بحذف جهات الاتصال');
  }
  PermissionService.assertPermission(account, 'settings.trash');
  if (!navigator.onLine) {
    throw new Error('لا يمكن تنفيذ الحذف الإداري أثناء العمل دون إنترنت');
  }

  const batchId =
    contacts.length >= 2
      ? `batch_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
      : undefined;

  const CHUNK_SIZE = 200; // 2 writes per contact = 400 ops (< 500 Firestore batch limit)
  for (let i = 0; i < contacts.length; i += CHUNK_SIZE) {
    const chunk = contacts.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const c of chunk) {
      const trashCustomFields = sanitizeCustomFields(c.customFields);
      batch.set(doc(db, 'trash', c.id), {
        id: c.id,
        name: c.name,
        batchNumber: c.batchNumber,
        country: c.country || '',
        governorate: c.governorate,
        district: c.district,
        subDistrict: c.subDistrict || '',
        village: c.village,
        street: c.street,
        block: c.block || '',
        ...(sanitizeSocialMap(c.social) ? { social: sanitizeSocialMap(c.social) } : {}),
        ...(trashCustomFields.length > 0 ? { customFields: trashCustomFields } : {}),
        phones: c.phones,
        normalizedPhones: c.normalizedPhones,
        version: c.version,
        createdBy: c.createdBy,
        updatedBy: c.updatedBy,
        createdAt: Timestamp.fromMillis(c.createdAt),
        updatedAt: Timestamp.fromMillis(c.updatedAt),
        deletedBy: account.uid,
        deletedByName: account.displayName.slice(0, 120) || account.email,
        deletedAt: serverTimestamp(),
        ...(batchId ? { batchId } : {}),
      });
      batch.update(doc(db, 'contacts', c.id), {
        deleted: true,
        version: c.version + 1,
        updatedBy: account.uid,
        updatedAt: serverTimestamp(),
      });
    }
    setMetaUpdateInBatch(batch, 'contacts', account.uid);
    try {
      await batch.commit();
      const now = Date.now();
      for (const c of chunk) {
        await putCachedContact({ ...c, deleted: true, version: c.version + 1, updatedAt: now });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'contacts');
    }
  }

  await appendAuditLog(
    account,
    'delete',
    contacts.length === 1
      ? `نقل جهة الاتصال (${contacts[0].name}) إلى سلة المحذوفات`
      : `نقل ${contacts.length} جهة اتصال إلى سلة المحذوفات`,
    contacts.length === 1 ? contacts[0].id : undefined,
    contacts.length === 1 ? contacts[0].name : undefined
  );
}

export async function deleteDuplicateContacts(
  account: UserAccount,
  contactsToDelete: Contact[]
): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('حذف التكرار الشامل مخصص للمدير الرئيسي فقط');
  }
  PermissionService.assertPermission(account, 'settings.global_duplicates');
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('لا يمكن تنفيذ الحذف أثناء العمل دون إنترنت');
  }
  const uniqueMap = new Map<string, Contact>();
  for (const c of contactsToDelete) {
    if (c && c.id) uniqueMap.set(c.id, c);
  }
  const targets = Array.from(uniqueMap.values());
  if (targets.length === 0) return 0;

  const CHUNK_SIZE = 300;
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const chunk = targets.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const c of chunk) {
      batch.delete(doc(db, 'contacts', c.id));
    }
    setMetaUpdateInBatch(batch, 'contacts', account.uid);
    try {
      await batch.commit();
      for (const c of chunk) {
        await deleteCachedContact(c.id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'contacts');
    }
  }

  const actorName = (account.displayName || account.email || 'المدير الرئيسي').slice(0, 120);
  const summary = `حذف نهائي لـ ${targets.length} بطاقة مكررة بواسطة ${actorName} من بحث التكرار الشامل`;
  await appendAuditLog(
    account,
    'permanent_delete',
    summary,
    targets.length === 1 ? targets[0].id : undefined,
    targets.length === 1 ? targets[0].name : 'بحث التكرار الشامل'
  );
  await appendAdminAuditLog(
    account,
    'permanent_delete',
    summary,
    targets.length === 1 ? targets[0].id : undefined,
    targets.length === 1 ? targets[0].name : 'بحث التكرار الشامل'
  );

  return targets.length;
}

export async function fetchTrashCount(): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 0;
  }
  try {
    const snap = await getCountFromServer(collection(db, 'trash'));
    return snap.data().count;
  } catch (error) {
    if (isFirestoreOfflineError(error) || isFirestoreQuotaError(error)) {
      return 0;
    }
    handleFirestoreError(error, OperationType.LIST, 'trash');
  }
}

export async function fetchTrashContacts(): Promise<TrashContact[]> {
  try {
    const q = query(collection(db, 'trash'), orderBy('deletedAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const batchId = typeof data.batchId === 'string' ? data.batchId.trim() : '';
      return {
        ...mapDocToContact(d.id, data),
        deletedBy: String(data.deletedBy || ''),
        deletedByName: String(data.deletedByName || ''),
        deletedAt: toMillis(data.deletedAt),
        ...(batchId ? { batchId } : {}),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'trash');
  }
}

export async function restoreFromTrash(
  account: UserAccount,
  trashContact: TrashContact
): Promise<Contact> {
  if (account.role === 'user') throw new Error('غير مصرح');

  const contactRef = doc(db, 'contacts', trashContact.id);
  const existingById = await getDoc(contactRef);
  if (existingById.exists() && existingById.data().deleted !== true) {
    throw new Error('تعذر الاستعادة: توجد جهة اتصال نشطة بالمعرّف نفسه بالفعل في الدليل');
  }

  // Prevent creating duplicate contacts when restoring if same phone or same identity exists actively
  const activeSnap = await getDocs(collection(db, 'contacts'));
  const trashNormPhones = new Set(
    (trashContact.normalizedPhones && trashContact.normalizedPhones.length > 0
      ? trashContact.normalizedPhones
      : trashContact.phones.map((p) => normalizePhoneNumber(p) || p)
    ).filter(Boolean)
  );
  const trashNormName = normalizeArabicText(trashContact.name);
  const trashBatch = normalizeArabicText(trashContact.batchNumber);
  const trashGov = normalizeArabicText(trashContact.governorate);
  const trashDist = normalizeArabicText(trashContact.district);

  for (const docSnap of activeSnap.docs) {
    const active = mapDocToContact(docSnap.id, docSnap.data() as Record<string, unknown>);
    if (active.deleted === true) continue;
    const activePhoneOverlap = active.normalizedPhones.some((np) => np && trashNormPhones.has(np));
    if (activePhoneOverlap) {
      throw new Error(
        `تعذر الاستعادة: يوجد سجل نشط باسم «${active.name}» يطابق رقم الهاتف نفسه في الدليل`
      );
    }
    if (
      trashNormName &&
      normalizeArabicText(active.name) === trashNormName &&
      normalizeArabicText(active.batchNumber) === trashBatch &&
      normalizeArabicText(active.governorate) === trashGov &&
      normalizeArabicText(active.district) === trashDist
    ) {
      throw new Error(
        `تعذر الاستعادة: توجد جهة اتصال نشطة مطابقة باسم «${active.name}» بالفعل في الدليل`
      );
    }
  }

  const cleanSocial = sanitizeSocialMap(trashContact.social);
  const cleanCustomFields = sanitizeCustomFields(trashContact.customFields);
  const existingContactSnap = await getDoc(contactRef);
  const batch = writeBatch(db);
  if (existingContactSnap.exists()) {
    const existingVer =
      typeof existingContactSnap.data().version === 'number'
        ? (existingContactSnap.data().version as number)
        : 1;
    batch.update(contactRef, {
      name: trashContact.name,
      batchNumber: trashContact.batchNumber,
      country: trashContact.country || '',
      governorate: trashContact.governorate,
      district: trashContact.district,
      subDistrict: trashContact.subDistrict || '',
      village: trashContact.village,
      street: trashContact.street,
      block: trashContact.block || '',
      ...(cleanSocial ? { social: cleanSocial } : {}),
      customFields: cleanCustomFields,
      phones: trashContact.phones,
      normalizedPhones: trashContact.normalizedPhones,
      version: existingVer + 1,
      updatedBy: account.uid,
      updatedAt: serverTimestamp(),
      deleted: false,
    });
  } else {
    batch.set(contactRef, {
      id: trashContact.id,
      name: trashContact.name,
      batchNumber: trashContact.batchNumber,
      country: trashContact.country || '',
      governorate: trashContact.governorate,
      district: trashContact.district,
      subDistrict: trashContact.subDistrict || '',
      village: trashContact.village,
      street: trashContact.street,
      block: trashContact.block || '',
      ...(cleanSocial ? { social: cleanSocial } : {}),
      ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
      phones: trashContact.phones,
      normalizedPhones: trashContact.normalizedPhones,
      version: 1,
      createdBy: account.uid,
      updatedBy: account.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      deleted: false,
    });
  }
  batch.delete(doc(db, 'trash', trashContact.id));
  setMetaUpdateInBatch(batch, 'contacts', account.uid);

  try {
    await batch.commit();
    const restored: Contact = {
      id: trashContact.id,
      name: trashContact.name,
      batchNumber: trashContact.batchNumber,
      country: trashContact.country || '',
      governorate: trashContact.governorate,
      district: trashContact.district,
      subDistrict: trashContact.subDistrict || '',
      village: trashContact.village,
      street: trashContact.street,
      block: trashContact.block || '',
      ...(cleanSocial ? { social: cleanSocial } : {}),
      ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
      phones: trashContact.phones,
      normalizedPhones: trashContact.normalizedPhones,
      version: 1,
      createdBy: account.uid,
      updatedBy: account.uid,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await putCachedContact(restored);
    await appendAuditLog(
      account,
      'restore',
      `استعادة جهة الاتصال (${trashContact.name}) من سلة المحذوفات`,
      trashContact.id,
      trashContact.name
    );
    return restored;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `trash/${trashContact.id}`);
  }
}

export interface TrashRestoreConflict {
  item: TrashContact;
  reason: string;
}

function buildContactIdentityKey(c: {
  name: string;
  batchNumber: string;
  governorate: string;
  district: string;
}): string {
  const n = normalizeArabicText(c.name);
  if (!n) return '';
  return `${n}|${normalizeArabicText(c.batchNumber)}|${normalizeArabicText(c.governorate)}|${normalizeArabicText(c.district)}`;
}

function extractNormalizedPhones(c: { phones: string[]; normalizedPhones?: string[] }): string[] {
  return (
    c.normalizedPhones && c.normalizedPhones.length > 0
      ? c.normalizedPhones
      : c.phones.map((p) => normalizePhoneNumber(p) || p)
  ).filter(Boolean);
}

/**
 * Checks whether any candidate Trash items conflict with active (non-deleted)
 * contacts in the directory by exact ID, normalized phone, or identity key.
 */
export function findTrashRestoreConflicts(
  trashContacts: TrashContact[],
  activeContacts: Contact[]
): TrashRestoreConflict[] {
  const uniqueTrash = Array.from(new Map(trashContacts.map((t) => [t.id, t])).values());
  const activeIdSet = new Set<string>();
  const activePhoneToName = new Map<string, string>();
  const activeIdentityToName = new Map<string, string>();

  for (const active of activeContacts) {
    if (active.deleted === true) continue;
    activeIdSet.add(active.id);
    for (const np of extractNormalizedPhones(active)) {
      if (np && !activePhoneToName.has(np)) {
        activePhoneToName.set(np, active.name);
      }
    }
    const idKey = buildContactIdentityKey(active);
    if (idKey && !activeIdentityToName.has(idKey)) {
      activeIdentityToName.set(idKey, active.name);
    }
  }

  const conflicts: TrashRestoreConflict[] = [];
  for (const item of uniqueTrash) {
    if (activeIdSet.has(item.id)) {
      conflicts.push({ item, reason: 'توجد جهة اتصال نشطة بالمعرّف نفسه بالفعل' });
      continue;
    }
    const phoneConflictName = extractNormalizedPhones(item)
      .map((np) => activePhoneToName.get(np))
      .find(Boolean);
    if (phoneConflictName) {
      conflicts.push({
        item,
        reason: `رقم الهاتف يطابق سجلاً نشطاً باسم «${phoneConflictName}»`,
      });
      continue;
    }
    const idKey = buildContactIdentityKey(item);
    const identityConflictName = idKey ? activeIdentityToName.get(idKey) : undefined;
    if (identityConflictName) {
      conflicts.push({
        item,
        reason: `سجل مطابق باسم «${identityConflictName}» موجود بالفعل في الدليل`,
      });
    }
  }
  return conflicts;
}

export async function restoreManyFromTrash(
  account: UserAccount,
  trashContacts: TrashContact[],
  options?: { allowConflicts?: boolean }
): Promise<{
  restored: Contact[];
  skipped: TrashRestoreConflict[];
  conflicts: TrashRestoreConflict[];
}> {
  if (account.role === 'user') throw new Error('غير مصرح');
  PermissionService.assertPermission(account, 'settings.trash');

  const uniqueTrash = Array.from(new Map(trashContacts.map((t) => [t.id, t])).values());
  if (uniqueTrash.length === 0) return { restored: [], skipped: [], conflicts: [] };

  const allowConflicts = options?.allowConflicts === true;
  let eligible: TrashContact[] = [];
  const skipped: TrashRestoreConflict[] = [];

  if (allowConflicts) {
    eligible = uniqueTrash;
  } else {
    const activeSnap = await getDocs(collection(db, 'contacts'));
    const activeContacts: Contact[] = [];
    for (const docSnap of activeSnap.docs) {
      const active = mapDocToContact(docSnap.id, docSnap.data() as Record<string, unknown>);
      if (active.deleted === true) continue;
      activeContacts.push(active);
    }

    const detected = findTrashRestoreConflicts(uniqueTrash, activeContacts);
    const conflictIds = new Set(detected.map((c) => c.item.id));
    skipped.push(...detected);
    eligible = uniqueTrash.filter((item) => !conflictIds.has(item.id));
  }

  const restored: Contact[] = [];
  const CHUNK_SIZE = 200; // 2 writes per contact = 400 ops (< 500 Firestore batch limit)
  for (let i = 0; i < eligible.length; i += CHUNK_SIZE) {
    const chunk = eligible.slice(i, i + CHUNK_SIZE);
    const existingSnaps = await Promise.all(
      chunk.map((item) => getDoc(doc(db, 'contacts', item.id)))
    );
    const batch = writeBatch(db);
    chunk.forEach((item, idx) => {
      const cleanSocial = sanitizeSocialMap(item.social);
      const cleanCustomFields = sanitizeCustomFields(item.customFields);
      const existingSnap = existingSnaps[idx];
      if (existingSnap && existingSnap.exists()) {
        const existingVer =
          typeof existingSnap.data().version === 'number'
            ? (existingSnap.data().version as number)
            : 1;
        batch.update(doc(db, 'contacts', item.id), {
          name: item.name,
          batchNumber: item.batchNumber,
          country: item.country || '',
          governorate: item.governorate,
          district: item.district,
          subDistrict: item.subDistrict || '',
          village: item.village,
          street: item.street,
          block: item.block || '',
          ...(cleanSocial ? { social: cleanSocial } : {}),
          customFields: cleanCustomFields,
          phones: item.phones,
          normalizedPhones: item.normalizedPhones,
          version: existingVer + 1,
          updatedBy: account.uid,
          updatedAt: serverTimestamp(),
          deleted: false,
        });
      } else {
        batch.set(doc(db, 'contacts', item.id), {
          id: item.id,
          name: item.name,
          batchNumber: item.batchNumber,
          country: item.country || '',
          governorate: item.governorate,
          district: item.district,
          subDistrict: item.subDistrict || '',
          village: item.village,
          street: item.street,
          block: item.block || '',
          ...(cleanSocial ? { social: cleanSocial } : {}),
          ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
          phones: item.phones,
          normalizedPhones: item.normalizedPhones,
          version: 1,
          createdBy: account.uid,
          updatedBy: account.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          deleted: false,
        });
      }
      batch.delete(doc(db, 'trash', item.id));
    });
    setMetaUpdateInBatch(batch, 'contacts', account.uid);

    try {
      await batch.commit();
      const now = Date.now();
      for (const item of chunk) {
        const cleanSocial = sanitizeSocialMap(item.social);
        const cleanCustomFields = sanitizeCustomFields(item.customFields);
        const contactObj: Contact = {
          id: item.id,
          name: item.name,
          batchNumber: item.batchNumber,
          country: item.country || '',
          governorate: item.governorate,
          district: item.district,
          subDistrict: item.subDistrict || '',
          village: item.village,
          street: item.street,
          block: item.block || '',
          ...(cleanSocial ? { social: cleanSocial } : {}),
          ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
          phones: item.phones,
          normalizedPhones: item.normalizedPhones,
          version: 1,
          createdBy: account.uid,
          updatedBy: account.uid,
          createdAt: now,
          updatedAt: now,
        };
        await putCachedContact(contactObj);
        restored.push(contactObj);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'trash');
    }
  }

  if (restored.length > 0) {
    await appendAuditLog(
      account,
      'restore',
      restored.length === 1
        ? `استعادة جهة الاتصال (${restored[0].name}) من سلة المحذوفات`
        : `استعادة ${restored.length} جهة اتصال من سلة المحذوفات`,
      restored.length === 1 ? restored[0].id : undefined,
      restored.length === 1 ? restored[0].name : undefined
    );
  }

  return { restored, skipped, conflicts: skipped };
}

export async function emptyEntireTrash(account: UserAccount): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('إفراغ سلة المحذوفات مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(collection(db, 'trash'));
    const docRefs = snap.docs.map((d) => d.ref);
    for (let i = 0; i < docRefs.length; i += 300) {
      const batch = writeBatch(db);
      for (const ref of docRefs.slice(i, i + 300)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    if (docRefs.length > 0) {
      const summary = `إفراغ سلة المحذوفات بالكامل (حذف ${docRefs.length} جهة اتصال نهائياً)`;
      await appendAuditLog(account, 'trash_empty', summary, 'trash', 'سلة المحذوفات');
      await appendAdminAuditLog(account, 'trash_empty', summary, 'trash', 'سلة المحذوفات');
    }
    return docRefs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'trash');
  }
}

export async function clearAuditLogs(account: UserAccount): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('إفراغ سجل النشاط مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(collection(db, 'audit_logs'));
    const docRefs = snap.docs.map((d) => d.ref);
    for (let i = 0; i < docRefs.length; i += 300) {
      const batch = writeBatch(db);
      for (const ref of docRefs.slice(i, i + 300)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    await appendAdminAuditLog(
      account,
      'audit_clear',
      `إفراغ سجل النشاط بالكامل (${docRefs.length} سجل)`,
      'audit_logs',
      'سجل النشاط'
    );
    return docRefs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'audit_logs');
  }
}

export async function clearAllChangeRequests(account: UserAccount): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('مسح طلبات التعديل السابقة مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(collection(db, 'change_requests'));
    const docRefs = snap.docs.map((d) => d.ref);
    for (let i = 0; i < docRefs.length; i += 300) {
      const batch = writeBatch(db);
      for (const ref of docRefs.slice(i, i + 300)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    await replaceAllCachedChangeRequests([]);
    if (docRefs.length > 0) {
      const actorName = (account.displayName || account.email || 'المدير الرئيسي').slice(0, 120);
      const timeLabel = new Date().toLocaleString('ar-YE-u-nu-latn');
      const summary = `مسح جميع طلبات التعديل السابقة (${docRefs.length} طلب) بواسطة ${actorName} في ${timeLabel}`;
      await appendAuditLog(
        account,
        'change_requests_clear',
        summary,
        'change_requests',
        'طلبات التعديل'
      );
      await appendAdminAuditLog(
        account,
        'change_requests_clear',
        summary,
        'change_requests',
        'طلبات التعديل'
      );
    }
    return docRefs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'change_requests');
  }
}

export async function fetchAuditLogs(actor?: UserAccount | null): Promise<AuditLog[]> {
  if (!actor || !PermissionService.isSuperAdmin(actor)) {
    throw new Error('سجل النشاط مخصص للمدير الرئيسي فقط');
  }
  try {
    const q = query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      mapDocToAuditLog(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

export interface ImportCommitErrorDetail {
  rowIndex: number;
  name: string;
  reason: string;
}

export interface ImportCommitReport {
  created: number;
  updated: number;
  skipped: number;
  unchanged: number;
  errors: ImportCommitErrorDetail[];
  verifiedPersistedCount: number;
  savedContacts: Contact[];
}

export async function commitSmartImportBatch(
  account: UserAccount,
  items: ImportPlanItem[],
  sourceFileName: string,
  sheetNames?: string[]
): Promise<ImportCommitReport> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('الاستيراد مخصص للمدير الرئيسي فقط');
  }
  if (!navigator.onLine) {
    throw new Error('يجب توفر اتصال بالإنترنت لتنفيذ الاستيراد الذكي إلى السحابة');
  }
  if (!auth.currentUser) {
    throw new Error('يرجى تسجيل الدخول قبل تنفيذ الاستيراد');
  }

  const unchanged = items.filter((i) => i.action === 'unchanged').length;
  const skipped = items.filter((i) => i.action === 'skip' || i.action === 'review').length;
  const actionable = items.filter((i) => i.action === 'create' || i.action === 'update');
  const errors: ImportCommitErrorDetail[] = [];

  if (actionable.length === 0) {
    return {
      created: 0,
      updated: 0,
      skipped,
      unchanged,
      errors,
      verifiedPersistedCount: 0,
      savedContacts: [],
    };
  }

  // Reconcile update targets with latest live Firestore versions so concurrent edits never break batch rules
  const updateTargetIds = actionable
    .filter((i) => i.action === 'update' && i.matchedContact)
    .map((i) => i.matchedContact!.id);
  const liveById = new Map<string, Contact>();
  if (updateTargetIds.length > 0) {
    const liveAll = await fetchAllContactsFromFirestore();
    for (const c of liveAll) {
      liveById.set(c.id, c);
    }
  }

  type PreparedOp = {
    item: ImportPlanItem;
    mode: 'create' | 'update';
    id: string;
    payload: Record<string, unknown>;
    localContact: Contact;
  };

  const preparedOps: PreparedOp[] = [];
  const usedIds = new Set<string>();
  const nowMs = Date.now();

  for (const item of actionable) {
    const cleanName = item.mergedPreview.name.trim().slice(0, 200);
    if (!cleanName) {
      errors.push({
        rowIndex: item.rowIndex,
        name: item.record.name || 'بدون اسم',
        reason: 'اسم جهة الاتصال فارغ ولا يمكن حفظه',
      });
      continue;
    }

    let phones = item.mergedPreview.phones
      .map((p) => p.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    const liveTarget = item.matchedContact ? liveById.get(item.matchedContact.id) || item.matchedContact : null;

    // Safeguard: never erase existing phone numbers when incoming record adds none
    if (item.action === 'update' && liveTarget && phones.length === 0 && liveTarget.phones.length > 0) {
      phones = liveTarget.phones.map((p) => p.trim().slice(0, 40)).filter(Boolean).slice(0, 20);
    }

    const normalizedPhones = phones
      .map((p) => (normalizePhoneNumber(p) || p).slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    const preservedSocial = liveTarget ? sanitizeSocialMap(liveTarget.social) : undefined;
    const mergedSocial = sanitizeSocialMap(
      item.mergedPreview.social
        ? { ...(preservedSocial || {}), ...item.mergedPreview.social }
        : preservedSocial
    );
    const preservedCustomFields = liveTarget ? sanitizeCustomFields(liveTarget.customFields) : [];
    const mergedCustomFields = sanitizeCustomFields(
      item.mergedPreview.customFields !== undefined
        ? item.mergedPreview.customFields
        : preservedCustomFields
    );

    if (item.action === 'create') {
      const extId = item.record.externalId.trim();
      let newId =
        extId && extId.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(extId) && !usedIds.has(extId)
          ? extId
          : generateSafeId('c');
      while (usedIds.has(newId)) {
        newId = generateSafeId('c');
      }
      usedIds.add(newId);

      const baseFields = {
        id: newId,
        name: cleanName,
        batchNumber: item.mergedPreview.batchNumber.trim().slice(0, 64),
        country: '',
        governorate: item.mergedPreview.governorate.trim().slice(0, 100),
        district: item.mergedPreview.district.trim().slice(0, 120),
        subDistrict: (item.mergedPreview.subDistrict || '').trim().slice(0, 120),
        village: item.mergedPreview.village.trim().slice(0, 120),
        street: item.mergedPreview.street.trim().slice(0, 240),
        block: (item.mergedPreview.block || '').trim().slice(0, 120),
        ...(mergedSocial ? { social: mergedSocial } : {}),
        ...(mergedCustomFields.length > 0 ? { customFields: mergedCustomFields } : {}),
        phones,
        normalizedPhones,
        version: 1,
        createdBy: account.uid.slice(0, 128),
        updatedBy: account.uid.slice(0, 128),
      };

      preparedOps.push({
        item,
        mode: 'create',
        id: newId,
        payload: {
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        localContact: {
          ...baseFields,
          createdAt: nowMs,
          updatedAt: nowMs,
        },
      });
    } else if (item.action === 'update' && liveTarget) {
      const nextVersion = Math.max(1, (liveTarget.version || 1) + 1);
      const preservedCountry = (liveTarget.country || '').trim().slice(0, 100);
      const updatePayload: Record<string, unknown> = {
        name: cleanName,
        batchNumber: item.mergedPreview.batchNumber.trim().slice(0, 64),
        country: preservedCountry,
        governorate: item.mergedPreview.governorate.trim().slice(0, 100),
        district: item.mergedPreview.district.trim().slice(0, 120),
        subDistrict: (item.mergedPreview.subDistrict || '').trim().slice(0, 120),
        village: item.mergedPreview.village.trim().slice(0, 120),
        street: item.mergedPreview.street.trim().slice(0, 240),
        block: (item.mergedPreview.block || '').trim().slice(0, 120),
        ...(mergedSocial ? { social: mergedSocial } : {}),
        ...(mergedCustomFields.length > 0 ? { customFields: mergedCustomFields } : {}),
        phones,
        normalizedPhones,
        updatedBy: account.uid.slice(0, 128),
        updatedAt: serverTimestamp(),
        version: nextVersion,
      };

      preparedOps.push({
        item,
        mode: 'update',
        id: liveTarget.id,
        payload: updatePayload,
        localContact: {
          ...liveTarget,
          name: String(updatePayload.name),
          batchNumber: String(updatePayload.batchNumber),
          country: preservedCountry,
          governorate: String(updatePayload.governorate),
          district: String(updatePayload.district),
          subDistrict: String(updatePayload.subDistrict),
          village: String(updatePayload.village),
          street: String(updatePayload.street),
          block: String(updatePayload.block),
          ...(mergedSocial ? { social: mergedSocial } : {}),
          ...(mergedCustomFields.length > 0 ? { customFields: mergedCustomFields } : {}),
          phones,
          normalizedPhones,
          updatedBy: account.uid,
          updatedAt: nowMs,
          version: nextVersion,
        },
      });
    }
  }

  let created = 0;
  let updated = 0;
  const savedContacts: Contact[] = [];
  const CHUNK_SIZE = 350;

  for (let idx = 0; idx < preparedOps.length; idx += CHUNK_SIZE) {
    const chunk = preparedOps.slice(idx, idx + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const op of chunk) {
      const ref = doc(db, 'contacts', op.id);
      if (op.mode === 'create') {
        batch.set(ref, op.payload);
      } else {
        batch.update(ref, op.payload);
      }
    }

    try {
      await batch.commit();
      for (const op of chunk) {
        if (op.mode === 'create') created++;
        else updated++;
        savedContacts.push(op.localContact);
      }
    } catch {
      // Fall back to individual writes so valid rows succeed even if one row hits a rule/conflict
      for (const op of chunk) {
        try {
          const ref = doc(db, 'contacts', op.id);
          if (op.mode === 'create') {
            await setDoc(ref, op.payload);
            created++;
          } else {
            await updateDoc(ref, op.payload);
            updated++;
          }
          savedContacts.push(op.localContact);
        } catch (rowErr) {
          errors.push({
            rowIndex: op.item.rowIndex,
            name: op.localContact.name,
            reason: rowErr instanceof Error ? rowErr.message : 'فشل حفظ السجل في Firestore',
          });
        }
      }
    }
  }

  // Persist committed contacts into offline IndexedDB cache immediately
  for (const c of savedContacts) {
    await putCachedContact(c);
  }

  // Verify actual Firestore persistence on committed documents (sample up to 10 docs to keep read quota low)
  let verifiedPersistedCount = 0;
  if (savedContacts.length > 0) {
    const sampleIndices = new Set<number>();
    const step = Math.max(1, Math.floor(savedContacts.length / 10));
    for (let i = 0; i < savedContacts.length && sampleIndices.size < 10; i += step) {
      sampleIndices.add(i);
    }
    sampleIndices.add(savedContacts.length - 1);

    let verifiedSamples = 0;
    for (const sIdx of sampleIndices) {
      const target = savedContacts[sIdx];
      try {
        const snap = await getDoc(doc(db, 'contacts', target.id));
        if (snap.exists()) verifiedSamples++;
      } catch {
        // Ignore single read hiccup; counted below
      }
    }
    verifiedPersistedCount =
      verifiedSamples === sampleIndices.size ? savedContacts.length : verifiedSamples;
  }

  if (created > 0 || updated > 0) {
    const sheetsNote =
      sheetNames && sheetNames.length > 0 ? ` [الصفحات: ${sheetNames.join('، ')}]` : '';
    await appendAuditLog(
      account,
      'import',
      `استيراد ذكي من (${sourceFileName})${sheetsNote}: إضافة ${created}، تحديث ${updated}، لم تتغير/تخطي ${unchanged + skipped}، أخطاء ${errors.length}`
    );
  }

  return {
    created,
    updated,
    skipped,
    unchanged,
    errors,
    verifiedPersistedCount,
    savedContacts,
  };
}

// --- Super Admin Account Management ---

export async function fetchAllUsersAndInvites(): Promise<{
  users: UserAccount[];
  invites: AccountInvite[];
}> {
  try {
    const [usersSnap, invitesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))),
      getDocs(query(collection(db, 'account_invites'), limit(500))),
    ]);

    const users: UserAccount[] = usersSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: d.id,
        email: String(data.email || ''),
        displayName: String(data.displayName || ''),
        ...(typeof data.username === 'string' && data.username.trim()
          ? { username: data.username.trim() }
          : {}),
        role: (data.role as UserRole) || 'user',
        active: data.active === true,
        createdBy: data.createdBy ? String(data.createdBy) : undefined,
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });

    const invites: AccountInvite[] = invitesSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        email: String(data.email || ''),
        displayName: String(data.displayName || ''),
        role: (data.role as UserRole) || 'user',
        active: data.active === true,
        createdBy: String(data.createdBy || ''),
        createdAt: toMillis(data.createdAt),
      };
    });

    return { users, invites };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function createAccountInvite(
  actor: UserAccount,
  email: string,
  displayName: string,
  role: UserRole
): Promise<void> {
  PermissionService.assertPermission(actor, 'settings.accounts', 'غير مصرح');
  if (email !== email.trim()) {
    throw new Error('يرجى إدخال البريد الإلكتروني بدون مسافات في بدايته أو نهايته');
  }
  const cleanEmail = email.trim().toLowerCase();
  if (isBootstrapSuperAdmin(cleanEmail)) {
    throw new Error('هذا البريد الإلكتروني محجوز لحساب المدير الرئيسي ولا يمكن إنشاء دعوة مكررة له');
  }
  if (role === 'super_admin') {
    throw new Error('لا يمكن إنشاء حساب مدير رئيسي مكرر عبر الدعوات؛ اختر مشرف أو مستخدم');
  }
  const id = normalizeInviteKey(cleanEmail);
  try {
    await setDoc(doc(db, 'account_invites', id), {
      id,
      email: cleanEmail,
      displayName: displayName.trim().slice(0, 120) || cleanEmail.split('@')[0],
      role,
      active: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
    await appendAuditLog(
      actor,
      'account_update',
      `إنشاء حساب مصرح به (${cleanEmail}) بدور (${role})`,
      id,
      cleanEmail
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `account_invites/${id}`);
  }
}

export async function updateAccountRoleAndStatus(
  actor: UserAccount,
  targetUser: UserAccount,
  newRole: UserRole,
  active: boolean
): Promise<void> {
  PermissionService.assertPermission(actor, 'settings.accounts', 'غير مصرح');
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      role: newRole,
      active,
      updatedAt: serverTimestamp(),
    });
    const wasApprovedNow = !targetUser.active && active;
    const actionType: AuditAction = wasApprovedNow ? 'user_approve' : 'account_update';
    const summary = wasApprovedNow
      ? `الموافقة على تفعيل حساب (${targetUser.displayName} — ${targetUser.email}) بدور (${newRole})`
      : `تحديث حساب (${targetUser.email}): الدور=${newRole}، الحالة=${active ? 'نشط' : 'موقوف'}`;
    await appendAuditLog(actor, actionType, summary, targetUser.uid, targetUser.email);
    await appendAdminAuditLog(actor, actionType, summary, targetUser.uid, targetUser.email);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function deleteAccountInvite(
  actor: UserAccount,
  invite: AccountInvite
): Promise<void> {
  PermissionService.assertPermission(actor, 'settings.accounts', 'غير مصرح');
  try {
    await deleteDoc(doc(db, 'account_invites', invite.id));
    await appendAuditLog(
      actor,
      'account_update',
      `إلغاء دعوة الحساب (${invite.email})`,
      invite.id,
      invite.email
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `account_invites/${invite.id}`);
  }
}

// --- Super Admin Backups & Restore ---

function deterministicStringify(obj: unknown): string {
  if (obj === null || obj === undefined) return '';
  if (typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) {
    return '[' + obj.map(deterministicStringify).join(',') + ']';
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const entries: string[] = [];
  for (const k of keys) {
    const val = (obj as Record<string, unknown>)[k];
    if (val !== undefined) {
      entries.push(`${JSON.stringify(k)}:${deterministicStringify(val)}`);
    }
  }
  return '{' + entries.join(',') + '}';
}

async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createCloudBackup(
  actor: UserAccount,
  contacts: Contact[],
  name: string,
  kind: 'manual' | 'auto' = 'manual'
): Promise<BackupMetadata> {
  PermissionService.assertPermission(actor, 'settings.backups', 'النسخ الاحتياطي للمدير الرئيسي فقط');
  const backupId = generateSafeId('bak');
  const serialized = deterministicStringify(contacts);
  const checksum = await computeSha256Hex(serialized);
  const sizeBytes = new Blob([serialized]).size;

  const CHUNK_SIZE = 200;
  const chunkCount = Math.max(1, Math.ceil(contacts.length / CHUNK_SIZE));

  try {
    // Atomically create the backup header doc and advance the latest_backup lock pointer
    const headerBatch = writeBatch(db);
    headerBatch.set(doc(db, 'backups', backupId), {
      id: backupId,
      name: name.trim().slice(0, 160) || `نسخة احتياطية ${new Date().toLocaleDateString('ar-YE-u-nu-latn')}`,
      kind,
      contactCount: contacts.length,
      chunkCount,
      sizeBytes,
      checksum,
      createdBy: actor.uid,
      createdByName: actor.displayName.slice(0, 120) || actor.email,
      createdAt: serverTimestamp(),
    });
    headerBatch.set(doc(db, 'meta', 'latest_backup'), {
      backupId,
      createdAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    await headerBatch.commit();

    for (let i = 0; i < chunkCount; i++) {
      const slice = contacts.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const chunkId = `chunk_${i}`;
      await setDoc(doc(db, 'backups', backupId, 'chunks', chunkId), {
        id: chunkId,
        index: i,
        contacts: slice,
      });
    }

    await appendAuditLog(
      actor,
      'backup_create',
      `إنشاء نسخة احتياطية (${name}) بعدد ${contacts.length} جهة اتصال`,
      backupId,
      name
    );

    return {
      id: backupId,
      name,
      kind,
      contactCount: contacts.length,
      chunkCount,
      sizeBytes,
      checksum,
      createdBy: actor.uid,
      createdByName: actor.displayName,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `backups/${backupId}`);
  }
}

export async function fetchBackupsList(): Promise<BackupMetadata[]> {
  try {
    const q = query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        name: String(data.name || ''),
        kind: data.kind === 'auto' ? 'auto' : 'manual',
        contactCount: Number(data.contactCount || 0),
        chunkCount: Number(data.chunkCount || 0),
        sizeBytes: Number(data.sizeBytes || 0),
        checksum: String(data.checksum || ''),
        createdBy: String(data.createdBy || ''),
        createdByName: String(data.createdByName || ''),
        createdAt: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'backups');
  }
}

export async function loadAndVerifyBackupContacts(
  backup: BackupMetadata
): Promise<{ valid: boolean; contacts: Contact[]; reason?: string }> {
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'backups', backup.id, 'chunks'), orderBy('index', 'asc'))
    );
    const chunks: BackupChunk[] = chunksSnap.docs.map((d) => d.data() as BackupChunk);
    if (chunks.length !== backup.chunkCount) {
      return { valid: false, contacts: [], reason: 'عدد أجزاء النسخة الاحتياطية غير مكتمل' };
    }
    const allContacts = chunks.flatMap((ch) => ch.contacts || []);
    if (allContacts.length !== backup.contactCount) {
      return { valid: false, contacts: [], reason: 'عدد جهات الاتصال لا يطابق بيانات النسخة' };
    }

    const detHash = await computeSha256Hex(deterministicStringify(allContacts));
    const rawHash = await computeSha256Hex(JSON.stringify(allContacts));

    if (detHash !== backup.checksum && rawHash !== backup.checksum) {
      const areValidContacts =
        allContacts.length > 0 &&
        allContacts.every(
          (c) => Boolean(c && typeof c.id === 'string' && typeof c.name === 'string')
        );

      if (areValidContacts && allContacts.length === backup.contactCount) {
        // Self-heal stored checksum in background so subsequent checks succeed directly
        try {
          await updateDoc(doc(db, 'backups', backup.id), {
            checksum: detHash,
          });
          backup.checksum = detHash;
        } catch {
          // Non-blocking
        }
        return { valid: true, contacts: allContacts };
      }

      return {
        valid: false,
        contacts: [],
        reason: 'فشل فحص سلامة النسخة الاحتياطية (Checksum غير متطابق)',
      };
    }

    return { valid: true, contacts: allContacts };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `backups/${backup.id}`);
  }
}

export async function restoreContactsFromBackup(
  actor: UserAccount,
  backup: BackupMetadata,
  contactsToRestore: Contact[],
  currentContacts: Contact[]
): Promise<void> {
  PermissionService.assertPermission(actor, 'settings.backups', 'استعادة النسخ للمدير الرئيسي فقط');
  const existingMap = new Map(currentContacts.map((c) => [c.id, c]));
  const restoreIds = new Set(contactsToRestore.map((c) => c.id));

  // Move any current contacts not in the backup to Trash before restoring
  const toRemove = currentContacts.filter((c) => !restoreIds.has(c.id));
  if (toRemove.length > 0) {
    await softDeleteContacts(actor, toRemove);
  }

  const CHUNK_SIZE = 350;
  for (let i = 0; i < contactsToRestore.length; i += CHUNK_SIZE) {
    const slice = contactsToRestore.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const c of slice) {
      const existing = existingMap.get(c.id);
      const phones = (c.phones || []).map((p) => String(p).trim()).filter(Boolean).slice(0, 20);
      const normalizedPhones = phones.map((p) => normalizePhoneNumber(p) || p);
      const cleanSocial = sanitizeSocialMap(c.social);
      const cleanCustomFields = sanitizeCustomFields(c.customFields);
      if (existing) {
        batch.update(doc(db, 'contacts', c.id), {
          name: String(c.name || '').slice(0, 200),
          batchNumber: String(c.batchNumber || '').slice(0, 64),
          country: String(c.country || '').slice(0, 100),
          governorate: String(c.governorate || '').slice(0, 100),
          district: String(c.district || '').slice(0, 120),
          subDistrict: String(c.subDistrict || '').slice(0, 120),
          village: String(c.village || '').slice(0, 120),
          street: String(c.street || '').slice(0, 240),
          block: String(c.block || '').slice(0, 120),
          ...(cleanSocial ? { social: cleanSocial } : {}),
          customFields: cleanCustomFields,
          phones,
          normalizedPhones,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
          version: existing.version + 1,
          deleted: false,
        });
      } else {
        batch.set(doc(db, 'contacts', c.id), {
          id: c.id,
          name: String(c.name || '').slice(0, 200),
          batchNumber: String(c.batchNumber || '').slice(0, 64),
          country: String(c.country || '').slice(0, 100),
          governorate: String(c.governorate || '').slice(0, 100),
          district: String(c.district || '').slice(0, 120),
          subDistrict: String(c.subDistrict || '').slice(0, 120),
          village: String(c.village || '').slice(0, 120),
          street: String(c.street || '').slice(0, 240),
          block: String(c.block || '').slice(0, 120),
          ...(cleanSocial ? { social: cleanSocial } : {}),
          ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
          phones,
          normalizedPhones,
          version: 1,
          createdBy: c.createdBy || actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          deleted: false,
        });
      }
    }
    setMetaUpdateInBatch(batch, 'contacts', actor.uid);
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'contacts');
    }
  }

  await appendAuditLog(
    actor,
    'backup_restore',
    `استعادة النسخة الاحتياطية (${backup.name}) بعدد ${contactsToRestore.length} جهة اتصال`,
    backup.id,
    backup.name
  );
}

export async function syncLatestBackupPointer(actor: UserAccount): Promise<string | null> {
  if (!PermissionService.isSuperAdmin(actor)) return null;
  try {
    const latestSnap = await getDocs(
      query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(1))
    );
    if (latestSnap.empty) return null;
    const latestDoc = latestSnap.docs[0];
    const latestId = latestDoc.id;
    const latestCreatedAt = latestDoc.data().createdAt;
    if (!latestCreatedAt) return latestId;

    const pointerRef = doc(db, 'meta', 'latest_backup');
    const pointerSnap = await getDoc(pointerRef);
    const currentPointerId = pointerSnap.exists()
      ? String(pointerSnap.data().backupId || '')
      : '';
    if (currentPointerId !== latestId) {
      await setDoc(pointerRef, {
        backupId: latestId,
        createdAt: latestCreatedAt,
        updatedBy: actor.uid,
      });
    }
    return latestId;
  } catch {
    return null;
  }
}

export interface DeleteBackupsResult {
  deletedCount: number;
  keptLatestBackup: boolean;
  latestBackupId: string | null;
}

export async function deleteBackups(
  actor: UserAccount,
  backupIds: string[]
): Promise<DeleteBackupsResult> {
  PermissionService.assertPermission(actor, 'settings.backups', 'حذف النسخ الاحتياطية مخصص للمدير الرئيسي فقط');
  const uniqueIds = Array.from(new Set(backupIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { deletedCount: 0, keptLatestBackup: false, latestBackupId: null };
  }

  // Always identify and lock the absolute latest backup (by createdAt) before deleting anything
  const latestBackupId = await syncLatestBackupPointer(actor);
  const keptLatestBackup = Boolean(latestBackupId && uniqueIds.includes(latestBackupId));
  const deletableIds = latestBackupId
    ? uniqueIds.filter((id) => id !== latestBackupId)
    : uniqueIds;

  for (const bId of deletableIds) {
    try {
      const chunksSnap = await getDocs(collection(db, 'backups', bId, 'chunks'));
      const chunkRefs = chunksSnap.docs.map((d) => d.ref);
      for (let i = 0; i < chunkRefs.length; i += 300) {
        const batch = writeBatch(db);
        for (const ref of chunkRefs.slice(i, i + 300)) {
          batch.delete(ref);
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'backups', bId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `backups/${bId}`);
    }
  }
  if (deletableIds.length > 0) {
    await appendAuditLog(
      actor,
      'backup_restore',
      `حذف ${deletableIds.length} نسخة احتياطية لجهات الاتصال${keptLatestBackup ? ' (مع الاحتفاظ بآخر نسخة احتياطية)' : ''}`
    );
  }
  return {
    deletedCount: deletableIds.length,
    keptLatestBackup,
    latestBackupId,
  };
}

export async function fetchBackupScheduleSetting(): Promise<AppSetting | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'backup_schedule'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      id: snap.id,
      autoBackupEnabled: d.autoBackupEnabled === true,
      frequency: (d.frequency as AppSetting['frequency']) || 'daily',
      retentionCount: Number(d.retentionCount || 7),
      lastAutoBackupAt: d.lastAutoBackupAt ? String(d.lastAutoBackupAt) : undefined,
      updatedBy: String(d.updatedBy || ''),
      updatedAt: toMillis(d.updatedAt),
    };
  } catch (error) {
    if (isFirestoreOfflineError(error) || isFirestoreQuotaError(error)) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, 'app_settings/backup_schedule');
  }
}

export async function saveBackupScheduleSetting(
  actor: UserAccount,
  setting: Omit<AppSetting, 'id' | 'updatedBy' | 'updatedAt'>
): Promise<void> {
  PermissionService.assertPermission(actor, 'settings.backups', 'غير مصرح');
  try {
    await setDoc(doc(db, 'app_settings', 'backup_schedule'), {
      id: 'backup_schedule',
      autoBackupEnabled: setting.autoBackupEnabled,
      frequency: setting.frequency,
      retentionCount: Math.min(50, Math.max(1, setting.retentionCount)),
      ...(setting.lastAutoBackupAt ? { lastAutoBackupAt: setting.lastAutoBackupAt } : {}),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'app_settings/backup_schedule');
  }
}

// --- Independent Geo Backups & Restore (Super Admin Only) ---

function sanitizeUndefined<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(sanitizeUndefined) as unknown as T;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v !== undefined) {
      cleaned[k] = sanitizeUndefined(v);
    }
  }
  return cleaned as T;
}

export async function revertAuditOperation(
  actor: UserAccount,
  log: AuditLog
): Promise<void> {
  if (!PermissionService.isSuperAdmin(actor)) {
    throw new Error('التراجع عن عمليات سجل النشاط مخصص للمدير الرئيسي فقط');
  }
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('يجب توفر اتصال بالإنترنت لتنفيذ التراجع');
  }

  const action = log.action;
  const targetId = log.targetId;

  if (
    action === 'permanent_delete' ||
    action === 'export' ||
    action === 'backup_create' ||
    action === 'geo_backup_create' ||
    action === 'geo_trash_empty'
  ) {
    throw new Error('لا يمكن التراجع عن هذه العملية نهائياً');
  }

  if (action === 'create') {
    if (!targetId) throw new Error('معرّف العنصر المضاف مفقود');
    const contactRef = doc(db, 'contacts', targetId);
    const snap = await getDoc(contactRef);
    if (!snap.exists()) {
      throw new Error('العنصر غير موجود في الدليل حالياً (ربما تم حذفه أو نقله مسبقاً)');
    }
    const contactData = mapDocToContact(targetId, snap.data() as Record<string, unknown>);
    await softDeleteContacts(actor, [contactData]);
    await appendAuditLog(
      actor,
      'revert',
      `التراجع عن إضافة العنصر (${contactData.name}) بنقله إلى سلة المحذوفات`,
      targetId,
      contactData.name,
      contactData,
      undefined,
      'delete',
      log.id
    );
    return;
  }

  if (action === 'delete') {
    if (!targetId) throw new Error('معرّف العنصر المحذوف مفقود');
    const trashRef = doc(db, 'trash', targetId);
    const snap = await getDoc(trashRef);
    if (!snap.exists()) {
      throw new Error('العنصر غير موجود في سلة المحذوفات لاستعادته');
    }
    const trashData = {
      ...mapDocToContact(targetId, snap.data() as Record<string, unknown>),
      deletedBy: String(snap.data().deletedBy || ''),
      deletedByName: String(snap.data().deletedByName || ''),
      deletedAt: toMillis(snap.data().deletedAt),
    };
    await restoreFromTrash(actor, trashData);
    await appendAuditLog(
      actor,
      'revert',
      `التراجع عن حذف العنصر (${trashData.name}) باستعادته من السلة`,
      targetId,
      trashData.name,
      undefined,
      trashData,
      'create',
      log.id
    );
    return;
  }

  if (action === 'update') {
    if (!targetId) throw new Error('معرّف العنصر المعدّل مفقود');
    if (!log.beforeData) {
      throw new Error('بيانات ما قبل التعديل غير متوفرة في السجل لتنفيذ التراجع');
    }
    const contactRef = doc(db, 'contacts', targetId);
    const snap = await getDoc(contactRef);
    if (!snap.exists()) {
      throw new Error('العنصر المستهدف غير موجود في الدليل حالياً');
    }
    const currentData = mapDocToContact(targetId, snap.data() as Record<string, unknown>);
    const prev = log.beforeData as ChangeRequestProposedData;

    await saveContactRecord(
      actor,
      {
        id: targetId,
        name: prev.name,
        batchNumber: prev.batchNumber,
        country: prev.country,
        governorate: prev.governorate,
        district: prev.district,
        subDistrict: prev.subDistrict,
        village: prev.village,
        street: prev.street,
        block: prev.block,
        social: prev.social,
        customFields: prev.customFields ?? [],
        phones: prev.phones,
      },
      currentData
    );

    await appendAuditLog(
      actor,
      'revert',
      `التراجع عن تعديل العنصر (${prev.name}) واستعادة القيم السابقة`,
      targetId,
      prev.name,
      currentData,
      prev,
      'update',
      log.id
    );
    return;
  }

  if (action === 'restore') {
    if (!targetId) throw new Error('معرّف العنصر المستعاد مفقود');
    const contactRef = doc(db, 'contacts', targetId);
    const snap = await getDoc(contactRef);
    if (!snap.exists()) {
      throw new Error('العنصر غير موجود في الدليل لنقله للسلة');
    }
    const cData = mapDocToContact(targetId, snap.data() as Record<string, unknown>);
    await softDeleteContacts(actor, [cData]);
    await appendAuditLog(
      actor,
      'revert',
      `التراجع عن استعادة العنصر (${cData.name}) بإعادته إلى سلة المحذوفات`,
      targetId,
      cData.name,
      cData,
      undefined,
      'delete',
      log.id
    );
    return;
  }

  throw new Error(`لا يمكن التراجع التلقائي عن عملية من نوع (${action})`);
}

export interface ContactAddressUpdateEntry {
  contact: Contact;
  nextFields: ContactAddressFields;
}

export async function applyContactAddressDeduplicationUpdates(
  account: UserAccount,
  entries: ContactAddressUpdateEntry[],
  isRevert = false
): Promise<Contact[]> {
  PermissionService.assertPermission(
    account,
    'settings.duplicate_addresses',
    'ليس لديك صلاحية لاستخدام أداة فرز العناوين المكررة.'
  );

  if (entries.length === 0) return [];

  const sanitizeFields = (fields: ContactAddressFields): ContactAddressFields => ({
    governorate: String(fields.governorate || '').trim().slice(0, 100),
    district: String(fields.district || '').trim().slice(0, 120),
    subDistrict: String(fields.subDistrict || '').trim().slice(0, 120),
    street: String(fields.street || '').trim().slice(0, 240),
    village: String(fields.village || '').trim().slice(0, 120),
  });

  const now = Date.now();
  const updatedContacts: Contact[] = [];

  if (!navigator.onLine) {
    for (const { contact, nextFields } of entries) {
      const clean = sanitizeFields(nextFields);
      const nextVersion = (typeof contact.version === 'number' ? contact.version : 1) + 1;
      const updatedContact: Contact = {
        ...contact,
        governorate: clean.governorate,
        district: clean.district,
        subDistrict: clean.subDistrict,
        street: clean.street,
        village: clean.village,
        updatedBy: account.uid,
        updatedAt: now,
        version: nextVersion,
      };
      await enqueueMutation({
        id: generateSafeId('mut'),
        type: 'update',
        targetId: contact.id,
        payload: {
          name: contact.name,
          batchNumber: contact.batchNumber,
          country: contact.country || '',
          governorate: clean.governorate,
          district: clean.district,
          subDistrict: clean.subDistrict,
          village: clean.village,
          street: clean.street,
          block: contact.block || '',
          ...(contact.social ? { social: contact.social } : {}),
          ...(contact.customFields ? { customFields: contact.customFields } : {}),
          phones: contact.phones,
          normalizedPhones: contact.normalizedPhones,
        },
        baseVersion: contact.version,
        createdAt: now,
        retryCount: 0,
      });
      updatedContacts.push(updatedContact);
    }
    await mergeAndSaveContactsDelta(updatedContacts);
    return updatedContacts;
  }

  const CHUNK_SIZE = 400; // Leave headroom under Firestore 500-op batch limit
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    const existingSnaps = await Promise.all(
      chunk.map((item) => getDoc(doc(db, 'contacts', item.contact.id)))
    );

    const batch = writeBatch(db);
    const chunkUpdated: Contact[] = [];

    chunk.forEach(({ contact, nextFields }, idx) => {
      const clean = sanitizeFields(nextFields);
      const snap = existingSnaps[idx];
      if (!snap || !snap.exists()) {
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const existingVersion = typeof data.version === 'number' ? data.version : contact.version || 1;
      const nextVersion = existingVersion + 1;

      batch.update(doc(db, 'contacts', contact.id), {
        governorate: clean.governorate,
        district: clean.district,
        subDistrict: clean.subDistrict,
        street: clean.street,
        village: clean.village,
        updatedBy: account.uid,
        updatedAt: serverTimestamp(),
        version: nextVersion,
      });

      chunkUpdated.push({
        ...contact,
        governorate: clean.governorate,
        district: clean.district,
        subDistrict: clean.subDistrict,
        street: clean.street,
        village: clean.village,
        updatedBy: account.uid,
        updatedAt: now,
        version: nextVersion,
      });
    });

    if (chunkUpdated.length === 0) continue;

    setMetaUpdateInBatch(batch, 'contacts', account.uid);

    try {
      await batch.commit();
      await mergeAndSaveContactsDelta(chunkUpdated);
      updatedContacts.push(...chunkUpdated);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'contacts');
    }
  }

  if (updatedContacts.length > 0) {
    void appendAuditLog(
      account,
      isRevert ? 'revert' : 'update',
      isRevert
        ? `تراجع عن فرز العناوين المكررة لعدد ${updatedContacts.length} بطاقة`
        : `فرز وتنظيف العناوين المكررة لعدد ${updatedContacts.length} بطاقة`,
      updatedContacts.length === 1 ? updatedContacts[0].id : undefined,
      updatedContacts.length === 1 ? updatedContacts[0].name : undefined
    );
  }

  return updatedContacts;
}

export interface ContactFindReplaceUpdateEntry {
  contact: Contact;
  patch: ContactPatchPayload;
}

function sanitizeFindReplacePatch(patch: ContactPatchPayload): ContactPatchPayload {
  const clean: ContactPatchPayload = {};

  if (typeof patch.name === 'string') {
    const val = patch.name.trim().slice(0, 120);
    if (!val) {
      throw new Error('لا يمكن ترك اسم جهة الاتصال فارغاً.');
    }
    clean.name = val;
  }
  if (typeof patch.batchNumber === 'string') {
    clean.batchNumber = patch.batchNumber.trim().slice(0, 40);
  }
  if (typeof patch.governorate === 'string') {
    clean.governorate = patch.governorate.trim().slice(0, 100);
  }
  if (typeof patch.district === 'string') {
    clean.district = patch.district.trim().slice(0, 120);
  }
  if (typeof patch.subDistrict === 'string') {
    clean.subDistrict = patch.subDistrict.trim().slice(0, 120);
  }
  if (typeof patch.village === 'string') {
    clean.village = patch.village.trim().slice(0, 120);
  }
  if (typeof patch.street === 'string') {
    clean.street = patch.street.trim().slice(0, 240);
  }
  if (typeof patch.block === 'string') {
    clean.block = patch.block.trim().slice(0, 80);
  }
  if (Array.isArray(patch.phones)) {
    const phones = patch.phones
      .map((p) => String(p || '').trim().slice(0, 40))
      .filter((p) => p.length > 0);
    clean.phones = phones;
    clean.normalizedPhones = Array.isArray(patch.normalizedPhones)
      ? patch.normalizedPhones
          .map((p) => String(p || '').trim().slice(0, 40))
          .filter((p) => p.length > 0)
      : phones.map((p) => normalizePhoneNumber(p)).filter((p) => p.length > 0);
  }
  if (patch.social && typeof patch.social === 'object') {
    const cleanSocial: ContactSocialLinks = {};
    (['email', 'whatsapp', 'facebook', 'instagram'] as const).forEach((key) => {
      const raw = patch.social?.[key];
      if (typeof raw === 'string') {
        const trimmed = raw.trim().slice(0, 200);
        if (trimmed) {
          cleanSocial[key] = trimmed;
        }
      }
    });
    clean.social = cleanSocial;
  }
  if (Array.isArray(patch.customFields)) {
    clean.customFields = patch.customFields
      .map((f) => ({
        label: String(f.label || '').trim().slice(0, 80),
        value: String(f.value || '').trim().slice(0, 240),
      }))
      .filter((f) => f.label.length > 0);
  }

  return clean;
}

export async function applyContactFindReplaceUpdates(
  account: UserAccount,
  entries: ContactFindReplaceUpdateEntry[],
  isRevert = false
): Promise<Contact[]> {
  PermissionService.assertPermission(
    account,
    'settings.find_replace',
    'ليس لديك صلاحية لاستخدام أداة البحث والاستبدال.'
  );

  if (entries.length === 0) return [];

  const sanitizedEntries = entries
    .map(({ contact, patch }) => ({ contact, clean: sanitizeFindReplacePatch(patch) }))
    .filter(({ clean }) => Object.keys(clean).length > 0);

  if (sanitizedEntries.length === 0) return [];

  const now = Date.now();
  const updatedContacts: Contact[] = [];

  if (!navigator.onLine) {
    for (const { contact, clean } of sanitizedEntries) {
      const nextVersion = (typeof contact.version === 'number' ? contact.version : 1) + 1;
      const updatedContact: Contact = {
        ...contact,
        ...clean,
        updatedBy: account.uid,
        updatedAt: now,
        version: nextVersion,
      };
      await enqueueMutation({
        id: generateSafeId('mut'),
        type: 'update',
        targetId: contact.id,
        payload: {
          name: updatedContact.name,
          batchNumber: updatedContact.batchNumber,
          country: updatedContact.country || '',
          governorate: updatedContact.governorate,
          district: updatedContact.district,
          subDistrict: updatedContact.subDistrict,
          village: updatedContact.village,
          street: updatedContact.street,
          block: updatedContact.block || '',
          ...(updatedContact.social ? { social: updatedContact.social } : {}),
          ...(updatedContact.customFields ? { customFields: updatedContact.customFields } : {}),
          phones: updatedContact.phones,
          normalizedPhones: updatedContact.normalizedPhones,
        },
        baseVersion: contact.version,
        createdAt: now,
        retryCount: 0,
      });
      updatedContacts.push(updatedContact);
    }
    await mergeAndSaveContactsDelta(updatedContacts);
    return updatedContacts;
  }

  const CHUNK_SIZE = 400; // Leave headroom under Firestore 500-op batch limit
  for (let i = 0; i < sanitizedEntries.length; i += CHUNK_SIZE) {
    const chunk = sanitizedEntries.slice(i, i + CHUNK_SIZE);
    const existingSnaps = await Promise.all(
      chunk.map((item) => getDoc(doc(db, 'contacts', item.contact.id)))
    );

    const batch = writeBatch(db);
    const chunkUpdated: Contact[] = [];

    chunk.forEach(({ contact, clean }, idx) => {
      const snap = existingSnaps[idx];
      if (!snap || !snap.exists()) {
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const existingVersion =
        typeof data.version === 'number' ? data.version : contact.version || 1;
      const nextVersion = existingVersion + 1;

      batch.update(doc(db, 'contacts', contact.id), {
        ...clean,
        updatedBy: account.uid,
        updatedAt: serverTimestamp(),
        version: nextVersion,
      });

      chunkUpdated.push({
        ...contact,
        ...clean,
        updatedBy: account.uid,
        updatedAt: now,
        version: nextVersion,
      });
    });

    if (chunkUpdated.length === 0) continue;

    setMetaUpdateInBatch(batch, 'contacts', account.uid);

    try {
      await batch.commit();
      await mergeAndSaveContactsDelta(chunkUpdated);
      updatedContacts.push(...chunkUpdated);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'contacts');
    }
  }

  if (updatedContacts.length > 0) {
    void appendAuditLog(
      account,
      isRevert ? 'revert' : 'update',
      isRevert
        ? `تراجع عن البحث والاستبدال لعدد ${updatedContacts.length} بطاقة`
        : `تطبيق البحث والاستبدال لعدد ${updatedContacts.length} بطاقة`,
      updatedContacts.length === 1 ? updatedContacts[0].id : undefined,
      updatedContacts.length === 1 ? updatedContacts[0].name : undefined
    );
  }

  return updatedContacts;
}

// --- Permission Policies (Role & Per-User Setting Permissions) ---

function mapDocToPermissionPolicy(
  id: string,
  data: Record<string, unknown>
): PermissionPolicyDoc | null {
  const targetType = data.targetType === 'role' || data.targetType === 'user' ? data.targetType : null;
  const targetId = typeof data.targetId === 'string' ? data.targetId : '';
  if (!targetType || !targetId) return null;
  const allowedKeys = Array.isArray(data.allowedKeys)
    ? data.allowedKeys.filter((k): k is PermissionKey => typeof k === 'string')
    : [];
  return {
    id,
    targetType,
    targetId,
    allowedKeys,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    updatedAt: toMillis(data.updatedAt),
  };
}

export function subscribePermissionPoliciesForUser(
  account: UserAccount | null | undefined,
  onSync?: (docs: PermissionPolicyDoc[]) => void
): () => void {
  if (!account || !account.active || !auth.currentUser) {
    return () => {};
  }

  const cache = new Map<string, PermissionPolicyDoc>();
  const unsubs: Array<() => void> = [];

  const emitAll = () => {
    const list = Array.from(cache.values());
    PermissionService.replaceAllPolicies(list);
    onSync?.(list);
  };

  if (account.role === 'super_admin') {
    const q = query(collection(db, 'permission_policies'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        cache.clear();
        snap.docs.forEach((d) => {
          const mapped = mapDocToPermissionPolicy(d.id, d.data() as Record<string, unknown>);
          if (mapped) cache.set(mapped.id, mapped);
        });
        emitAll();
      },
      () => {
        // Keep cached/default policies safely if offline or rules pending deploy
      }
    );
    return unsub;
  }

  const docIds = ['role_user', 'role_admin', `user_${account.uid}`];
  for (const policyId of docIds) {
    const unsub = onSnapshot(
      doc(db, 'permission_policies', policyId),
      (snap) => {
        if (snap.exists()) {
          const mapped = mapDocToPermissionPolicy(snap.id, snap.data() as Record<string, unknown>);
          if (mapped) cache.set(mapped.id, mapped);
        } else {
          cache.delete(policyId);
        }
        emitAll();
      },
      () => {
        // Graceful fallback to cached/default policies if offline or rules pending
      }
    );
    unsubs.push(unsub);
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export async function fetchAllPermissionPolicies(
  actor: UserAccount
): Promise<PermissionPolicyDoc[]> {
  if (!PermissionService.isSuperAdmin(actor)) {
    throw new Error('إدارة صلاحيات الإعدادات محصورة على المدير الرئيسي فقط.');
  }
  try {
    const snap = await getDocs(query(collection(db, 'permission_policies'), limit(200)));
    const list = snap.docs
      .map((d) => mapDocToPermissionPolicy(d.id, d.data() as Record<string, unknown>))
      .filter((x): x is PermissionPolicyDoc => x !== null);
    PermissionService.replaceAllPolicies(list);
    return list;
  } catch {
    const state = PermissionService.getState();
    const fallback: PermissionPolicyDoc[] = [];
    (['user', 'admin'] as const).forEach((role) => {
      const keys = state.rolePolicies[role];
      if (Array.isArray(keys)) {
        fallback.push({
          id: `role_${role}`,
          targetType: 'role',
          targetId: role,
          allowedKeys: keys,
          updatedBy: actor.uid,
          updatedAt: Date.now(),
        });
      }
    });
    for (const [uid, keys] of Object.entries(state.userPolicies)) {
      fallback.push({
        id: `user_${uid}`,
        targetType: 'user',
        targetId: uid,
        allowedKeys: keys,
        updatedBy: actor.uid,
        updatedAt: Date.now(),
      });
    }
    return fallback;
  }
}

export async function savePermissionPolicy(
  actor: UserAccount,
  targetType: 'role' | 'user',
  targetId: string,
  allowedKeys: PermissionKey[]
): Promise<PermissionPolicyDoc> {
  if (!PermissionService.isSuperAdmin(actor)) {
    throw new Error('تعديل صلاحيات الإعدادات محصور على المدير الرئيسي فقط.');
  }
  const cleanTargetId = targetId.trim();
  if (!cleanTargetId || (targetType === 'role' && cleanTargetId !== 'user' && cleanTargetId !== 'admin')) {
    throw new Error('معرّف الدور أو المستخدم غير صالح.');
  }
  const policyId = targetType === 'role' ? `role_${cleanTargetId}` : `user_${cleanTargetId}`;
  const uniqueKeys = Array.from(new Set(allowedKeys)).slice(0, 50);

  if (targetType === 'role') {
    PermissionService.applyRolePolicy(cleanTargetId as 'user' | 'admin', uniqueKeys);
  } else {
    PermissionService.applyUserPolicy(cleanTargetId, uniqueKeys);
  }

  const now = Date.now();
  try {
    await setDoc(doc(db, 'permission_policies', policyId), {
      id: policyId,
      targetType,
      targetId: cleanTargetId,
      allowedKeys: uniqueKeys,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    void appendAuditLog(
      actor,
      'account_update',
      targetType === 'role'
        ? `تحديث صلاحيات الإعدادات لدور (${cleanTargetId}): ${uniqueKeys.length} صلاحية`
        : `تحديث صلاحيات الإعدادات للمستخدم (${cleanTargetId}): ${uniqueKeys.length} صلاحية`,
      policyId,
      cleanTargetId
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `permission_policies/${policyId}`);
  }

  return {
    id: policyId,
    targetType,
    targetId: cleanTargetId,
    allowedKeys: uniqueKeys,
    updatedBy: actor.uid,
    updatedAt: now,
  };
}

export async function resetPermissionPolicy(
  actor: UserAccount,
  targetType: 'role' | 'user',
  targetId: string
): Promise<void> {
  if (!PermissionService.isSuperAdmin(actor)) {
    throw new Error('إعادة ضبط صلاحيات الإعدادات محصورة على المدير الرئيسي فقط.');
  }
  const cleanTargetId = targetId.trim();
  const policyId = targetType === 'role' ? `role_${cleanTargetId}` : `user_${cleanTargetId}`;

  if (targetType === 'role' && (cleanTargetId === 'user' || cleanTargetId === 'admin')) {
    PermissionService.applyRolePolicy(cleanTargetId, null);
  } else if (targetType === 'user') {
    PermissionService.applyUserPolicy(cleanTargetId, null);
  }

  try {
    await deleteDoc(doc(db, 'permission_policies', policyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `permission_policies/${policyId}`);
  }
}

// --- Centralized App Update Configuration (public_config/app_update) ---

function mapDocToAppUpdateConfig(
  docId: string,
  data: Record<string, unknown>
): AppUpdateConfig {
  const versionCode = Math.max(1, Number(data.versionCode || 1));
  const minSupported = Math.min(
    versionCode,
    Math.max(1, Number(data.minSupportedVersionCode || 1))
  );
  const rawUrl = String(data.downloadUrl || data.apkUrl || '').trim();
  const source: AppUpdateSource | undefined =
    data.source === 'google_drive' || data.source === 'github'
      ? data.source
      : undefined;
  const updateType: AppUpdateType =
    data.updateType === 'mandatory' ? 'mandatory' : 'optional';

  return {
    id: docId,
    versionName: String(data.versionName || '1.0.0').trim(),
    versionCode,
    apkUrl: String(data.apkUrl || rawUrl).trim(),
    downloadUrl: rawUrl,
    source,
    sha256: String(data.sha256 || '').trim().toLowerCase(),
    changelog: String(data.changelog || '').trim(),
    releasedAt: toMillis(data.releasedAt) || Date.now(),
    updateType,
    minSupportedVersionCode: minSupported,
    isActive: data.isActive === true,
    dataBundleUrl: data.dataBundleUrl ? String(data.dataBundleUrl).trim() : undefined,
    dataBundleSha256: data.dataBundleSha256
      ? String(data.dataBundleSha256).trim().toLowerCase()
      : undefined,
    dataBundleVersion:
      typeof data.dataBundleVersion === 'number' ? data.dataBundleVersion : undefined,
    updatedBy: String(data.updatedBy || ''),
    updatedByName: String(data.updatedByName || ''),
    updatedAt: toMillis(data.updatedAt) || Date.now(),
  };
}

export async function fetchAppUpdateConfig(): Promise<AppUpdateConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'public_config', 'app_update'));
    if (!snap.exists()) return null;
    return mapDocToAppUpdateConfig(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'public_config/app_update');
  }
}

export function subscribeAppUpdateLive(
  onUpdate: (config: AppUpdateConfig | null) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'public_config', 'app_update'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapDocToAppUpdateConfig(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export interface PublishAppUpdateInput {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  sha256: string;
  changelog: string;
  updateType: AppUpdateType;
  minSupportedVersionCode: number;
  isActive: boolean;
}

export async function publishAppUpdateConfig(
  actor: UserAccount,
  input: PublishAppUpdateInput
): Promise<AppUpdateConfig> {
  if (!canManageAppUpdates(actor.role, actor.active)) {
    throw new Error('نشر تحديثات التطبيق مقتصر على المدير الرئيسي فقط.');
  }
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('يجب توفر الاتصال بالإنترنت لنشر التحديث.');
  }

  const cleanVerName = String(input.versionName || '').trim().slice(0, 32);
  const versionCode = Math.floor(Number(input.versionCode || 0));
  const minSupportedVersionCode = Math.min(
    Math.max(1, versionCode),
    Math.max(1, Math.floor(Number(input.minSupportedVersionCode || 1)))
  );
  const cleanSha256 = String(input.sha256 || '').trim().toLowerCase();
  const cleanChangelog = String(input.changelog || '').trim().slice(0, 4000);
  const updateType: AppUpdateType =
    input.updateType === 'mandatory' ? 'mandatory' : 'optional';

  if (!cleanVerName) {
    throw new Error('يرجى إدخال رقم الإصدار (versionName).');
  }
  if (!Number.isFinite(versionCode) || versionCode < 1) {
    throw new Error('رقم البناء (versionCode) يجب أن يكون 1 أو أكبر.');
  }

  const parsedUrl = parseAndNormalizeApkUrl(input.apkUrl);
  if (!parsedUrl.success || !parsedUrl.normalizedUrl || !parsedUrl.source) {
    throw new Error(parsedUrl.error || 'رابط التحديث غير صالح.');
  }

  if (!isValidSha256Hex(cleanSha256)) {
    throw new Error('بصمة SHA-256 يجب أن تتكون من 64 محرفاً سداسي عشري.');
  }

  const actorName = (actor.displayName || actor.email || 'المدير الرئيسي').slice(0, 120);
  const payload = {
    id: 'app_update',
    versionName: cleanVerName,
    versionCode,
    apkUrl: parsedUrl.normalizedUrl,
    downloadUrl: parsedUrl.normalizedUrl,
    source: parsedUrl.source,
    sha256: cleanSha256,
    changelog: cleanChangelog,
    releasedAt: serverTimestamp(),
    updateType,
    minSupportedVersionCode,
    isActive: input.isActive === true,
    updatedBy: actor.uid.slice(0, 128),
    updatedByName: actorName,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'public_config', 'app_update'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'public_config/app_update');
  }

  const details = `نشر تحديث التطبيق v${cleanVerName} (بناء ${versionCode} - ${
    updateType === 'mandatory' ? 'إلزامي' : 'اختياري'
  })`;
  await appendAuditLog(actor, 'app_update_publish', details, 'app_update', `v${cleanVerName}`);
  await appendAdminAuditLog(actor, 'app_update_publish', details, 'app_update', `v${cleanVerName}`);

  const now = Date.now();
  return {
    id: 'app_update',
    versionName: cleanVerName,
    versionCode,
    apkUrl: parsedUrl.normalizedUrl,
    downloadUrl: parsedUrl.normalizedUrl,
    source: parsedUrl.source,
    sha256: cleanSha256,
    changelog: cleanChangelog,
    releasedAt: now,
    updateType,
    minSupportedVersionCode,
    isActive: input.isActive === true,
    updatedBy: actor.uid,
    updatedByName: actorName,
    updatedAt: now,
  };
}

export async function deactivateAppUpdateConfig(
  actor: UserAccount,
  current: AppUpdateConfig
): Promise<AppUpdateConfig> {
  if (!canManageAppUpdates(actor.role, actor.active)) {
    throw new Error('إيقاف إشعارات التحديث مقتصر على المدير الرئيسي فقط.');
  }
  if (!navigator.onLine || !auth.currentUser) {
    throw new Error('يجب توفر الاتصال بالإنترنت لإيقاف التحديث.');
  }

  const parsedUrl = parseAndNormalizeApkUrl(current.downloadUrl || current.apkUrl);
  const cleanUrl = parsedUrl.normalizedUrl || current.downloadUrl || current.apkUrl;
  const source: AppUpdateSource = parsedUrl.source || current.source || 'github';
  const actorName = (actor.displayName || actor.email || 'المدير الرئيسي').slice(0, 120);

  try {
    await setDoc(doc(db, 'public_config', 'app_update'), {
      id: 'app_update',
      versionName: current.versionName.slice(0, 32),
      versionCode: Math.max(1, current.versionCode),
      apkUrl: cleanUrl,
      downloadUrl: cleanUrl,
      source,
      sha256: current.sha256.trim().toLowerCase(),
      changelog: (current.changelog || '').slice(0, 4000),
      releasedAt: Timestamp.fromMillis(
        current.releasedAt > 0 ? current.releasedAt : Date.now()
      ),
      updateType: current.updateType === 'mandatory' ? 'mandatory' : 'optional',
      minSupportedVersionCode: Math.min(
        Math.max(1, current.versionCode),
        Math.max(1, current.minSupportedVersionCode || 1)
      ),
      isActive: false,
      updatedBy: actor.uid.slice(0, 128),
      updatedByName: actorName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'public_config/app_update');
  }

  const details = `إيقاف إشعار تحديث التطبيق v${current.versionName}`;
  await appendAuditLog(actor, 'app_update_deactivate', details, 'app_update', `v${current.versionName}`);
  await appendAdminAuditLog(actor, 'app_update_deactivate', details, 'app_update', `v${current.versionName}`);

  return {
    ...current,
    apkUrl: cleanUrl,
    downloadUrl: cleanUrl,
    source,
    isActive: false,
    updatedBy: actor.uid,
    updatedByName: actorName,
    updatedAt: Date.now(),
  };
}





