import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { Contact, PendingMutation, UserAccount } from '../types/contact';
import {
  getPendingMutations,
  logTechnicalErrorSilently,
  putCachedContact,
  removePendingMutation,
  updatePendingMutation,
} from './offlineDb';

export const MAX_RETRY_ATTEMPTS = 8;
const RETRY_BASE_DELAY_MS = 5000;
const RETRY_MAX_DELAY_MS = 5 * 60 * 1000; // 5 minutes
const ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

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

async function reverifyActiveAccount(uid: string, _email: string | null): Promise<UserAccount | null> {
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
  return result.slice(0, 20);
}

async function applyMutationToFirestore(
  mutation: PendingMutation,
  account: UserAccount
): Promise<void> {
  if (account.role === 'user') {
    // Regular users cannot directly mutate master collections per Firestore security rules
    return;
  }

  if (mutation.type === 'district_create') {
    const ref = doc(db, 'districts', mutation.targetId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const distCountry = String(mutation.payload.country || '').trim().slice(0, 100);
      const entryType = mutation.payload.entryType === 'governorate' ? 'governorate' : 'district';
      const batch = writeBatch(db);
      batch.set(ref, {
        id: mutation.targetId,
        ...(distCountry ? { country: distCountry } : {}),
        governorate: String(mutation.payload.governorate || '').slice(0, 100),
        name: String(mutation.payload.name || '').slice(0, 120),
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
    const customFields = Array.isArray(p.customFields)
      ? p.customFields
          .filter((cf) => cf && typeof cf.label === 'string' && cf.label.trim())
          .map((cf) => ({ label: cf.label.trim().slice(0, 120), value: String(cf.value ?? '').trim().slice(0, 500) }))
          .slice(0, 50)
      : [];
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
      ...(p.social ? { social: p.social } : {}),
      ...(customFields.length > 0 ? { customFields } : {}),
      phones: Array.isArray(p.phones) ? p.phones.slice(0, 20) : [],
      normalizedPhones: Array.isArray(p.normalizedPhones) ? p.normalizedPhones.slice(0, 20) : [],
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

    const isConflict = serverVersion > mutation.baseVersion;
    const mergedPhones = isConflict
      ? mergePhonesPreservingOrder(
          Array.isArray(serverData.phones) ? (serverData.phones as string[]) : [],
          Array.isArray(p.phones) ? p.phones : []
        )
      : Array.isArray(p.phones)
      ? p.phones.slice(0, 20)
      : [];

    const mergedNormalized = isConflict
      ? mergePhonesPreservingOrder(
          Array.isArray(serverData.normalizedPhones)
            ? (serverData.normalizedPhones as string[])
            : [],
          Array.isArray(p.normalizedPhones) ? p.normalizedPhones : []
        )
      : Array.isArray(p.normalizedPhones)
      ? p.normalizedPhones.slice(0, 20)
      : [];

    const nextVersion = serverVersion + 1;
    const nextCountry = (p.country ?? String(serverData.country || '')).trim();
    const nextBlock = (p.block ?? String(serverData.block || '')).trim();
    const nextSocial = p.social ?? (serverData.social as Contact['social'] | undefined);
    const rawCustom = p.customFields !== undefined
      ? p.customFields
      : Array.isArray(serverData.customFields)
      ? (serverData.customFields as Contact['customFields'])
      : [];
    const nextCustomFields = (rawCustom || [])
      .filter((cf) => cf && typeof cf.label === 'string' && cf.label.trim())
      .map((cf) => ({ label: cf.label.trim().slice(0, 120), value: String(cf.value ?? '').trim().slice(0, 500) }))
      .slice(0, 50);

    const batch = writeBatch(db);
    batch.update(ref, {
      name: (p.name ?? String(serverData.name || '')).trim() || String(serverData.name || ''),
      batchNumber: (p.batchNumber ?? String(serverData.batchNumber || '')).trim(),
      country: nextCountry,
      governorate: (p.governorate ?? String(serverData.governorate || '')).trim(),
      district: (p.district ?? String(serverData.district || '')).trim(),
      subDistrict: (p.subDistrict ?? String(serverData.subDistrict || '')).trim(),
      village: (p.village ?? String(serverData.village || '')).trim(),
      street: (p.street ?? String(serverData.street || '')).trim(),
      block: nextBlock,
      ...(nextSocial ? { social: nextSocial } : {}),
      customFields: nextCustomFields,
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

    await putCachedContact({
      id: mutation.targetId,
      name: (p.name ?? String(serverData.name || '')).trim() || String(serverData.name || ''),
      batchNumber: (p.batchNumber ?? String(serverData.batchNumber || '')).trim(),
      country: nextCountry,
      governorate: (p.governorate ?? String(serverData.governorate || '')).trim(),
      district: (p.district ?? String(serverData.district || '')).trim(),
      subDistrict: (p.subDistrict ?? String(serverData.subDistrict || '')).trim(),
      village: (p.village ?? String(serverData.village || '')).trim(),
      street: (p.street ?? String(serverData.street || '')).trim(),
      block: nextBlock,
      ...(nextSocial ? { social: nextSocial } : {}),
      ...(nextCustomFields.length > 0 ? { customFields: nextCustomFields } : {}),
      phones: mergedPhones,
      normalizedPhones: mergedNormalized,
      version: nextVersion,
      createdBy: String(serverData.createdBy || account.uid),
      updatedBy: account.uid,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...(typeof p.deleted === 'boolean' ? { deleted: p.deleted } : {}),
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

    const account = await reverifyActiveAccount(user.uid, user.email);
    if (!account || !account.active) {
      return;
    }

    for (const item of retryable) {
      try {
        await applyMutationToFirestore(item, account);
        // Remove local queue entry ONLY after confirmed cloud write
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
  if (syncListenersRegistered) {
    return () => {};
  }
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

  // Trigger initial check silently without fixed polling loop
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
