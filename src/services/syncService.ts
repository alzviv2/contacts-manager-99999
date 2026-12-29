import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type {
  Contact,
  ContactCustomField,
  ContactSocialLinks,
  PendingMutation,
  UserAccount,
} from '../types/contact';
import {
  getPendingMutations,
  logTechnicalErrorSilently,
  putCachedContact,
  removePendingMutation,
  updatePendingMutation,
} from './offlineDb';
import { CONTACT_FIELD_LIMITS, validateContactPayloadLengths } from './syncMerge';

export const MAX_RETRY_ATTEMPTS = 8;
const RETRY_BASE_DELAY_MS = 5000;
const RETRY_MAX_DELAY_MS = 5 * 60 * 1000;
const ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000;

export function computeRetryDelayMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const scaled = RETRY_BASE_DELAY_MS * Math.pow(3, safeAttempt);
  return Math.min(scaled, RETRY_MAX_DELAY_MS);
}

let isFlushing = false;
let cachedAccountInfo: { uid: string; account: UserAccount; fetchedAt: number } | null = null;

export function generateSafeId(prefix = 'c'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

async function reverifyActiveAccount(uid: string): Promise<UserAccount | null> {
  const now = Date.now();
  if (
    cachedAccountInfo &&
    cachedAccountInfo.uid === uid &&
    now - cachedAccountInfo.fetchedAt < ACCOUNT_CACHE_TTL_MS
  ) {
    return cachedAccountInfo.account;
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists()) return null;
  const data = userSnap.data() as Record<string, unknown>;
  if (data.active !== true) return null;
  const storedRole = data.role as UserAccount['role'];
  if (
    storedRole !== 'user' &&
    storedRole !== 'admin' &&
    storedRole !== 'super_admin'
  ) {
    return null;
  }
  const account: UserAccount = {
    uid,
    email: String(data.email || ''),
    displayName: String(data.displayName || ''),
    role: storedRole,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  cachedAccountInfo = { uid, account, fetchedAt: now };
  return account;
}

function mergePhonesPreservingOrder(existing: string[], incoming: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const p of [...existing, ...incoming]) {
    const trimmed = p.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result.slice(0, CONTACT_FIELD_LIMITS.phonesMax);
}

function toMillisSafe(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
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

function cleanSocialMapStrict(raw: unknown): ContactSocialLinks | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const cleaned: ContactSocialLinks = {};
  if (typeof obj.email === 'string' && obj.email.trim()) cleaned.email = obj.email.trim();
  if (typeof obj.whatsapp === 'string' && obj.whatsapp.trim()) cleaned.whatsapp = obj.whatsapp.trim();
  if (typeof obj.facebook === 'string' && obj.facebook.trim()) cleaned.facebook = obj.facebook.trim();
  if (typeof obj.instagram === 'string' && obj.instagram.trim()) cleaned.instagram = obj.instagram.trim();
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function cleanCustomFieldsStrict(raw: unknown): ContactCustomField[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: ContactCustomField[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const label = String(obj.label ?? '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push({ label, value: String(obj.value ?? '').trim() });
  }
  return cleaned;
}

export async function applyMutationToFirestore(
  mutation: PendingMutation,
  account: UserAccount
): Promise<void> {
  if (!account.active || (account.role !== 'admin' && account.role !== 'super_admin')) return;

  if (mutation.type === 'district_create') {
    const ref = doc(db, 'districts', mutation.targetId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const distCountry = String(mutation.payload.country ?? '').trim();
      const governorate = String(mutation.payload.governorate ?? '').trim();
      const name = String(mutation.payload.name ?? '').trim();
      if (!name) {
        throw new Error('اسم المنطقة مطلوب ولا يمكن أن يكون فارغاً.');
      }
      if (name.length > CONTACT_FIELD_LIMITS.district) {
        throw new Error(`اسم المنطقة يتجاوز الحد الأقصى المسموح (${CONTACT_FIELD_LIMITS.district} حرف).`);
      }
      if (governorate.length > CONTACT_FIELD_LIMITS.governorate) {
        throw new Error(`اسم المحافظة يتجاوز الحد الأقصى المسموح (${CONTACT_FIELD_LIMITS.governorate} حرف).`);
      }
      if (distCountry.length > CONTACT_FIELD_LIMITS.country) {
        throw new Error(`اسم الدولة يتجاوز الحد الأقصى المسموح (${CONTACT_FIELD_LIMITS.country} حرف).`);
      }
      const entryType = mutation.payload.entryType === 'governorate' ? 'governorate' : 'district';
      const batch = writeBatch(db);
      batch.set(ref, {
        id: mutation.targetId,
        ...(distCountry ? { country: distCountry } : {}),
        governorate,
        name,
        entryType,
        createdBy: account.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        deleted: false,
      });
      batch.set(
        doc(db, 'meta', 'geo'),
        { updatedAt: serverTimestamp(), updatedBy: account.uid },
        { merge: true }
      );
      await batch.commit();
    }
    return;
  }

  const ref = doc(db, 'contacts', mutation.targetId);
  const existingSnap = await getDoc(ref);

  if (mutation.type === 'create' && !existingSnap.exists()) {
    const p = mutation.payload as Partial<Contact>;
    validateContactPayloadLengths({
      id: mutation.targetId,
      name: p.name,
      batchNumber: p.batchNumber,
      country: p.country,
      governorate: p.governorate,
      district: p.district,
      subDistrict: p.subDistrict,
      village: p.village,
      street: p.street,
      block: p.block,
      phones: p.phones,
      normalizedPhones: p.normalizedPhones,
      social: p.social,
      customFields: p.customFields,
    });
    const cleanSocial = cleanSocialMapStrict(p.social);
    const cleanCustomFields = cleanCustomFieldsStrict(p.customFields);
    const batch = writeBatch(db);
    batch.set(ref, {
      id: mutation.targetId,
      name: String(p.name || '').trim(),
      batchNumber: String(p.batchNumber || '').trim(),
      country: String(p.country || '').trim(),
      governorate: String(p.governorate || '').trim(),
      district: String(p.district || '').trim(),
      subDistrict: String(p.subDistrict || '').trim(),
      village: String(p.village || '').trim(),
      street: String(p.street || '').trim(),
      block: String(p.block || '').trim(),
      ...(cleanSocial ? { social: cleanSocial } : {}),
      ...(cleanCustomFields.length > 0 ? { customFields: cleanCustomFields } : {}),
      phones: Array.isArray(p.phones) ? p.phones.map((ph) => String(ph).trim()) : [],
      normalizedPhones: Array.isArray(p.normalizedPhones)
        ? p.normalizedPhones.map((ph) => String(ph).trim())
        : [],
      version: 1,
      createdBy: account.uid,
      updatedBy: account.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      deleted: p.deleted === true,
    });
    batch.set(
      doc(db, 'meta', 'contacts'),
      { updatedAt: serverTimestamp(), updatedBy: account.uid },
      { merge: true }
    );
    await batch.commit();
    return;
  }

  if (existingSnap.exists()) {
    const serverData = existingSnap.data() as Record<string, unknown>;
    const serverVersion = typeof serverData.version === 'number' ? serverData.version : 1;
    const p = mutation.payload as Partial<Contact>;
    const resolvedName = String(p.name ?? serverData.name ?? '').trim();
    const resolvedBatchNumber = String(p.batchNumber ?? serverData.batchNumber ?? '').trim();
    const resolvedCountry = String(p.country ?? serverData.country ?? '').trim();
    const resolvedGovernorate = String(p.governorate ?? serverData.governorate ?? '').trim();
    const resolvedDistrict = String(p.district ?? serverData.district ?? '').trim();
    const resolvedSubDistrict = String(p.subDistrict ?? serverData.subDistrict ?? '').trim();
    const resolvedVillage = String(p.village ?? serverData.village ?? '').trim();
    const resolvedStreet = String(p.street ?? serverData.street ?? '').trim();
    const resolvedBlock = String(p.block ?? serverData.block ?? '').trim();

    validateContactPayloadLengths({
      id: mutation.targetId,
      name: resolvedName,
      batchNumber: resolvedBatchNumber,
      country: resolvedCountry,
      governorate: resolvedGovernorate,
      district: resolvedDistrict,
      subDistrict: resolvedSubDistrict,
      village: resolvedVillage,
      street: resolvedStreet,
      block: resolvedBlock,
      phones: p.phones,
      normalizedPhones: p.normalizedPhones,
      social: p.social,
      customFields: p.customFields,
    });

    const isConflict = serverVersion > mutation.baseVersion;
    const mergedPhones = isConflict
      ? mergePhonesPreservingOrder(
          Array.isArray(serverData.phones) ? (serverData.phones as string[]) : [],
          Array.isArray(p.phones) ? p.phones : []
        )
      : Array.isArray(p.phones)
      ? p.phones.map((ph) => String(ph).trim())
      : Array.isArray(serverData.phones)
      ? (serverData.phones as string[])
      : [];
    const mergedNormalized = isConflict
      ? mergePhonesPreservingOrder(
          Array.isArray(serverData.normalizedPhones)
            ? (serverData.normalizedPhones as string[])
            : [],
          Array.isArray(p.normalizedPhones) ? p.normalizedPhones : []
        )
      : Array.isArray(p.normalizedPhones)
      ? p.normalizedPhones.map((ph) => String(ph).trim())
      : Array.isArray(serverData.normalizedPhones)
      ? (serverData.normalizedPhones as string[])
      : [];

    const hasIncomingSocial = p.social !== undefined;
    const nextSocial = hasIncomingSocial
      ? cleanSocialMapStrict(p.social)
      : cleanSocialMapStrict(serverData.social);
    const hasIncomingCustomFields = p.customFields !== undefined;
    const nextCustomFields = hasIncomingCustomFields
      ? cleanCustomFieldsStrict(p.customFields)
      : cleanCustomFieldsStrict(serverData.customFields);

    const nextVersion = serverVersion + 1;
    const batch = writeBatch(db);
    batch.update(ref, {
      name: resolvedName,
      batchNumber: resolvedBatchNumber,
      country: resolvedCountry,
      governorate: resolvedGovernorate,
      district: resolvedDistrict,
      subDistrict: resolvedSubDistrict,
      village: resolvedVillage,
      street: resolvedStreet,
      block: resolvedBlock,
      ...(hasIncomingSocial
        ? { social: nextSocial ?? deleteField() }
        : nextSocial
        ? { social: nextSocial }
        : {}),
      ...(hasIncomingCustomFields
        ? { customFields: nextCustomFields.length > 0 ? nextCustomFields : deleteField() }
        : nextCustomFields.length > 0
        ? { customFields: nextCustomFields }
        : {}),
      phones: mergedPhones,
      normalizedPhones: mergedNormalized,
      updatedBy: account.uid,
      updatedAt: serverTimestamp(),
      version: nextVersion,
      ...(typeof p.deleted === 'boolean' ? { deleted: p.deleted } : {}),
    });
    batch.set(
      doc(db, 'meta', 'contacts'),
      { updatedAt: serverTimestamp(), updatedBy: account.uid },
      { merge: true }
    );
    await batch.commit();

    const nowMs = Date.now();
    await putCachedContact({
      id: mutation.targetId,
      name: resolvedName,
      batchNumber: resolvedBatchNumber,
      country: resolvedCountry,
      governorate: resolvedGovernorate,
      district: resolvedDistrict,
      subDistrict: resolvedSubDistrict,
      village: resolvedVillage,
      street: resolvedStreet,
      block: resolvedBlock,
      ...(nextSocial ? { social: nextSocial } : {}),
      ...(nextCustomFields.length > 0 ? { customFields: nextCustomFields } : {}),
      phones: mergedPhones,
      normalizedPhones: mergedNormalized,
      version: nextVersion,
      createdBy: String(serverData.createdBy || account.uid),
      updatedBy: account.uid,
      createdAt: toMillisSafe(serverData.createdAt),
      updatedAt: nowMs,
      ...(typeof p.deleted === 'boolean'
        ? { deleted: p.deleted }
        : serverData.deleted === true
        ? { deleted: true }
        : {}),
    });
  }
}

let retryTimeoutId: ReturnType<typeof setTimeout> | null = null;
let currentBackoffStep = 0;
let syncListenersRegistered = false;

function scheduleNextRetry(delayMs: number): void {
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }
  if (!syncListenersRegistered) return;
  retryTimeoutId = setTimeout(() => {
    retryTimeoutId = null;
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void flushPendingMutationsSilently();
    }
  }, delayMs);
}

async function flushPendingMutationsSilently(): Promise<void> {
  if (isFlushing) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const user = auth.currentUser;
  if (!user) return;

  isFlushing = true;
  let hadFailure = false;
  let hasRemainingRetryable = false;

  try {
    const pending = await getPendingMutations();
    const retryable = pending.filter((item) => item.retryCount < MAX_RETRY_ATTEMPTS);
    if (retryable.length === 0) {
      currentBackoffStep = 0;
      return;
    }

    const account = await reverifyActiveAccount(user.uid);
    if (!account || !account.active) return;

    for (const item of retryable) {
      try {
        await applyMutationToFirestore(item, account);
        await removePendingMutation(item.id);
      } catch (err) {
        hadFailure = true;
        const nextRetryCount = item.retryCount + 1;
        await logTechnicalErrorSilently(`sync_mutation_${item.id}`, err);
        await updatePendingMutation({
          ...item,
          retryCount: nextRetryCount,
        });
        if (nextRetryCount < MAX_RETRY_ATTEMPTS) {
          hasRemainingRetryable = true;
        }
      }
    }

    if (hadFailure && hasRemainingRetryable) {
      const delay = computeRetryDelayMs(currentBackoffStep);
      currentBackoffStep = Math.min(currentBackoffStep + 1, MAX_RETRY_ATTEMPTS);
      scheduleNextRetry(delay);
    } else if (!hadFailure) {
      currentBackoffStep = 0;
    }
  } catch (err) {
    await logTechnicalErrorSilently('flush_pending_mutations', err);
    const delay = computeRetryDelayMs(currentBackoffStep);
    currentBackoffStep = Math.min(currentBackoffStep + 1, MAX_RETRY_ATTEMPTS);
    scheduleNextRetry(delay);
  } finally {
    isFlushing = false;
  }
}

export function startSilentBackgroundSync(): () => void {
  if (syncListenersRegistered) return () => {};
  syncListenersRegistered = true;

  const handleOnline = () => {
    currentBackoffStep = 0;
    if (retryTimeoutId) {
      clearTimeout(retryTimeoutId);
      retryTimeoutId = null;
    }
    void flushPendingMutationsSilently();
  };

  window.addEventListener('online', handleOnline);
  if (navigator.onLine) {
    void flushPendingMutationsSilently();
  }

  return () => {
    window.removeEventListener('online', handleOnline);
    if (retryTimeoutId) {
      clearTimeout(retryTimeoutId);
      retryTimeoutId = null;
    }
    syncListenersRegistered = false;
  };
}
