import type { ChangeRequest, UserAccount, UserNotification } from '../types/contact';
import {
  canReviewChangeRequests,
  type AuthSessionContext,
} from './changeRequestPolicy';

function normalizeTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Deduplicate change requests by document id, keeping the most recently updated entry.
 */
export function deduplicateChangeRequests(items: ChangeRequest[]): ChangeRequest[] {
  const byId = new Map<string, ChangeRequest>();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    const prevTime = Math.max(
      normalizeTimestamp(prev.updatedAt),
      normalizeTimestamp(prev.createdAt)
    );
    const nextTime = Math.max(
      normalizeTimestamp(item.updatedAt),
      normalizeTimestamp(item.createdAt)
    );
    if (nextTime >= prevTime) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => normalizeTimestamp(b.createdAt) - normalizeTimestamp(a.createdAt)
  );
}

/**
 * Return notifications strictly scoped to the given active account,
 * deduplicated by id and by (userId, requestId, decision) so duplicates never double-count.
 */
export function filterNotificationsForAccount(
  account: UserAccount | null | undefined,
  items: UserNotification[],
  authContext?: AuthSessionContext
): UserNotification[] {
  if (!account || !account.active || !account.uid) {
    return [];
  }
  if (authContext) {
    if (!authContext.isSignedIn || !authContext.uid || authContext.uid !== account.uid) {
      return [];
    }
  }

  // First pass: deduplicate strictly by document id
  const byId = new Map<string, UserNotification>();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    if (item.userId !== account.uid) continue;

    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    const prevCreated = normalizeTimestamp(prev.createdAt);
    const nextCreated = normalizeTimestamp(item.createdAt);
    if (
      nextCreated > prevCreated ||
      (nextCreated === prevCreated && Boolean(item.read) && !prev.read)
    ) {
      byId.set(item.id, item);
    }
  }

  // Second pass: deduplicate repeated review notifications for the exact same (userId, requestId, decision)
  const byLogicalKey = new Map<string, UserNotification>();
  for (const item of byId.values()) {
    const reqId = typeof item.requestId === 'string' ? item.requestId.trim() : '';
    const logicalKey = reqId
      ? `${item.userId}::${reqId}::${item.decision}`
      : `id::${item.id}`;
    const prev = byLogicalKey.get(logicalKey);
    if (!prev) {
      byLogicalKey.set(logicalKey, item);
      continue;
    }
    const prevCreated = normalizeTimestamp(prev.createdAt);
    const nextCreated = normalizeTimestamp(item.createdAt);
    if (prev.read && !item.read && prevCreated >= nextCreated) {
      // Preserve read status if an older/equal duplicate is still unread
      continue;
    }
    if (
      nextCreated > prevCreated ||
      (nextCreated === prevCreated && Boolean(item.read) && !prev.read)
    ) {
      byLogicalKey.set(logicalKey, item);
    }
  }

  return Array.from(byLogicalKey.values()).sort(
    (a, b) => normalizeTimestamp(b.createdAt) - normalizeTimestamp(a.createdAt)
  );
}

/**
 * Count pending change requests eligible for review by the given account.
 * Strictly returns 0 for guest, inactive accounts, regular users, and unauthorized sessions.
 */
export function countPendingReviewRequestsForAccount(
  account: UserAccount | null | undefined,
  requests: ChangeRequest[],
  authContext?: AuthSessionContext,
  explicitCanReview?: boolean
): number {
  if (explicitCanReview === false) return 0;
  if (!canReviewChangeRequests(account, authContext).allowed) return 0;
  const deduped = deduplicateChangeRequests(requests);
  let count = 0;
  for (const req of deduped) {
    if (req.status === 'pending') {
      count += 1;
    }
  }
  return count;
}

/**
 * Count unread personal notifications strictly belonging to the given active account.
 */
export function countUnreadNotificationsForAccount(
  account: UserAccount | null | undefined,
  items: UserNotification[],
  authContext?: AuthSessionContext
): number {
  const scoped = filterNotificationsForAccount(account, items, authContext);
  let count = 0;
  for (const item of scoped) {
    if (!item.read) {
      count += 1;
    }
  }
  return count;
}

export interface GearBadgeBreakdown {
  /** Pending change requests visible ONLY to authorized admin / super_admin. */
  pendingReviewRequestsCount: number;
  /** Unread personal notifications belonging ONLY to the current account. */
  unreadPersonalNotificationsCount: number;
  /** Total badge count shown on the Gear icon based on current permissions. */
  totalGearBadgeCount: number;
}

/**
 * Compute separate counters and the combined Gear icon badge count
 * strictly according to the current user's role, permissions, and account uid.
 */
export function computeGearBadgeBreakdown(params: {
  account: UserAccount | null | undefined;
  changeRequests: ChangeRequest[];
  notifications: UserNotification[];
  authContext?: AuthSessionContext;
  canReviewRequests?: boolean;
}): GearBadgeBreakdown {
  const { account, changeRequests, notifications, authContext, canReviewRequests } = params;
  if (!account || !account.active) {
    return {
      pendingReviewRequestsCount: 0,
      unreadPersonalNotificationsCount: 0,
      totalGearBadgeCount: 0,
    };
  }
  const pendingReviewRequestsCount = countPendingReviewRequestsForAccount(
    account,
    changeRequests,
    authContext,
    canReviewRequests
  );
  const unreadPersonalNotificationsCount = countUnreadNotificationsForAccount(
    account,
    notifications,
    authContext
  );
  return {
    pendingReviewRequestsCount,
    unreadPersonalNotificationsCount,
    totalGearBadgeCount: pendingReviewRequestsCount + unreadPersonalNotificationsCount,
  };
}
