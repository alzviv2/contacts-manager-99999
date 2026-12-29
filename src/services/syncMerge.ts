import type {
  Contact,
  DistrictEntry,
  GeoLocationNode,
  PendingMutation,
} from '../types/contact';

/**
 * Merges incoming cloud contacts with cached local contacts while strictly:
 * 1. Preserving any contact that still has an unsynced pending create/update mutation.
 * 2. Never replacing a newer confirmed local version/timestamp with an older stale snapshot.
 */
export function mergeContactsPreservingLocal(
  remoteContacts: Contact[],
  localContacts: Contact[],
  pendingMutations: PendingMutation[]
): Contact[] {
  const pendingContactIds = new Set(
    pendingMutations
      .filter((m) => m.type === 'create' || m.type === 'update')
      .map((m) => m.targetId)
  );

  const localById = new Map<string, Contact>();
  for (const c of localContacts) {
    localById.set(c.id, c);
  }

  const remoteById = new Map<string, Contact>();
  const merged: Contact[] = [];

  for (const remote of remoteContacts) {
    remoteById.set(remote.id, remote);
    const local = localById.get(remote.id);

    if (local && pendingContactIds.has(remote.id)) {
      merged.push(local);
      continue;
    }

    if (
      local &&
      (local.version > remote.version ||
        (local.version === remote.version && local.updatedAt > remote.updatedAt))
    ) {
      merged.push(local);
      continue;
    }

    merged.push(remote);
  }

  // Keep locally created contacts that are still queued offline and not yet on server
  for (const pid of pendingContactIds) {
    if (!remoteById.has(pid)) {
      const local = localById.get(pid);
      if (local) {
        merged.push(local);
      }
    }
  }

  return merged;
}

export function mergeGeoLocationsPreservingLocal(
  remoteNodes: GeoLocationNode[],
  localNodes: GeoLocationNode[],
  pendingMutations: PendingMutation[]
): GeoLocationNode[] {
  const pendingGeoIds = new Set(
    pendingMutations.filter((m) => m.type === 'geo_upsert').map((m) => m.targetId)
  );

  const localById = new Map<string, GeoLocationNode>();
  for (const n of localNodes) {
    localById.set(n.id, n);
  }

  const remoteIds = new Set<string>();
  const merged: GeoLocationNode[] = [];

  for (const remote of remoteNodes) {
    remoteIds.add(remote.id);
    const local = localById.get(remote.id);
    if (local && pendingGeoIds.has(remote.id)) {
      merged.push(local);
      continue;
    }
    merged.push(remote);
  }

  for (const pid of pendingGeoIds) {
    if (!remoteIds.has(pid)) {
      const local = localById.get(pid);
      if (local) merged.push(local);
    }
  }

  return merged;
}

export function mergeDistrictsPreservingLocal(
  remoteDistricts: DistrictEntry[],
  localDistricts: DistrictEntry[],
  pendingMutations: PendingMutation[]
): DistrictEntry[] {
  const pendingIds = new Set(
    pendingMutations.filter((m) => m.type === 'district_create').map((m) => m.targetId)
  );

  const localById = new Map<string, DistrictEntry>();
  for (const d of localDistricts) {
    localById.set(d.id, d);
  }

  const remoteIds = new Set<string>();
  const merged: DistrictEntry[] = [];

  for (const remote of remoteDistricts) {
    remoteIds.add(remote.id);
    const local = localById.get(remote.id);
    if (local && (pendingIds.has(remote.id) || local.updatedAt > remote.updatedAt)) {
      merged.push(local);
      continue;
    }
    merged.push(remote);
  }

  for (const pid of pendingIds) {
    if (!remoteIds.has(pid)) {
      const local = localById.get(pid);
      if (local) merged.push(local);
    }
  }

  return merged;
}

interface TimestampedSoftDeletable {
  id: string;
  updatedAt: number;
  deleted?: boolean;
}

/**
 * Merges snapshot or delta records into local records:
 * - Newer updatedAt wins (ties keep local to avoid unnecessary churn).
 * - Never deletes local records that are absent from the incoming list.
 * - Respects deleted: true records when their updatedAt is >= local updatedAt.
 * - Always preserves local records that have unsynced pending mutations.
 */
export function mergeTimestampedRecords<T extends TimestampedSoftDeletable>(
  incoming: T[],
  local: T[],
  pendingTargetIds: Set<string> = new Set()
): T[] {
  const byId = new Map<string, T>();
  for (const item of local) {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  }

  for (const remote of incoming) {
    if (!remote || !remote.id) continue;
    const existing = byId.get(remote.id);
    if (!existing) {
      byId.set(remote.id, remote);
      continue;
    }
    if (pendingTargetIds.has(remote.id)) {
      continue;
    }
    const existingTs = Number(existing.updatedAt) || 0;
    const remoteTs = Number(remote.updatedAt) || 0;
    if (remoteTs > existingTs) {
      byId.set(remote.id, remote);
    } else if (remoteTs === existingTs && remote.deleted === true && existing.deleted !== true) {
      byId.set(remote.id, remote);
    }
  }

  return Array.from(byId.values());
}

/**
 * Filters out soft-deleted records so the active UI list never displays them,
 * while keeping them stored locally in SQLite so sync/tombstones work cleanly.
 */
export function filterActiveRecords<T extends { deleted?: boolean }>(records: T[]): T[] {
  return records.filter((r) => r.deleted !== true);
}

/**
 * Computes the safe incremental query cursor timestamp with a 5-second overlap window
 * to guard against minor clock skew between devices and server timestamps.
 */
export function computeDeltaCursorMillis(lastSyncAt: number, overlapMs = 5000): number {
  const safe = Number.isFinite(lastSyncAt) && lastSyncAt > 0 ? lastSyncAt : 0;
  return safe > overlapMs ? safe - overlapMs : 0;
}

export const CONTACT_FIELD_LIMITS = {
  id: 128,
  name: 200,
  batchNumber: 64,
  country: 100,
  governorate: 100,
  district: 120,
  subDistrict: 120,
  village: 120,
  street: 240,
  block: 120,
  phonesMax: 20,
  phoneLen: 64,
  customFieldsMax: 50,
  customFieldLabel: 120,
  customFieldValue: 500,
  socialEmail: 254,
  socialWhatsapp: 120,
  socialFacebook: 240,
  socialInstagram: 240,
} as const;

export function validateContactPayloadLengths(input: {
  id?: string;
  name?: unknown;
  batchNumber?: unknown;
  country?: unknown;
  governorate?: unknown;
  district?: unknown;
  subDistrict?: unknown;
  village?: unknown;
  street?: unknown;
  block?: unknown;
  phones?: unknown;
  normalizedPhones?: unknown;
  social?: unknown;
  customFields?: unknown;
}): void {
  if (input.id !== undefined) {
    const cleanId = String(input.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
      throw new Error('معرّف جهة الاتصال غير صالح أو يتجاوز 128 حرفاً.');
    }
  }

  const name = String(input.name ?? '').trim();
  if (!name) {
    throw new Error('اسم جهة الاتصال مطلوب ولا يمكن أن يكون فارغاً.');
  }
  if (name.length > CONTACT_FIELD_LIMITS.name) {
    throw new Error(`اسم جهة الاتصال يتجاوز الحد الأقصى المسموح (${CONTACT_FIELD_LIMITS.name} حرف).`);
  }

  const textChecks: Array<{ key: keyof typeof input; label: string; max: number }> = [
    { key: 'batchNumber', label: 'رقم الدفعة', max: CONTACT_FIELD_LIMITS.batchNumber },
    { key: 'country', label: 'الدولة', max: CONTACT_FIELD_LIMITS.country },
    { key: 'governorate', label: 'المحافظة', max: CONTACT_FIELD_LIMITS.governorate },
    { key: 'district', label: 'المديرية', max: CONTACT_FIELD_LIMITS.district },
    { key: 'subDistrict', label: 'العزلة', max: CONTACT_FIELD_LIMITS.subDistrict },
    { key: 'village', label: 'القرية/المنطقة', max: CONTACT_FIELD_LIMITS.village },
    { key: 'street', label: 'الشارع/المعلم', max: CONTACT_FIELD_LIMITS.street },
    { key: 'block', label: 'المربع/الحارة', max: CONTACT_FIELD_LIMITS.block },
  ];

  for (const check of textChecks) {
    const val = input[check.key];
    if (val === undefined || val === null) continue;
    const str = String(val).trim();
    if (str.length > check.max) {
      throw new Error(`حقل "${check.label}" يتجاوز الحد الأقصى المسموح (${check.max} حرف).`);
    }
  }

  if (input.phones !== undefined) {
    if (!Array.isArray(input.phones)) {
      throw new Error('صيغة قائمة أرقام الهاتف غير صالحة.');
    }
    if (input.phones.length > CONTACT_FIELD_LIMITS.phonesMax) {
      throw new Error(`عدد أرقام الهاتف يتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.phonesMax} رقماً).`);
    }
    for (const p of input.phones) {
      if (String(p ?? '').trim().length > CONTACT_FIELD_LIMITS.phoneLen) {
        throw new Error(`أحد أرقام الهاتف يتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.phoneLen} حرفاً).`);
      }
    }
  }

  if (input.normalizedPhones !== undefined) {
    if (!Array.isArray(input.normalizedPhones)) {
      throw new Error('صيغة قائمة الأرقام المطبّعة غير صالحة.');
    }
    if (input.normalizedPhones.length > CONTACT_FIELD_LIMITS.phonesMax) {
      throw new Error(`عدد الأرقام المطبّعة يتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.phonesMax} رقماً).`);
    }
  }

  if (input.social !== undefined && input.social !== null) {
    if (typeof input.social !== 'object' || Array.isArray(input.social)) {
      throw new Error('صيغة روابط التواصل غير صالحة.');
    }
    const soc = input.social as Record<string, unknown>;
    const socChecks: Array<[string, string, number]> = [
      ['email', 'البريد الإلكتروني', CONTACT_FIELD_LIMITS.socialEmail],
      ['whatsapp', 'واتساب', CONTACT_FIELD_LIMITS.socialWhatsapp],
      ['facebook', 'فيسبوك', CONTACT_FIELD_LIMITS.socialFacebook],
      ['instagram', 'إنستغرام', CONTACT_FIELD_LIMITS.socialInstagram],
    ];
    for (const [k, label, max] of socChecks) {
      if (soc[k] !== undefined && soc[k] !== null && String(soc[k]).trim().length > max) {
        throw new Error(`رابط "${label}" يتجاوز الحد الأقصى (${max} حرف).`);
      }
    }
  }

  if (input.customFields !== undefined && input.customFields !== null) {
    if (!Array.isArray(input.customFields)) {
      throw new Error('صيغة الحقول المخصصة غير صالحة.');
    }
    if (input.customFields.length > CONTACT_FIELD_LIMITS.customFieldsMax) {
      throw new Error(`عدد الحقول المخصصة يتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.customFieldsMax} حقلاً).`);
    }
    for (const item of input.customFields) {
      if (!item || typeof item !== 'object') {
        throw new Error('أحد الحقول المخصصة غير صالح.');
      }
      const cf = item as Record<string, unknown>;
      const label = String(cf.label ?? '').trim();
      const value = String(cf.value ?? '').trim();
      if (label.length > CONTACT_FIELD_LIMITS.customFieldLabel) {
        throw new Error(`عنوان الحقل المخصص يتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.customFieldLabel} حرف).`);
      }
      if (value.length > CONTACT_FIELD_LIMITS.customFieldValue) {
        throw new Error(`قيمة الحقل المخصص تتجاوز الحد الأقصى (${CONTACT_FIELD_LIMITS.customFieldValue} حرف).`);
      }
    }
  }
}


