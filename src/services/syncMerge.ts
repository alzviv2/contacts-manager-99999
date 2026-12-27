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

