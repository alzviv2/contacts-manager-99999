import type { UserAccount, UserRole } from '../types/contact';
import {
  getAssignablePermissionsForTargetRole,
  PermissionService,
  type PermissionKey,
} from './permissionService';

export interface RoleDropdownOption {
  value: UserRole;
  label: string;
}

export interface RolePolicyDropdownOption {
  value: 'role:user' | 'role:admin';
  label: string;
}

export const ACCOUNT_ROLE_LABELS: Record<UserRole, string> = {
  user: 'مستخدم عادي',
  admin: 'مشرف',
  super_admin: 'مدير رئيسي',
};

export function getAccountRoleDropdownOptions(): RoleDropdownOption[] {
  return [
    { value: 'user', label: ACCOUNT_ROLE_LABELS.user },
    { value: 'admin', label: ACCOUNT_ROLE_LABELS.admin },
    { value: 'super_admin', label: ACCOUNT_ROLE_LABELS.super_admin },
  ];
}

export function getRolePolicyDropdownOptions(): RolePolicyDropdownOption[] {
  return [
    { value: 'role:user', label: 'دور: مستخدم عادي' },
    { value: 'role:admin', label: 'دور: مشرف' },
  ];
}

export interface ScopedAccountPermissionsSnapshot {
  account: UserAccount;
  effectiveRoleForPermissions: 'user' | 'admin';
  isSuperAdmin: boolean;
  hasCustomPolicy: boolean;
  allowedKeys: PermissionKey[];
  assignableKeys: PermissionKey[];
}

export function buildScopedAccountPermissionsSnapshot(
  users: UserAccount[],
  targetUid: string | null | undefined
): ScopedAccountPermissionsSnapshot | null {
  if (!targetUid) return null;
  const targetUser = users.find((u) => u.uid === targetUid);
  if (!targetUser) return null;

  const isSuperAdmin = targetUser.role === 'super_admin';
  const effectiveRoleForPermissions: 'user' | 'admin' =
    targetUser.role === 'admin' ? 'admin' : 'user';
  const assignableKeys = isSuperAdmin
    ? []
    : getAssignablePermissionsForTargetRole(effectiveRoleForPermissions).map((d) => d.key);
  const assignableSet = new Set<PermissionKey>(assignableKeys);

  const rawAllowed = PermissionService.getAllowedKeysForAccount(targetUser);
  const allowedKeys = isSuperAdmin
    ? rawAllowed
    : rawAllowed.filter((k) => assignableSet.has(k));

  return {
    account: targetUser,
    effectiveRoleForPermissions,
    isSuperAdmin,
    hasCustomPolicy: !isSuperAdmin && PermissionService.hasCustomUserPolicy(targetUser.uid),
    allowedKeys,
    assignableKeys,
  };
}

export function applyScopedRoleUpdateToUsers(
  users: UserAccount[],
  targetUid: string,
  newRole: UserRole,
  active: boolean
): UserAccount[] {
  return users.map((u) =>
    u.uid === targetUid ? { ...u, role: newRole, active } : u
  );
}

export function sanitizeScopedUserDraftKeys(
  draftKeys: Iterable<PermissionKey>,
  targetRole: 'user' | 'admin'
): PermissionKey[] {
  const allowedSet = new Set<PermissionKey>(
    getAssignablePermissionsForTargetRole(targetRole).map((d) => d.key)
  );
  const cleaned = new Set<PermissionKey>();
  for (const key of draftKeys) {
    if (allowedSet.has(key)) {
      cleaned.add(key);
    }
  }
  return Array.from(cleaned);
}
