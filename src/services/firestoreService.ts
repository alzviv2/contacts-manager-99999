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
  UserNotification,
  UserRole,
} from '../types/contact';
import {
  deleteCachedContact,
  getAllCachedContacts,
  getAllCachedDistricts,
  getLastSyncAt,
  mergeAndSaveContactsDelta,
  mergeAndSaveDistrictsDelta,
  putCachedContact,
  putCachedDistrict,
  replaceAllCachedChangeRequests,
  replaceAllCachedContacts,
  replaceAllCachedDistricts,
  setLastSyncAt,
} from './offlineDb';
import {
  computeDeltaCursorMillis,
  CONTACT_FIELD_LIMITS,
  filterActiveRecords,
  validateContactPayloadLengths,
} from './syncMerge';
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
import {
  assertCanDecideChangeRequest,
  assertCanDirectWriteContact,
  assertCanSubmitGuestChangeRequest,
  assertCanSubmitUserChangeRequest,
  canReviewChangeRequests,
  type AuthSessionContext,
} from './changeRequestPolicy';
import {
  deduplicateChangeRequests,
  filterNotificationsForAccount,
} from './notificationSelectors';

function getCurrentAuthSessionContext(): AuthSessionContext {
  const current = auth.currentUser;
  return {
    isSignedIn: Boolean(current),
    uid: current?.uid ?? null,
    emailVerified: Boolean(current?.emailVerified),
  };
}

export function normalizeInviteKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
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
  const phones = Array.isArray(data.phones) ? data.phones.map((p) => String(p)).slice(0, 20) : [];
  const normalizedPhones = Array.isArray(data.normalizedPhones)
    ? data.normalizedPhones.map((p) => String(p)).slice(0, 20)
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

function mapDocToDistrict(id: string, data: Record<string, unknown>): DistrictEntry {
  return {
    id,
    ...(data.country ? { country: String(data.country) } : {}),
    governorate: String(data.governorate || ''),
    name: String(data.name || ''),
    entryType: data.entryType === 'governorate' ? 'governorate' : 'district',
    createdBy: String(data.createdBy || ''),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
    ...(data.deleted === true ? { deleted: true } : {}),
  };
}

function toProposedData(c: Partial<Contact>): ChangeRequestProposedData {
  const phones = Array.isArray(c.phones) ? c.phones.slice(0, 20) : [];
  const normalizedPhones = Array.isArray(c.normalizedPhones)
    ? c.normalizedPhones.slice(0, 20)
    : phones.map((p) => normalizePhoneNumber(p) || p);
  const cleanedSocial = c.social ? sanitizeSocialMap(c.social) : undefined;
  return {
    name: String(c.name || '').trim().slice(0, 200),
    batchNumber: String(c.batchNumber || '').trim().slice(0, 64),
    ...(c.country ? { country: String(c.country).trim().slice(0, 100) } : {}),
    governorate: String(c.governorate || '').trim().slice(0, 100),
    district: String(c.district || '').trim().slice(0, 120),
    ...(c.subDistrict ? { subDistrict: String(c.subDistrict).trim().slice(0, 120) } : {}),
    village: String(c.village || '').trim().slice(0, 120),
    street: String(c.street || '').trim().slice(0, 240),
    ...(c.block ? { block: String(c.block).trim().slice(0, 120) } : {}),
    ...(cleanedSocial ? { social: cleanedSocial } : {}),
    ...(c.customFields && c.customFields.length > 0
      ? { customFields: sanitizeCustomFields(c.customFields) }
      : {}),
    phones,
    normalizedPhones,
  };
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
  return {
    uid,
    email: String(d.email || cleanEmail),
    displayName: String(
      d.displayName || fallbackDisplayName || cleanEmail.split('@')[0] || 'مستخدم'
    ).slice(0, 120),
    ...(typeof d.username === 'string' && d.username.trim()
      ? { username: d.username.trim() }
      : {}),
    role,
    active: d.active === true,
    createdBy: d.createdBy ? String(d.createdBy) : undefined,
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function checkUsernameAvailability(rawUsername: string): Promise<boolean> {
  const cleanKey = String(rawUsername || '').trim().toLowerCase();
  if (!/^[a-z0-9]{2,30}$/.test(cleanKey)) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', cleanKey));
    return !snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `usernames/${cleanKey}`);
  }
}

const ensureAccountLocks = new Map<string, Promise<UserAccount>>();

async function lookupMatchingActiveInvite(
  cleanEmail: string
): Promise<{ role: UserRole } | null> {
  const inviteId = normalizeInviteKey(cleanEmail);
  if (!inviteId) return null;
  const inviteSnap = await getDoc(doc(db, 'account_invites', inviteId)).catch(() => null);
  if (!inviteSnap?.exists()) return null;
  const inv = inviteSnap.data() as Record<string, unknown>;
  const inviteEmail = String(inv.email || '').trim().toLowerCase();
  if (inviteEmail !== cleanEmail) {
    return null;
  }
  if (
    inv.active === true &&
    (inv.role === 'user' || inv.role === 'admin' || inv.role === 'super_admin')
  ) {
    return { role: inv.role };
  }
  return null;
}

async function ensureFreshVerifiedIdToken(uid: string): Promise<boolean> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) return false;
  if (!current.emailVerified) {
    await current.reload().catch(() => {});
  }
  const latest = auth.currentUser;
  if (!latest || latest.uid !== uid || !latest.emailVerified) {
    return false;
  }
  const tokenResult = await latest.getIdTokenResult().catch(() => null);
  if (tokenResult?.claims?.email_verified !== true) {
    await latest.getIdToken(true).catch(() => {});
  }
  return Boolean(latest.emailVerified);
}

async function ensureUserAccountLocked(
  uid: string,
  email: string,
  displayName: string,
  preferredUsername?: string
): Promise<UserAccount> {
  const cleanEmail = email.trim().toLowerCase();
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;

  let existing;
  try {
    existing = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  let emailVerified = Boolean(auth.currentUser?.emailVerified);
  if (existing.exists()) {
    const mapped = mapUserDocToAccount(
      uid,
      cleanEmail,
      displayName,
      existing.data() as Record<string, unknown>
    );

    if (
      isBootstrapSuperAdmin(cleanEmail) &&
      (mapped.role !== 'super_admin' || !mapped.active)
    ) {
      emailVerified = await ensureFreshVerifiedIdToken(uid);
      if (emailVerified) {
        try {
          await updateDoc(userRef, {
            role: 'super_admin',
            active: true,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
        return {
          ...mapped,
          role: 'super_admin',
          active: true,
          updatedAt: Date.now(),
        };
      }
    }

    if (mapped.role === 'user') {
      if (!emailVerified) {
        emailVerified = await ensureFreshVerifiedIdToken(uid);
      }
      if (emailVerified) {
        const invite = await lookupMatchingActiveInvite(cleanEmail);
        if (invite && (invite.role === 'admin' || invite.role === 'super_admin')) {
          await ensureFreshVerifiedIdToken(uid);
          try {
            await updateDoc(userRef, {
              role: invite.role,
              active: true,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, path);
          }
          return {
            ...mapped,
            role: invite.role,
            active: true,
            updatedAt: Date.now(),
          };
        }
      }
    }

    return mapped;
  }

  if (isBootstrapSuperAdmin(cleanEmail)) {
    emailVerified = await ensureFreshVerifiedIdToken(uid);
  } else if (emailVerified) {
    await ensureFreshVerifiedIdToken(uid);
  }

  let assignedRole: UserRole =
    isBootstrapSuperAdmin(cleanEmail) && emailVerified ? 'super_admin' : 'user';
  let assignedActive = true;

  if (emailVerified && assignedRole === 'user') {
    const invite = await lookupMatchingActiveInvite(cleanEmail);
    if (invite) {
      assignedRole = invite.role;
      assignedActive = true;
    }
  }

  const cleanUsername =
    preferredUsername && /^[A-Za-z0-9]{2,30}$/.test(preferredUsername.trim())
      ? preferredUsername.trim()
      : undefined;
  const cleanDisplayName = (
    displayName ||
    cleanUsername ||
    cleanEmail.split('@')[0] ||
    'مستخدم'
  )
    .trim()
    .slice(0, 120);

  let reserveUsername = false;
  if (cleanUsername) {
    const usernameKey = cleanUsername.toLowerCase();
    const usernamePath = `usernames/${usernameKey}`;
    const usernameRef = doc(db, 'usernames', usernameKey);
    let usernameSnap;
    try {
      usernameSnap = await getDoc(usernameRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, usernamePath);
    }
    if (usernameSnap.exists()) {
      if (usernameSnap.data()?.uid !== uid) {
        throw new Error('اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.');
      }
    } else {
      reserveUsername = true;
    }
  }

  const batch = writeBatch(db);
  batch.set(userRef, {
    uid,
    email: cleanEmail,
    displayName: cleanDisplayName,
    ...(cleanUsername ? { username: cleanUsername } : {}),
    role: assignedRole,
    active: assignedActive,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (cleanUsername && reserveUsername) {
    batch.set(doc(db, 'usernames', cleanUsername.toLowerCase()), {
      uid,
      username: cleanUsername,
      createdAt: serverTimestamp(),
    });
  }

  const createTargetPath =
    cleanUsername && reserveUsername
      ? `${path}, usernames/${cleanUsername.toLowerCase()}`
      : path;
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, createTargetPath);
  }

  const now = Date.now();
  return {
    uid,
    email: cleanEmail,
    displayName: cleanDisplayName,
    ...(cleanUsername ? { username: cleanUsername } : {}),
    role: assignedRole,
    active: assignedActive,
    createdAt: now,
    updatedAt: now,
  };
}

export async function ensureUserAccount(
  uid: string,
  email: string,
  displayName: string,
  preferredUsername?: string
): Promise<UserAccount> {
  const prev = ensureAccountLocks.get(uid) ?? Promise.resolve(undefined as unknown as UserAccount);
  const run = prev
    .catch(() => undefined)
    .then(() => ensureUserAccountLocked(uid, email, displayName, preferredUsername));
  ensureAccountLocks.set(uid, run);
  try {
    return await run;
  } finally {
    if (ensureAccountLocks.get(uid) === run) {
      ensureAccountLocks.delete(uid);
    }
  }
}

export interface ContactsSyncResult {
  contacts: Contact[];
  fromCache: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}

let contactsSyncInFlight: Promise<ContactsSyncResult> | null = null;
let geoSyncInFlight: Promise<{
  districts: DistrictEntry[];
  fromCache: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> | null = null;

export async function syncContactsIncremental(options?: {
  forceFull?: boolean;
  ignoreMetaCheck?: boolean;
  metaUpdatedAtHint?: number;
}): Promise<ContactsSyncResult> {
  if (contactsSyncInFlight && !options?.forceFull) {
    return contactsSyncInFlight;
  }

  const exec = (async (): Promise<ContactsSyncResult> => {
    const cached = await getAllCachedContacts().catch(() => [] as Contact[]);
    try {
      const lastSync = options?.forceFull ? 0 : await getLastSyncAt('contacts').catch(() => 0);
      let metaUpdatedAt = options?.metaUpdatedAtHint ?? 0;

      if (!options?.forceFull && !options?.ignoreMetaCheck && lastSync > 0 && cached.length > 0) {
        if (options?.metaUpdatedAtHint === undefined) {
          const metaSnap = await getDoc(doc(db, 'meta', 'contacts')).catch(() => null);
          metaUpdatedAt = metaSnap?.exists() ? toMillis(metaSnap.data()?.updatedAt) : 0;
        }
        if (metaUpdatedAt > 0 && metaUpdatedAt <= lastSync) {
          return {
            contacts: filterActiveRecords(cached),
            fromCache: true,
            quotaExceeded: false,
          };
        }
      }

      const cursorMs = options?.forceFull ? 0 : computeDeltaCursorMillis(lastSync);
      let contacts: Contact[];
      let merged: Contact[];

      if (cursorMs > 0 && cached.length > 0) {
        const [tsSnap, numSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'contacts'),
              where('updatedAt', '>=', Timestamp.fromMillis(cursorMs)),
              limit(2000)
            )
          ),
          getDocs(
            query(
              collection(db, 'contacts'),
              where('updatedAt', '>=', cursorMs),
              limit(2000)
            )
          ),
        ]);
        const byId = new Map<string, Contact>();
        for (const d of numSnap.docs) {
          byId.set(d.id, mapDocToContact(d.id, d.data() as Record<string, unknown>));
        }
        for (const d of tsSnap.docs) {
          byId.set(d.id, mapDocToContact(d.id, d.data() as Record<string, unknown>));
        }
        contacts = Array.from(byId.values());
        merged = await mergeAndSaveContactsDelta(contacts).catch(() =>
          contacts.length > 0 ? contacts : cached
        );
      } else {
        const snap = await getDocs(query(collection(db, 'contacts'), limit(5000)));
        contacts = snap.docs.map((d) =>
          mapDocToContact(d.id, d.data() as Record<string, unknown>)
        );
        merged = await replaceAllCachedContacts(contacts).catch(() => contacts);
      }

      const nextSyncAt = Math.max(Date.now(), metaUpdatedAt);
      await setLastSyncAt('contacts', nextSyncAt).catch(() => {});
      return {
        contacts: filterActiveRecords(merged),
        fromCache: false,
        quotaExceeded: false,
      };
    } catch (err) {
      return {
        contacts: filterActiveRecords(cached),
        fromCache: true,
        quotaExceeded: isFirestoreQuotaError(err),
        errorMessage: err instanceof Error ? err.message : String(err),
      };
    }
  })();

  if (!options?.forceFull) {
    contactsSyncInFlight = exec;
  }
  try {
    return await exec;
  } finally {
    if (contactsSyncInFlight === exec) {
      contactsSyncInFlight = null;
    }
  }
}

export function subscribeContactsLive(
  onContacts: (contacts: Contact[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let cancelled = false;
  void getAllCachedContacts()
    .then((cached) => {
      if (!cancelled && cached.length > 0) {
        onContacts(filterActiveRecords(cached));
      }
    })
    .catch(() => {});

  return (() => {
    const unsubMeta = onSnapshot(
      doc(db, 'meta', 'contacts'),
      async (metaSnap) => {
        if (cancelled) return;
        const metaUpdatedAt = metaSnap.exists() ? toMillis(metaSnap.data()?.updatedAt) : 0;
        const res = await syncContactsIncremental({
          metaUpdatedAtHint: metaUpdatedAt,
          ignoreMetaCheck: !metaSnap.exists(),
        });
        if (cancelled) return;
        onContacts(res.contacts);
        if (res.quotaExceeded) {
          onError?.(new Error(FIRESTORE_QUOTA_ERROR_AR));
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          onError?.(new Error(FIRESTORE_QUOTA_ERROR_AR));
          return;
        }
        if (!isFirestoreOfflineError(err)) {
          onError?.(err);
        }
      }
    );

    return () => {
      cancelled = true;
      unsubMeta();
    };
  })();
}

export async function fetchAllContactsFromFirestore(): Promise<Contact[]> {
  try {
    const snap = await getDocs(query(collection(db, 'contacts'), limit(5000)));
    const contacts = snap.docs.map((d) => mapDocToContact(d.id, d.data() as Record<string, unknown>));
    await replaceAllCachedContacts(contacts).catch(() => {});
    await setLastSyncAt('contacts', Date.now()).catch(() => {});
    return filterActiveRecords(contacts);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'contacts');
  }
}

export async function syncDistrictsIncremental(options?: {
  forceFull?: boolean;
  ignoreCooldown?: boolean;
  ignoreMetaCheck?: boolean;
  metaUpdatedAtHint?: number;
}): Promise<{
  districts: DistrictEntry[];
  fromCache: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> {
  if (geoSyncInFlight && !options?.forceFull) {
    return geoSyncInFlight;
  }

  const exec = (async () => {
    const cached = await getAllCachedDistricts().catch(() => [] as DistrictEntry[]);
    try {
      const lastSync = options?.forceFull ? 0 : await getLastSyncAt('geo').catch(() => 0);
      let metaUpdatedAt = options?.metaUpdatedAtHint ?? 0;

      if (!options?.forceFull && !options?.ignoreMetaCheck && lastSync > 0 && cached.length > 0) {
        if (options?.metaUpdatedAtHint === undefined) {
          const metaSnap = await getDoc(doc(db, 'meta', 'geo')).catch(() => null);
          metaUpdatedAt = metaSnap?.exists() ? toMillis(metaSnap.data()?.updatedAt) : 0;
        }
        if (metaUpdatedAt > 0 && metaUpdatedAt <= lastSync) {
          return {
            districts: filterActiveRecords(cached),
            fromCache: true,
            quotaExceeded: false,
          };
        }
      }

      const cursorMs = options?.forceFull ? 0 : computeDeltaCursorMillis(lastSync);
      let incoming: DistrictEntry[];
      let merged: DistrictEntry[];

      if (cursorMs > 0 && cached.length > 0) {
        const [tsSnap, numSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'districts'),
              where('updatedAt', '>=', Timestamp.fromMillis(cursorMs)),
              limit(500)
            )
          ),
          getDocs(
            query(
              collection(db, 'districts'),
              where('updatedAt', '>=', cursorMs),
              limit(500)
            )
          ),
        ]);
        const byId = new Map<string, DistrictEntry>();
        for (const d of numSnap.docs) {
          byId.set(d.id, mapDocToDistrict(d.id, d.data() as Record<string, unknown>));
        }
        for (const d of tsSnap.docs) {
          byId.set(d.id, mapDocToDistrict(d.id, d.data() as Record<string, unknown>));
        }
        incoming = Array.from(byId.values());
        merged = await mergeAndSaveDistrictsDelta(incoming).catch(() =>
          incoming.length > 0 ? incoming : cached
        );
      } else {
        const snap = await getDocs(query(collection(db, 'districts'), limit(1000)));
        incoming = snap.docs.map((d) =>
          mapDocToDistrict(d.id, d.data() as Record<string, unknown>)
        );
        merged = await replaceAllCachedDistricts(incoming).catch(() => incoming);
      }

      const nextSyncAt = Math.max(Date.now(), metaUpdatedAt);
      await setLastSyncAt('geo', nextSyncAt).catch(() => {});
      return {
        districts: filterActiveRecords(merged),
        fromCache: false,
        quotaExceeded: false,
      };
    } catch (err) {
      return {
        districts: filterActiveRecords(cached),
        fromCache: true,
        quotaExceeded: isFirestoreQuotaError(err),
        errorMessage: err instanceof Error ? err.message : String(err),
      };
    }
  })();

  if (!options?.forceFull) {
    geoSyncInFlight = exec;
  }
  try {
    return await exec;
  } finally {
    if (geoSyncInFlight === exec) {
      geoSyncInFlight = null;
    }
  }
}

export function subscribeDistrictsLive(
  onDistricts: (districts: DistrictEntry[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let cancelled = false;
  void getAllCachedDistricts()
    .then((cached) => {
      if (!cancelled && cached.length > 0) {
        onDistricts(filterActiveRecords(cached));
      }
    })
    .catch(() => {});

  const unsubMeta = onSnapshot(
    doc(db, 'meta', 'geo'),
    async (metaSnap) => {
      if (cancelled) return;
      const metaUpdatedAt = metaSnap.exists() ? toMillis(metaSnap.data()?.updatedAt) : 0;
      const res = await syncDistrictsIncremental({
        metaUpdatedAtHint: metaUpdatedAt,
        ignoreMetaCheck: !metaSnap.exists(),
      });
      if (cancelled) return;
      onDistricts(res.districts);
      if (res.quotaExceeded) {
        onError?.(new Error(FIRESTORE_QUOTA_ERROR_AR));
      }
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) {
        onError?.(err);
      }
    }
  );

  return () => {
    cancelled = true;
    unsubMeta();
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
  if (!auth.currentUser) return;
  const id = generateSafeId('log');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      action,
      actorUid: account.uid,
      actorName: account.displayName.slice(0, 120),
      actorEmail: account.email.slice(0, 254),
      actorRole: account.role,
      details: details.slice(0, 2000),
      timestamp: serverTimestamp(),
      ...(targetId ? { targetId: targetId.slice(0, 128) } : {}),
      ...(targetName ? { targetName: targetName.slice(0, 200) } : {}),
      ...(requestId ? { requestId: requestId.slice(0, 128) } : {}),
      ...(operationType ? { operationType } : {}),
      ...(decision ? { decision } : {}),
      ...(beforeData ? { beforeData: toProposedData(beforeData as Partial<Contact>) } : {}),
      ...(afterData ? { afterData: toProposedData(afterData as Partial<Contact>) } : {}),
      ...(geoExtras?.originalValue ? { originalValue: geoExtras.originalValue.slice(0, 200) } : {}),
      ...(geoExtras?.approvedValue ? { approvedValue: geoExtras.approvedValue.slice(0, 200) } : {}),
      ...(geoExtras?.geoRevertData ? { geoRevertData: geoExtras.geoRevertData } : {}),
    });
  } catch (err) {
    if (!isFirestoreOfflineError(err)) {
      console.error('Audit log write failed:', err);
    }
  }
}

export async function appendAdminAuditLog(
  account: UserAccount,
  action: AuditAction,
  details: string,
  targetId?: string,
  targetName?: string
): Promise<void> {
  await appendAuditLog(account, action, details, targetId, targetName);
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
  assertCanDirectWriteContact(account, getCurrentAuthSessionContext());
  if (!String(input?.name || '').trim()) {
    throw new Error('يرجى إدخال اسم جهة الاتصال.');
  }
  const isEdit = Boolean(existingContact);
  const contactId = existingContact ? existingContact.id : input.id || generateSafeId('c');
  const cleanPhones = (Array.isArray(input.phones) ? input.phones : [])
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .slice(0, 20);
  const normalizedPhones = cleanPhones.map((p) => normalizePhoneNumber(p) || p);
  const cleanSocial =
    input.social !== undefined
      ? sanitizeSocialMap(input.social)
      : sanitizeSocialMap(existingContact?.social);
  const cleanCustomFields =
    input.customFields !== undefined
      ? sanitizeCustomFields(input.customFields)
      : sanitizeCustomFields(existingContact?.customFields);

  const now = Date.now();
  const payload = {
    id: contactId,
    name: String(input.name || '').trim().slice(0, 200),
    batchNumber: String(input.batchNumber || '').trim().slice(0, 64),
    country: String(input.country ?? existingContact?.country ?? '').trim().slice(0, 100),
    governorate: String(input.governorate || '').trim().slice(0, 100),
    district: String(input.district || '').trim().slice(0, 120),
    subDistrict: String(input.subDistrict ?? existingContact?.subDistrict ?? '').trim().slice(0, 120),
    village: String(input.village || '').trim().slice(0, 120),
    street: String(input.street || '').trim().slice(0, 240),
    block: String(input.block ?? existingContact?.block ?? '').trim().slice(0, 120),
    ...(cleanSocial ? { social: cleanSocial } : {}),
    ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
    phones: cleanPhones,
    normalizedPhones,
    version: existingContact ? existingContact.version + 1 : 1,
    createdBy: existingContact ? existingContact.createdBy : account.uid,
    updatedBy: account.uid,
    deleted: false,
  };

  try {
    const batch = writeBatch(db);
    const ref = doc(db, 'contacts', contactId);
    if (isEdit) {
      batch.set(ref, { ...payload, updatedAt: serverTimestamp() }, { merge: true });
    } else {
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    setMetaUpdateInBatch(batch, 'contacts', account.uid);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `contacts/${contactId}`);
  }

  const saved: Contact = {
    ...payload,
    createdAt: existingContact ? existingContact.createdAt : now,
    updatedAt: now,
  };
  await putCachedContact(saved).catch(() => {});
  await appendAuditLog(
    account,
    isEdit ? 'update' : 'create',
    isEdit ? `تعديل بيانات جهة الاتصال: ${saved.name}` : `إضافة جهة اتصال جديدة: ${saved.name}`,
    saved.id,
    saved.name,
    existingContact || undefined,
    saved,
    isEdit ? 'update' : 'create'
  );
  return saved;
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
  reason?: string,
  options?: {
    targetVersion?: number;
    previousContact?: Contact | null;
  }
): Promise<ChangeRequest> {
  assertCanSubmitUserChangeRequest(
    account,
    requestType,
    targetContactId,
    input?.name,
    getCurrentAuthSessionContext()
  );
  const id = generateSafeId('req');
  const now = Date.now();
  const proposedData = toProposedData(input);
  const targetVersion =
    requestType !== 'create' &&
    typeof options?.targetVersion === 'number' &&
    options.targetVersion >= 1
      ? options.targetVersion
      : typeof options?.previousContact?.version === 'number' && options.previousContact.version >= 1
      ? options.previousContact.version
      : undefined;
  const previousData =
    requestType !== 'create' && options?.previousContact
      ? toProposedData(options.previousContact)
      : undefined;
  const reqObj: ChangeRequest = {
    id,
    requestType,
    targetContactId: requestType === 'create' ? '' : targetContactId.trim(),
    ...(targetVersion !== undefined ? { targetVersion } : {}),
    proposedData,
    ...(previousData ? { previousData } : {}),
    ...(previousSummary ? { previousSummary: previousSummary.trim().slice(0, 1000) } : {}),
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
    requesterUid: account.uid,
    requesterName: account.displayName.slice(0, 120),
    requesterEmail: account.email.slice(0, 254),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'change_requests', id), {
      ...reqObj,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqObj;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `change_requests/${id}`);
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
  assertCanSubmitGuestChangeRequest(contact, 'update', input?.name, getCurrentAuthSessionContext());
  const id = generateSafeId('vreq');
  const now = Date.now();
  const reqObj: ChangeRequest = {
    id,
    requestType: 'update',
    targetContactId: contact.id,
    targetVersion: contact.version,
    proposedData: toProposedData(input),
    previousData: toProposedData(contact),
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
    requesterUid: 'visitor',
    requesterName: 'زائر',
    requesterEmail: '',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'change_requests', id), {
      ...reqObj,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqObj;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `change_requests/${id}`);
  }
}

export async function submitDeleteRequest(
  account: UserAccount,
  contact: Contact,
  reason?: string
): Promise<ChangeRequest> {
  return submitChangeRequest(
    account,
    'delete',
    contact.id,
    {
      name: contact.name,
      batchNumber: contact.batchNumber,
      country: contact.country,
      governorate: contact.governorate,
      district: contact.district,
      subDistrict: contact.subDistrict,
      village: contact.village,
      street: contact.street,
      block: contact.block,
      social: contact.social,
      customFields: contact.customFields,
      phones: contact.phones,
    },
    `حذف: ${contact.name}`,
    reason
  );
}

export function subscribeChangeRequestsLive(
  account: UserAccount | null | undefined,
  onRequests: (requests: ChangeRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const authCtx = getCurrentAuthSessionContext();
  if (!account || !account.active || !authCtx.isSignedIn || authCtx.uid !== account.uid) {
    onRequests([]);
    return () => {};
  }
  // Source-level permission enforcement: change-request notifications and review queue
  // are strictly restricted to authorized admin / super_admin accounts only.
  const canReview = canReviewChangeRequests(account, authCtx).allowed;
  if (!canReview) {
    void replaceAllCachedChangeRequests([]).catch(() => {});
    onRequests([]);
    return () => {};
  }
  const q = query(collection(db, 'change_requests'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    async (snap) => {
      const rawList = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as ChangeRequest),
          id: d.id,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
          ...(data.reviewedAt ? { reviewedAt: toMillis(data.reviewedAt) } : {}),
        };
      });
      const list = deduplicateChangeRequests(rawList);
      await replaceAllCachedChangeRequests(list).catch(() => {});
      onRequests(list);
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) onError?.(err);
    }
  );
}

export async function reviewChangeRequest(
  actor: UserAccount,
  req: ChangeRequest,
  decision: 'approved' | 'rejected',
  reviewNote = ''
): Promise<void> {
  assertCanDecideChangeRequest(actor, req, decision, getCurrentAuthSessionContext());

  const cleanNote = reviewNote.trim().slice(0, 500);
  const safeReqName = String(req.proposedData?.name || '').trim().slice(0, 200) || 'جهة اتصال';
  const reqRef = doc(db, 'change_requests', req.id);
  const logId = generateSafeId('log');
  const logRef = doc(db, 'audit_logs', logId);
  const batch = writeBatch(db);
  let targetContactId = req.targetContactId || '';
  let cachedContactToPut: Contact | null = null;
  let cachedContactToDeleteId: string | null = null;
  let beforeAuditData: Contact | undefined;
  let afterAuditData: Contact | undefined;

  if (decision === 'approved') {
    const p = req.proposedData;
    const cleanPhones = (Array.isArray(p?.phones) ? p.phones : [])
      .map((ph) => String(ph || '').trim())
      .filter(Boolean)
      .slice(0, 20);
    const normalizedPhones = cleanPhones.map((ph) => normalizePhoneNumber(ph) || ph);
    const now = Date.now();

    if (req.requestType === 'create') {
      const newId = generateSafeId('c');
      targetContactId = newId;
      const cleanSocial = sanitizeSocialMap(p?.social);
      const cleanCustomFields = sanitizeCustomFields(p?.customFields);
      const payload = {
        id: newId,
        name: safeReqName,
        batchNumber: String(p?.batchNumber || '').trim().slice(0, 64),
        country: String(p?.country || '').trim().slice(0, 100),
        governorate: String(p?.governorate || '').trim().slice(0, 100),
        district: String(p?.district || '').trim().slice(0, 120),
        subDistrict: String(p?.subDistrict || '').trim().slice(0, 120),
        village: String(p?.village || '').trim().slice(0, 120),
        street: String(p?.street || '').trim().slice(0, 240),
        block: String(p?.block || '').trim().slice(0, 120),
        ...(cleanSocial ? { social: cleanSocial } : {}),
        ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
        phones: cleanPhones,
        normalizedPhones,
        version: 1,
        createdBy: actor.uid,
        updatedBy: actor.uid,
        deleted: false,
      };
      batch.set(doc(db, 'contacts', newId), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMetaUpdateInBatch(batch, 'contacts', actor.uid);
      cachedContactToPut = { ...payload, createdAt: now, updatedAt: now };
      afterAuditData = cachedContactToPut;
    } else if (req.requestType === 'update') {
      if (!req.targetContactId) {
        throw new Error('معرّف جهة الاتصال المستهدفة مفقود في طلب التعديل');
      }
      const contactRef = doc(db, 'contacts', req.targetContactId);
      const snap = await getDoc(contactRef);
      if (!snap.exists()) {
        throw new Error('جهة الاتصال المستهدفة غير موجودة في الدليل؛ يرجى رفض الطلب');
      }
      const existing = mapDocToContact(snap.id, snap.data() as Record<string, unknown>);
      if (existing.deleted === true) {
        throw new Error('جهة الاتصال المستهدفة محذوفة حالياً؛ يرجى رفض الطلب');
      }
      if (
        typeof req.targetVersion === 'number' &&
        req.targetVersion >= 1 &&
        existing.version !== req.targetVersion
      ) {
        throw new Error('تغيّرت بيانات جهة الاتصال بعد تقديم هذا الطلب؛ يرجى رفضه ومراجعة النسخة الحالية');
      }
      const cleanSocial =
        p?.social !== undefined ? sanitizeSocialMap(p.social) : sanitizeSocialMap(existing.social);
      const cleanCustomFields =
        p?.customFields !== undefined
          ? sanitizeCustomFields(p.customFields)
          : sanitizeCustomFields(existing.customFields);
      const payload = {
        id: existing.id,
        name: safeReqName,
        batchNumber: String(p?.batchNumber ?? existing.batchNumber ?? '').trim().slice(0, 64),
        country: String(p?.country ?? existing.country ?? '').trim().slice(0, 100),
        governorate: String(p?.governorate ?? existing.governorate ?? '').trim().slice(0, 100),
        district: String(p?.district ?? existing.district ?? '').trim().slice(0, 120),
        subDistrict: String(p?.subDistrict ?? existing.subDistrict ?? '').trim().slice(0, 120),
        village: String(p?.village ?? existing.village ?? '').trim().slice(0, 120),
        street: String(p?.street ?? existing.street ?? '').trim().slice(0, 240),
        block: String(p?.block ?? existing.block ?? '').trim().slice(0, 120),
        ...(cleanSocial ? { social: cleanSocial } : {}),
        ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
        phones: cleanPhones,
        normalizedPhones,
        version: existing.version + 1,
        createdBy: existing.createdBy,
        updatedBy: actor.uid,
        deleted: false,
      };
      batch.set(
        contactRef,
        {
          ...payload,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setMetaUpdateInBatch(batch, 'contacts', actor.uid);
      beforeAuditData = existing;
      cachedContactToPut = { ...payload, createdAt: existing.createdAt, updatedAt: now };
      afterAuditData = cachedContactToPut;
    } else if (req.requestType === 'delete') {
      if (!req.targetContactId) {
        throw new Error('معرّف جهة الاتصال المستهدفة مفقود في طلب الحذف');
      }
      const contactRef = doc(db, 'contacts', req.targetContactId);
      const snap = await getDoc(contactRef);
      if (!snap.exists()) {
        throw new Error('جهة الاتصال المستهدفة غير موجودة في الدليل؛ يرجى رفض الطلب');
      }
      const existing = mapDocToContact(snap.id, snap.data() as Record<string, unknown>);
      if (existing.deleted === true) {
        throw new Error('جهة الاتصال المستهدفة محذوفة مسبقاً؛ يرجى رفض الطلب');
      }
      batch.set(doc(db, 'trash', existing.id), {
        ...existing,
        deleted: true,
        deletedBy: actor.uid,
        deletedByName: actor.displayName.slice(0, 120),
        deletedAt: serverTimestamp(),
      });
      batch.update(contactRef, {
        deleted: true,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
      setMetaUpdateInBatch(batch, 'contacts', actor.uid);
      beforeAuditData = existing;
      cachedContactToDeleteId = existing.id;
    }
  }

  batch.update(reqRef, {
    status: decision,
    reviewNote: cleanNote,
    reviewedBy: actor.uid,
    reviewedByName: actor.displayName.slice(0, 120),
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    id: logId,
    action: decision === 'approved' ? 'approve' : 'reject',
    actorUid: actor.uid,
    actorName: actor.displayName.slice(0, 120),
    actorEmail: actor.email.slice(0, 254),
    actorRole: actor.role,
    details: `${decision === 'approved' ? 'اعتماد' : 'رفض'} طلب (${req.requestType}): ${safeReqName}`,
    timestamp: serverTimestamp(),
    requestId: req.id.slice(0, 128),
    operationType: req.requestType,
    decision,
    ...(targetContactId ? { targetId: targetContactId.slice(0, 128) } : {}),
    targetName: safeReqName,
    ...(beforeAuditData ? { beforeData: toProposedData(beforeAuditData) } : {}),
    ...(afterAuditData ? { afterData: toProposedData(afterAuditData) } : {}),
  });

  if (req.requesterUid && req.requesterUid !== 'visitor') {
    const notifId = generateSafeId('ntf');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: req.requesterUid,
      requestId: req.id,
      requestType: req.requestType,
      targetName: safeReqName,
      decision,
      reviewNote: cleanNote,
      reviewedBy: actor.uid,
      reviewedByName: actor.displayName.slice(0, 120),
      read: false,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `reviewChangeRequest(change_requests/${req.id}, contacts/${targetContactId || 'new'})`
    );
  }

  if (cachedContactToPut) {
    await putCachedContact(cachedContactToPut).catch(() => {});
  }
  if (cachedContactToDeleteId) {
    await deleteCachedContact(cachedContactToDeleteId).catch(() => {});
  }
}

export async function fetchContactAuditLogs(
  contactId: string,
  _actor?: UserAccount | null
): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'audit_logs'),
        where('targetId', '==', contactId),
        orderBy('timestamp', 'desc'),
        limit(100)
      )
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return { ...(data as unknown as AuditLog), id: d.id, timestamp: toMillis(data.timestamp) };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}

export function subscribeUserNotificationsLive(
  account: UserAccount | null | undefined,
  onNotifications: (items: UserNotification[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const authCtx = getCurrentAuthSessionContext();
  if (!account || !account.active || !authCtx.isSignedIn || authCtx.uid !== account.uid) {
    onNotifications([]);
    return () => {};
  }
  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', account.uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rawItems = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as UserNotification),
          id: d.id,
          createdAt: toMillis(data.createdAt),
          ...(data.readAt ? { readAt: toMillis(data.readAt) } : {}),
        };
      });
      // Defensive owner check + deduplication against duplicate notifications / double-counting
      const items = filterNotificationsForAccount(account, rawItems, authCtx);
      onNotifications(items);
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) onError?.(err);
    }
  );
}

export async function markNotificationRead(
  account: UserAccount | null | undefined,
  notificationId: string
): Promise<void> {
  const authCtx = getCurrentAuthSessionContext();
  if (!account || !account.active || !authCtx.isSignedIn || authCtx.uid !== account.uid) {
    throw new Error('يجب تسجيل الدخول بالحساب صاحب الإشعار لتعليم الإشعار كمقروء.');
  }
  const cleanId = notificationId.trim();
  if (!cleanId) return;
  try {
    await updateDoc(doc(db, 'notifications', cleanId), {
      read: true,
      readAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${cleanId}`);
  }
}

export async function markAllNotificationsRead(
  account: UserAccount | null | undefined,
  unreadIds: string[]
): Promise<void> {
  const authCtx = getCurrentAuthSessionContext();
  if (!account || !account.active || !authCtx.isSignedIn || authCtx.uid !== account.uid) {
    throw new Error('يجب تسجيل الدخول بالحساب صاحب الإشعارات لتعليمها كمقروءة.');
  }
  const uniqueIds = Array.from(
    new Set(unreadIds.map((id) => String(id || '').trim()).filter(Boolean))
  ).slice(0, 100);
  if (uniqueIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of uniqueIds) {
      batch.update(doc(db, 'notifications', id), { read: true, readAt: serverTimestamp() });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function forceCloudRefresh(options?: {
  forceFull?: boolean;
  includeGeoFull?: boolean;
  ignoreMetaCheck?: boolean;
}): Promise<{
  contacts: Contact[];
  districts: DistrictEntry[];
  quotaExceeded?: boolean;
  errorMessage?: string;
}> {
  const [contactsRes, distRes] = await Promise.all([
    syncContactsIncremental({
      forceFull: options?.forceFull === true,
      ignoreMetaCheck: options?.ignoreMetaCheck === true,
    }),
    syncDistrictsIncremental({
      forceFull: options?.includeGeoFull === true || options?.forceFull === true,
      ignoreMetaCheck: options?.ignoreMetaCheck === true,
    }),
  ]);

  return {
    contacts: contactsRes.contacts,
    districts: distRes.districts,
    quotaExceeded: contactsRes.quotaExceeded || distRes.quotaExceeded,
    errorMessage: contactsRes.errorMessage || distRes.errorMessage,
  };
}

export async function addOrCorrectDistrict(
  account: UserAccount,
  governorate: string,
  name: string,
  existingDistrictId?: string,
  country = '',
  entryType: 'district' | 'governorate' = 'district'
): Promise<DistrictEntry> {
  assertCanDirectWriteContact(account, getCurrentAuthSessionContext());
  const id = existingDistrictId || generateSafeId('dist');
  const now = Date.now();
  const payload = {
    id,
    ...(country.trim() ? { country: country.trim().slice(0, 100) } : {}),
    governorate: (governorate.trim() || YEMEN_GOVERNORATES[0] || '').slice(0, 100),
    name: name.trim().slice(0, 120),
    entryType,
    createdBy: account.uid,
    deleted: false,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'districts', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setMetaUpdateInBatch(batch, 'geo', account.uid);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `districts/${id}`);
  }
  const entry: DistrictEntry = { ...payload, createdAt: now, updatedAt: now };
  await putCachedDistrict(entry).catch(() => {});
  return entry;
}

export async function softDeleteContacts(
  account: UserAccount,
  contacts: Contact[]
): Promise<void> {
  if (contacts.length === 0) return;
  const batchId = contacts.length > 1 ? generateSafeId('del') : undefined;
  try {
    const batch = writeBatch(db);
    for (const c of contacts) {
      batch.set(doc(db, 'trash', c.id), {
        ...c,
        deleted: true,
        deletedBy: account.uid,
        deletedByName: account.displayName.slice(0, 120),
        deletedAt: serverTimestamp(),
        ...(batchId ? { batchId } : {}),
      });
      batch.update(doc(db, 'contacts', c.id), {
        deleted: true,
        updatedBy: account.uid,
        updatedAt: serverTimestamp(),
      });
    }
    setMetaUpdateInBatch(batch, 'contacts', account.uid);
    await batch.commit();
    for (const c of contacts) await deleteCachedContact(c.id).catch(() => {});
    await appendAuditLog(
      account,
      'delete',
      `نقل ${contacts.length} جهة اتصال إلى سلة المحذوفات`,
      contacts[0]?.id,
      contacts[0]?.name
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'contacts');
  }
}

export async function deleteDuplicateContacts(
  account: UserAccount,
  contactsToDelete: Contact[]
): Promise<number> {
  await softDeleteContacts(account, contactsToDelete);
  return contactsToDelete.length;
}

export async function fetchTrashCount(): Promise<number> {
  try {
    const snap = await getCountFromServer(collection(db, 'trash'));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function fetchTrashContacts(): Promise<TrashContact[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'trash'), orderBy('deletedAt', 'desc'), limit(500))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...mapDocToContact(d.id, data),
        deletedBy: String(data.deletedBy || ''),
        deletedByName: String(data.deletedByName || ''),
        deletedAt: toMillis(data.deletedAt),
        ...(data.batchId ? { batchId: String(data.batchId) } : {}),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'trash');
  }
}

export interface TrashRestoreConflict {
  item: TrashContact;
  reason: string;
}

export function findTrashRestoreConflicts(
  trashContacts: TrashContact[],
  activeContacts: Contact[]
): TrashRestoreConflict[] {
  const byId = new Set(activeContacts.map((c) => c.id));
  const byPhone = new Set<string>();
  for (const c of activeContacts) {
    for (const p of c.normalizedPhones || c.phones) if (p) byPhone.add(p);
  }
  const conflicts: TrashRestoreConflict[] = [];
  for (const item of trashContacts) {
    if (byId.has(item.id)) {
      conflicts.push({ item, reason: 'يوجد سجل نشط بنفس المعرّف.' });
      continue;
    }
    const phoneMatch = (item.normalizedPhones || item.phones).find((p) => p && byPhone.has(p));
    if (phoneMatch) {
      conflicts.push({ item, reason: `رقم الهاتف (${phoneMatch}) موجود بالفعل في الدليل.` });
    }
  }
  return conflicts;
}

export async function restoreFromTrash(
  account: UserAccount,
  trashContact: TrashContact
): Promise<Contact> {
  if (!account.active || (account.role !== 'admin' && account.role !== 'super_admin')) {
    throw new Error('استعادة جهات الاتصال مقتصرة على المشرفين والمدير الرئيسي المفعّلين فقط');
  }

  const cleanPhones = (Array.isArray(trashContact.phones) ? trashContact.phones : [])
    .map((p) => String(p ?? '').trim())
    .filter(Boolean);
  const normalizedPhones = (
    Array.isArray(trashContact.normalizedPhones) && trashContact.normalizedPhones.length > 0
      ? trashContact.normalizedPhones.map((p) => String(p ?? '').trim()).filter(Boolean)
      : cleanPhones.map((p) => normalizePhoneNumber(p) || p)
  );
  const cleanSocial = sanitizeSocialMap(trashContact.social);
  const cleanCustomFields = sanitizeCustomFields(trashContact.customFields);

  validateContactPayloadLengths({
    id: trashContact.id,
    name: trashContact.name,
    batchNumber: trashContact.batchNumber,
    country: trashContact.country,
    governorate: trashContact.governorate,
    district: trashContact.district,
    subDistrict: trashContact.subDistrict,
    village: trashContact.village,
    street: trashContact.street,
    block: trashContact.block,
    phones: cleanPhones,
    normalizedPhones,
    social: cleanSocial,
    customFields: cleanCustomFields,
  });

  const now = Date.now();
  const basePayload = {
    id: trashContact.id,
    name: String(trashContact.name || '').trim(),
    batchNumber: String(trashContact.batchNumber || '').trim(),
    country: String(trashContact.country || '').trim(),
    governorate: String(trashContact.governorate || '').trim(),
    district: String(trashContact.district || '').trim(),
    subDistrict: String(trashContact.subDistrict || '').trim(),
    village: String(trashContact.village || '').trim(),
    street: String(trashContact.street || '').trim(),
    ...(trashContact.block && String(trashContact.block).trim()
      ? { block: String(trashContact.block).trim() }
      : {}),
    ...(cleanSocial ? { social: cleanSocial } : {}),
    ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
    phones: cleanPhones,
    normalizedPhones,
  };

  let finalVersion = Math.max(1, (trashContact.version || 1) + 1);
  let finalCreatedBy = String(trashContact.createdBy || account.uid);
  let finalCreatedAtMillis =
    typeof trashContact.createdAt === 'number' && Number.isFinite(trashContact.createdAt) && trashContact.createdAt > 0
      ? trashContact.createdAt
      : now;

  try {
    await runTransaction(db, async (tx) => {
      const contactRef = doc(db, 'contacts', trashContact.id);
      const trashRef = doc(db, 'trash', trashContact.id);
      const [contactSnap, trashSnap] = await Promise.all([
        tx.get(contactRef),
        tx.get(trashRef),
      ]);

      if (!trashSnap.exists()) {
        throw new Error('السجل غير موجود في سلة المحذوفات؛ ربما تمت استعادته أو حذفه نهائياً.');
      }

      if (contactSnap.exists()) {
        const existingData = contactSnap.data() as Record<string, unknown>;
        const serverVer = typeof existingData.version === 'number' ? existingData.version : 1;
        finalVersion = Math.max(serverVer, trashContact.version || 1) + 1;
        finalCreatedBy =
          typeof existingData.createdBy === 'string' ? existingData.createdBy : account.uid;

        let preservedCreatedAt: Timestamp | ReturnType<typeof serverTimestamp>;
        if (existingData.createdAt instanceof Timestamp) {
          preservedCreatedAt = existingData.createdAt;
          finalCreatedAtMillis = existingData.createdAt.toMillis();
        } else if (
          typeof existingData.createdAt === 'number' &&
          Number.isFinite(existingData.createdAt) &&
          existingData.createdAt > 0
        ) {
          preservedCreatedAt = Timestamp.fromMillis(existingData.createdAt);
          finalCreatedAtMillis = existingData.createdAt;
        } else {
          preservedCreatedAt = Timestamp.fromMillis(finalCreatedAtMillis);
        }

        tx.set(contactRef, {
          ...basePayload,
          version: finalVersion,
          createdBy: finalCreatedBy,
          updatedBy: account.uid,
          deleted: false,
          createdAt: preservedCreatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        finalCreatedBy = account.uid;
        finalCreatedAtMillis = now;
        tx.set(contactRef, {
          ...basePayload,
          version: finalVersion,
          createdBy: account.uid,
          updatedBy: account.uid,
          deleted: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.delete(trashRef);
      tx.set(
        doc(db, 'meta', 'contacts'),
        {
          updatedAt: serverTimestamp(),
          updatedBy: account.uid,
        },
        { merge: true }
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('السجل غير موجود في سلة المحذوفات')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `contacts/${trashContact.id}`);
  }

  const restored: Contact = {
    ...basePayload,
    country: basePayload.country,
    subDistrict: basePayload.subDistrict,
    version: finalVersion,
    createdBy: finalCreatedBy,
    updatedBy: account.uid,
    createdAt: finalCreatedAtMillis,
    updatedAt: now,
  };
  await putCachedContact(restored).catch(() => {});
  await appendAuditLog(account, 'restore', `استعادة جهة اتصال: ${restored.name}`, restored.id, restored.name);
  return restored;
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
  const active = filterActiveRecords(await getAllCachedContacts().catch(() => [] as Contact[]));
  const conflicts = findTrashRestoreConflicts(trashContacts, active);
  const conflictIds = new Set(conflicts.map((c) => c.item.id));
  const allowConflicts = options?.allowConflicts === true;
  const restored: Contact[] = [];
  const skipped: TrashRestoreConflict[] = [];
  for (const item of trashContacts) {
    if (!allowConflicts && conflictIds.has(item.id)) {
      const match = conflicts.find((c) => c.item.id === item.id);
      if (match) skipped.push(match);
      continue;
    }
    restored.push(await restoreFromTrash(account, item));
  }
  return { restored, skipped, conflicts };
}

export async function emptyEntireTrash(account: UserAccount): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('إفراغ سلة المحذوفات مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(query(collection(db, 'trash'), limit(500)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    await appendAuditLog(account, 'trash_empty', `إفراغ سلة المحذوفات (${snap.size} عنصر)`);
    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'trash');
  }
}

export async function clearAuditLogs(account: UserAccount): Promise<number> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('مسح سجل النشاط مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(query(collection(db, 'audit_logs'), limit(500)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'audit_logs');
  }
}

export async function clearAllChangeRequests(account: UserAccount): Promise<number> {
  const authCtx = getCurrentAuthSessionContext();
  if (
    !PermissionService.isSuperAdmin(account) ||
    !authCtx.isSignedIn ||
    authCtx.uid !== account.uid ||
    authCtx.emailVerified !== true
  ) {
    throw new Error('حذف جميع طلبات التعديل مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(query(collection(db, 'change_requests'), limit(500)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    await replaceAllCachedChangeRequests([]).catch(() => {});
    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'change_requests');
  }
}

export async function fetchAuditLogs(actor?: UserAccount | null): Promise<AuditLog[]> {
  if (!PermissionService.isSuperAdmin(actor)) {
    throw new Error('الوصول إلى سجل النشاط مخصص للمدير الرئيسي فقط');
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(200))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return { ...(data as unknown as AuditLog), id: d.id, timestamp: toMillis(data.timestamp) };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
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
  _sheetNames?: string[]
): Promise<ImportCommitReport> {
  if (!PermissionService.isSuperAdmin(account)) {
    throw new Error('الاستيراد مخصص للمدير الرئيسي فقط');
  }
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let unchanged = 0;
  const errors: ImportCommitErrorDetail[] = [];
  const savedContacts: Contact[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.action === 'skip' || item.action === 'review') {
      skipped++;
      continue;
    }
    if (item.action === 'unchanged') {
      unchanged++;
      continue;
    }
    try {
      const p = item.mergedPreview;
      const saved = await saveContactRecord(
        account,
        {
          id: item.matchedContact?.id,
          name: p.name,
          batchNumber: p.batchNumber,
          country: p.country,
          governorate: p.governorate,
          district: p.district,
          subDistrict: p.subDistrict,
          village: p.village,
          street: p.street,
          block: p.block,
          social: p.social,
          customFields: p.customFields,
          phones: p.phones,
        },
        item.matchedContact || null
      );
      savedContacts.push(saved);
      if (item.action === 'update') updated++;
      else created++;
    } catch (err) {
      errors.push({
        rowIndex: i + 1,
        name: item.mergedPreview.name || '',
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await appendAuditLog(
    account,
    'import',
    `استيراد من ${sourceFileName}: جديد ${created}، محدّث ${updated}، متخطى ${skipped}`
  );
  return {
    created,
    updated,
    skipped,
    unchanged,
    errors,
    verifiedPersistedCount: savedContacts.length,
    savedContacts,
  };
}

export async function fetchAllUsersAndInvites(): Promise<{
  users: UserAccount[];
  invites: AccountInvite[];
}> {
  try {
    const [usersSnap, invitesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))),
      getDocs(query(collection(db, 'account_invites'), limit(500))),
    ]);
    const users = usersSnap.docs.map((d) =>
      mapUserDocToAccount(d.id, String(d.data().email || ''), String(d.data().displayName || ''), d.data() as Record<string, unknown>)
    );
    const invites = invitesSnap.docs.map((d) => {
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
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function createAccountInvite(
  actor: UserAccount,
  email: string,
  displayName: string,
  role: UserRole
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const id = normalizeInviteKey(cleanEmail);
  if (!id) {
    throw new Error('البريد الإلكتروني غير صالح لإنشاء الدعوة.');
  }
  try {
    const inviteRef = doc(db, 'account_invites', id);
    const existingSnap = await getDoc(inviteRef);
    if (existingSnap.exists()) {
      const existingEmail = String(existingSnap.data()?.email || '').trim().toLowerCase();
      if (existingEmail && existingEmail !== cleanEmail) {
        throw new Error(
          `يتعارض معرّف الدعوة (${id}) مع دعوة قائمة لبريد مختلف (${existingEmail})؛ يرجى حذف الدعوة السابقة أولاً.`
        );
      }
    }
    await setDoc(inviteRef, {
      id,
      email: cleanEmail,
      displayName: displayName.trim().slice(0, 120),
      role,
      active: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('يتعارض معرّف الدعوة')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `account_invites/${id}`);
  }
}

export async function updateAccountRoleAndStatus(
  _actor: UserAccount,
  targetUser: UserAccount,
  newRole: UserRole,
  active: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      role: newRole,
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function deleteAccountInvite(
  _actor: UserAccount,
  invite: AccountInvite
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'account_invites', invite.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `account_invites/${invite.id}`);
  }
}

const BACKUP_CHUNK_SIZE = 200;

export async function createCloudBackup(
  actor: UserAccount,
  contacts: Contact[],
  name: string,
  kind: 'manual' | 'auto' = 'manual'
): Promise<BackupMetadata> {
  PermissionService.assertPermission(
    actor,
    'settings.backups',
    'إنشاء النسخ الاحتياطية مخصص للمدير الرئيسي فقط'
  );
  const id = generateSafeId('bak');
  const serialized = JSON.stringify(contacts);
  const chunks: Contact[][] = [];
  for (let i = 0; i < contacts.length; i += BACKUP_CHUNK_SIZE) {
    chunks.push(contacts.slice(i, i + BACKUP_CHUNK_SIZE));
  }
  const opCount = 1 + Math.max(1, chunks.length);
  if (opCount > 500) {
    throw new Error('حجم النسخة الاحتياطية يتجاوز الحد الأقصى للعملية الذرية الواحدة (500 عملية).');
  }
  const meta: BackupMetadata = {
    id,
    name: name.trim().slice(0, 200) || `نسخة احتياطية ${new Date().toLocaleDateString('ar-YE')}`,
    kind,
    contactCount: contacts.length,
    chunkCount: Math.max(1, chunks.length),
    sizeBytes: serialized.length,
    checksum: `cnt-${contacts.length}-${Date.now()}`,
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: Date.now(),
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'backups', id), { ...meta, createdAt: serverTimestamp() });
    if (chunks.length === 0) {
      batch.set(doc(db, 'backups', id, 'chunks', 'chunk_0'), { id: 'chunk_0', index: 0, contacts: [] });
    } else {
      chunks.forEach((slice, idx) => {
        const chunkId = `chunk_${idx}`;
        batch.set(doc(db, 'backups', id, 'chunks', chunkId), {
          id: chunkId,
          index: idx,
          contacts: slice,
        });
      });
    }
    await batch.commit();
    await appendAuditLog(actor, 'backup_create', `إنشاء نسخة احتياطية: ${meta.name}`, id, meta.name);
    return meta;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backups/${id}`);
  }
}

export async function fetchBackupsList(): Promise<BackupMetadata[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return { ...(data as unknown as BackupMetadata), id: d.id, createdAt: toMillis(data.createdAt) };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backups');
  }
}

export async function loadAndVerifyBackupContacts(
  backup: BackupMetadata
): Promise<{ valid: boolean; contacts: Contact[]; reason?: string }> {
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'backups', backup.id, 'chunks'), orderBy('index', 'asc'))
    );
    const chunks = chunksSnap.docs.map((d) => d.data() as BackupChunk);
    if (chunks.length !== backup.chunkCount) {
      return { valid: false, contacts: [], reason: 'عدد أجزاء النسخة الاحتياطية غير مكتمل' };
    }
    const allContacts = chunks.flatMap((ch) => ch.contacts || []);
    if (allContacts.length !== backup.contactCount) {
      return { valid: false, contacts: [], reason: 'عدد جهات الاتصال لا يطابق بيانات النسخة' };
    }
    return { valid: true, contacts: allContacts };
  } catch (err) {
    return { valid: false, contacts: [], reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function restoreContactsFromBackup(
  actor: UserAccount,
  backup: BackupMetadata,
  contactsToRestore: Contact[],
  _currentContacts: Contact[]
): Promise<void> {
  PermissionService.assertPermission(
    actor,
    'settings.backups',
    'استعادة النسخ الاحتياطية مخصصة للمدير الرئيسي فقط'
  );

  const dedupedById = new Map<string, Contact>();
  for (const raw of contactsToRestore) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('تحتوي النسخة الاحتياطية على سجل غير صالح.');
    }
    const cleanId = String(raw.id || '').trim();
    const cleanPhones = (Array.isArray(raw.phones) ? raw.phones : [])
      .map((p) => String(p ?? '').trim())
      .filter(Boolean);
    const cleanNormalizedPhones = (
      Array.isArray(raw.normalizedPhones) && raw.normalizedPhones.length > 0
        ? raw.normalizedPhones.map((p) => String(p ?? '').trim()).filter(Boolean)
        : cleanPhones.map((p) => normalizePhoneNumber(p) || p)
    );
    const cleanSocial = sanitizeSocialMap(raw.social);
    const cleanCustomFields = sanitizeCustomFields(raw.customFields);

    validateContactPayloadLengths({
      id: cleanId,
      name: raw.name,
      batchNumber: raw.batchNumber,
      country: raw.country,
      governorate: raw.governorate,
      district: raw.district,
      subDistrict: raw.subDistrict,
      village: raw.village,
      street: raw.street,
      block: raw.block,
      phones: cleanPhones,
      normalizedPhones: cleanNormalizedPhones,
      social: cleanSocial,
      customFields: cleanCustomFields,
    });

    const sanitized: Contact = {
      id: cleanId,
      name: String(raw.name || '').trim(),
      batchNumber: String(raw.batchNumber || '').trim(),
      country: String(raw.country || '').trim(),
      governorate: String(raw.governorate || '').trim(),
      district: String(raw.district || '').trim(),
      subDistrict: String(raw.subDistrict || '').trim(),
      village: String(raw.village || '').trim(),
      street: String(raw.street || '').trim(),
      ...(raw.block && String(raw.block).trim() ? { block: String(raw.block).trim() } : {}),
      ...(cleanSocial ? { social: cleanSocial } : {}),
      ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
      phones: cleanPhones,
      normalizedPhones: cleanNormalizedPhones,
      version: typeof raw.version === 'number' && raw.version >= 1 ? raw.version : 1,
      createdBy: String(raw.createdBy || actor.uid).slice(0, CONTACT_FIELD_LIMITS.id),
      updatedBy: actor.uid,
      createdAt:
        typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt > 0
          ? raw.createdAt
          : Date.now(),
      updatedAt: Date.now(),
    };
    dedupedById.set(cleanId, sanitized);
  }

  const normalizedList = Array.from(dedupedById.values());
  if (normalizedList.length === 0) {
    await appendAuditLog(
      actor,
      'backup_restore',
      `استعادة نسخة احتياطية فارغة: ${backup.name}`,
      backup.id,
      backup.name
    );
    return;
  }

  try {
    const existingSnap = await getDocs(query(collection(db, 'contacts'), limit(5000)));
    const existingServerMap = new Map<
      string,
      { createdBy: string; createdAt: Timestamp | null; version: number }
    >();
    for (const d of existingSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      let createdAtTs: Timestamp | null = null;
      if (data.createdAt instanceof Timestamp) {
        createdAtTs = data.createdAt;
      } else if (
        typeof data.createdAt === 'number' &&
        Number.isFinite(data.createdAt) &&
        data.createdAt > 0
      ) {
        createdAtTs = Timestamp.fromMillis(data.createdAt);
      }
      existingServerMap.set(d.id, {
        createdBy: typeof data.createdBy === 'string' ? data.createdBy : actor.uid,
        createdAt: createdAtTs,
        version: typeof data.version === 'number' && data.version >= 1 ? data.version : 1,
      });
    }

    const nowMs = Date.now();
    const cachedResultList: Contact[] = normalizedList.map((item) => {
      const srv = existingServerMap.get(item.id);
      const version = srv ? Math.max(srv.version + 1, item.version) : item.version;
      const createdAtMs = srv?.createdAt ? srv.createdAt.toMillis() : item.createdAt;
      return {
        ...item,
        version,
        createdBy: srv ? srv.createdBy : actor.uid,
        createdAt: createdAtMs,
        updatedAt: nowMs,
      };
    });

    // Use single atomic writeBatch for <= 499 items (500 op limit incl. meta/contacts)
    const BATCH_LIMIT = 499;
    let committedCount = 0;
    for (let i = 0; i < normalizedList.length; i += BATCH_LIMIT) {
      const slice = normalizedList.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const c of slice) {
        const srv = existingServerMap.get(c.id);
        const targetRef = doc(db, 'contacts', c.id);
        const baseFields = {
          id: c.id,
          name: c.name,
          batchNumber: c.batchNumber,
          country: c.country || '',
          governorate: c.governorate,
          district: c.district,
          subDistrict: c.subDistrict || '',
          village: c.village,
          street: c.street,
          ...(c.block ? { block: c.block } : {}),
          ...(c.social ? { social: c.social } : {}),
          ...(c.customFields && c.customFields.length > 0 ? { customFields: c.customFields } : {}),
          phones: c.phones,
          normalizedPhones: c.normalizedPhones,
          deleted: false,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        };
        if (srv) {
          batch.set(targetRef, {
            ...baseFields,
            version: Math.max(srv.version + 1, c.version),
            createdBy: srv.createdBy,
            createdAt: srv.createdAt ?? Timestamp.fromMillis(c.createdAt),
          });
        } else {
          batch.set(targetRef, {
            ...baseFields,
            version: Math.max(1, c.version),
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }
      }
      setMetaUpdateInBatch(batch, 'contacts', actor.uid);
      try {
        await batch.commit();
        committedCount += slice.length;
      } catch (batchErr) {
        if (committedCount > 0) {
          throw new Error(
            `فشلت استعادة الدفعة بعد حفظ ${committedCount} من أصل ${normalizedList.length} سجل؛ يرجى إعادة المحاولة: ${
              batchErr instanceof Error ? batchErr.message : String(batchErr)
            }`
          );
        }
        throw batchErr;
      }
    }

    await replaceAllCachedContacts(cachedResultList).catch(() => {});
    await setLastSyncAt('contacts', Date.now()).catch(() => {});
    await appendAuditLog(
      actor,
      'backup_restore',
      `استعادة نسخة احتياطية: ${backup.name} (${normalizedList.length} سجل)`,
      backup.id,
      backup.name
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes('فشلت استعادة الدفعة')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'contacts');
  }
}

export async function syncLatestBackupPointer(_actor: UserAccount): Promise<string | null> {
  const list = await fetchBackupsList().catch(() => []);
  return list[0]?.id ?? null;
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
  PermissionService.assertPermission(
    actor,
    'settings.backups',
    'حذف النسخ الاحتياطية مخصص للمدير الرئيسي فقط'
  );
  const list = await fetchBackupsList();
  const latestId = list[0]?.id ?? null;
  const toDelete = Array.from(new Set(backupIds.filter((id) => id && id !== latestId)));
  try {
    for (const id of toDelete) {
      const chunks = await getDocs(collection(db, 'backups', id, 'chunks'));
      const batch = writeBatch(db);
      chunks.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'backups', id));
      await batch.commit();
    }
    return {
      deletedCount: toDelete.length,
      keptLatestBackup: Boolean(latestId && backupIds.includes(latestId)),
      latestBackupId: latestId,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'backups');
  }
}

export async function fetchBackupScheduleSetting(): Promise<AppSetting | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'backup_schedule'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      id: 'backup_schedule',
      autoBackupEnabled: data.autoBackupEnabled === true,
      frequency: (data.frequency as AppSetting['frequency']) || 'weekly',
      retentionCount: typeof data.retentionCount === 'number' ? data.retentionCount : 5,
      ...(data.lastAutoBackupAt ? { lastAutoBackupAt: String(data.lastAutoBackupAt) } : {}),
      updatedBy: String(data.updatedBy || ''),
      updatedAt: toMillis(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function saveBackupScheduleSetting(
  actor: UserAccount,
  setting: Omit<AppSetting, 'id' | 'updatedBy' | 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'backup_schedule'), {
      id: 'backup_schedule',
      ...setting,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/backup_schedule');
  }
}

export async function revertAuditOperation(
  actor: UserAccount,
  log: AuditLog
): Promise<void> {
  if (!log.targetId || !log.beforeData) {
    throw new Error('لا تتوفر بيانات سابقة للتراجع عن هذه العملية.');
  }
  const snap = await getDoc(doc(db, 'contacts', log.targetId));
  const existing = snap.exists()
    ? mapDocToContact(snap.id, snap.data() as Record<string, unknown>)
    : null;
  await saveContactRecord(actor, { id: log.targetId, ...log.beforeData }, existing);
  await appendAuditLog(actor, 'revert', `التراجع عن العملية: ${log.details}`, log.targetId, log.targetName);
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
  const updated: Contact[] = [];
  for (const entry of entries) {
    const saved = await saveContactRecord(
      account,
      {
        id: entry.contact.id,
        name: entry.contact.name,
        batchNumber: entry.contact.batchNumber,
        country: entry.contact.country,
        governorate: entry.nextFields.governorate,
        district: entry.nextFields.district,
        subDistrict: entry.nextFields.subDistrict,
        village: entry.nextFields.village,
        street: entry.nextFields.street,
        block: entry.contact.block,
        social: entry.contact.social,
        customFields: entry.contact.customFields,
        phones: entry.contact.phones,
      },
      entry.contact
    );
    updated.push(saved);
  }
  await appendAuditLog(
    account,
    isRevert ? 'revert' : 'update',
    `${isRevert ? 'تراجع عن ' : ''}توحيد العناوين المكررة (${updated.length} سجل)`
  );
  return updated;
}

export interface ContactFindReplaceUpdateEntry {
  contact: Contact;
  patch: ContactPatchPayload;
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
  const updated: Contact[] = [];
  for (const { contact, patch } of entries) {
    const saved = await saveContactRecord(
      account,
      {
        id: contact.id,
        name: patch.name ?? contact.name,
        batchNumber: patch.batchNumber ?? contact.batchNumber,
        country: contact.country,
        governorate: patch.governorate ?? contact.governorate,
        district: patch.district ?? contact.district,
        subDistrict: patch.subDistrict ?? contact.subDistrict,
        village: patch.village ?? contact.village,
        street: patch.street ?? contact.street,
        block: patch.block ?? contact.block,
        social: patch.social ?? contact.social,
        customFields: patch.customFields ?? contact.customFields,
        phones: patch.phones ?? contact.phones,
      },
      contact
    );
    updated.push(saved);
  }
  await appendAuditLog(
    account,
    isRevert ? 'revert' : 'update',
    `${isRevert ? 'تراجع عن ' : ''}البحث والاستبدال (${updated.length} سجل)`
  );
  return updated;
}

export function subscribePermissionPoliciesForUser(
  account: UserAccount | null | undefined,
  onSync?: (docs: PermissionPolicyDoc[]) => void
): () => void {
  if (!account) {
    PermissionService.replaceAllPolicies([]);
    onSync?.([]);
    return () => {};
  }
  const q = query(collection(db, 'permission_policies'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const docs = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          targetType: (data.targetType as 'role' | 'user') || 'role',
          targetId: String(data.targetId || ''),
          allowedKeys: Array.isArray(data.allowedKeys)
            ? (data.allowedKeys as PermissionKey[])
            : [],
          updatedBy: String(data.updatedBy || ''),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      PermissionService.replaceAllPolicies(docs);
      onSync?.(docs);
    },
    () => {}
  );
}

export async function fetchAllPermissionPolicies(
  _actor: UserAccount
): Promise<PermissionPolicyDoc[]> {
  try {
    const snap = await getDocs(query(collection(db, 'permission_policies'), limit(200)));
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        targetType: (data.targetType as 'role' | 'user') || 'role',
        targetId: String(data.targetId || ''),
        allowedKeys: Array.isArray(data.allowedKeys) ? (data.allowedKeys as PermissionKey[]) : [],
        updatedBy: String(data.updatedBy || ''),
        updatedAt: toMillis(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'permission_policies');
  }
}

export async function savePermissionPolicy(
  actor: UserAccount,
  targetType: 'role' | 'user',
  targetId: string,
  allowedKeys: PermissionKey[]
): Promise<PermissionPolicyDoc> {
  const id = `${targetType}_${targetId}`;
  try {
    await setDoc(doc(db, 'permission_policies', id), {
      id,
      targetType,
      targetId,
      allowedKeys,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      targetType,
      targetId,
      allowedKeys,
      updatedBy: actor.uid,
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `permission_policies/${id}`);
  }
}

export async function resetPermissionPolicy(
  _actor: UserAccount,
  targetType: 'role' | 'user',
  targetId: string
): Promise<void> {
  const id = `${targetType}_${targetId}`;
  try {
    await deleteDoc(doc(db, 'permission_policies', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `permission_policies/${id}`);
  }
}

export async function fetchAppUpdateConfig(): Promise<AppUpdateConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'app_update'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      ...(data as unknown as AppUpdateConfig),
      id: 'app_update',
      releasedAt: toMillis(data.releasedAt),
      updatedAt: toMillis(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export function subscribeAppUpdateLive(
  onUpdate: (config: AppUpdateConfig | null) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'app_update'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      onUpdate({
        ...(data as unknown as AppUpdateConfig),
        id: 'app_update',
        releasedAt: toMillis(data.releasedAt),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) onError?.(err);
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
  const parsedUrl = parseAndNormalizeApkUrl(input.apkUrl);
  if (!parsedUrl.success || !parsedUrl.normalizedUrl) {
    throw new Error(parsedUrl.error || 'رابط التحديث غير صالح.');
  }
  if (!isValidSha256Hex(input.sha256)) {
    throw new Error('بصمة SHA-256 غير صالحة (يجب 64 خانة ست عشرية).');
  }
  const now = Date.now();
  const cfg: AppUpdateConfig = {
    id: 'app_update',
    versionName: input.versionName.trim().slice(0, 64),
    versionCode: input.versionCode,
    apkUrl: parsedUrl.normalizedUrl,
    source: parsedUrl.source,
    sha256: input.sha256.trim().toLowerCase(),
    changelog: input.changelog.trim().slice(0, 2000),
    releasedAt: now,
    updateType: input.updateType,
    minSupportedVersionCode: input.minSupportedVersionCode,
    isActive: input.isActive,
    updatedBy: actor.uid,
    updatedByName: actor.displayName.slice(0, 120),
    updatedAt: now,
  };
  try {
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'settings', 'app_update'), {
        ...cfg,
        releasedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await appendAuditLog(
      actor,
      'app_update_publish',
      `نشر تحديث التطبيق ${cfg.versionName} (${cfg.versionCode})`
    );
    return cfg;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/app_update');
  }
}

export async function deactivateAppUpdateConfig(
  actor: UserAccount,
  current: AppUpdateConfig
): Promise<AppUpdateConfig> {
  if (!canManageAppUpdates(actor.role, actor.active)) {
    throw new Error('تعطيل التحديث مقتصر على المدير الرئيسي فقط.');
  }
  try {
    await updateDoc(doc(db, 'settings', 'app_update'), {
      isActive: false,
      updatedBy: actor.uid,
      updatedByName: actor.displayName.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(
      actor,
      'app_update_deactivate',
      `تعطيل إشعار التحديث ${current.versionName}`
    );
    return {
      ...current,
      isActive: false,
      updatedBy: actor.uid,
      updatedByName: actor.displayName,
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'settings/app_update');
  }
}
