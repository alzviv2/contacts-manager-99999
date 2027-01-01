import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  createAccountInvite,
  deleteAccountInvite,
  fetchAllPermissionPolicies,
  fetchAllUsersAndInvites,
  resetPermissionPolicy,
  savePermissionPolicy,
  updateAccountRoleAndStatus,
} from '../services/firestoreService';
import {
  ACCOUNT_ROLE_LABELS,
  applyScopedRoleUpdateToUsers,
  buildScopedAccountPermissionsSnapshot,
  getAccountRoleDropdownOptions,
  getRolePolicyDropdownOptions,
  sanitizeScopedUserDraftKeys,
} from '../services/accountPermissionsHelpers';
import {
  getAssignablePermissionsForTargetRole,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_SECTION_TITLES,
  PermissionService,
  type PermissionKey,
  type PermissionSectionId,
} from '../services/permissionService';
import type { AccountInvite, UserAccount, UserRole } from '../types/contact';

interface AccountsModalProps {
  currentAccount: UserAccount;
  onClose: () => void;
  onBack?: () => void;
  dockedInGear?: boolean;
}

const ROLE_LABELS = ACCOUNT_ROLE_LABELS;

export const AccountsModal: React.FC<AccountsModalProps> = ({
  currentAccount,
  onClose,
  onBack,
  dockedInGear = false,
}) => {
  const [activeTab, setActiveTab] = useState<'accounts' | 'permissions'>('accounts');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [invites, setInvites] = useState<AccountInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [saving, setSaving] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Role-defaults permissions editor state (super_admin only — roles ONLY, never user names)
  const [permTargetRole, setPermTargetRole] = useState<'role:user' | 'role:admin'>('role:user');
  const [draftKeys, setDraftKeys] = useState<Set<PermissionKey>>(new Set());
  const [savingPerms, setSavingPerms] = useState(false);
  const [permVersion, setPermVersion] = useState(() => PermissionService.getVersion());

  // Focused per-account Permissions modal state (strictly isolated to one selected uid)
  const [accountPermissionsUid, setAccountPermissionsUid] = useState<string | null>(null);
  const [accountDraftKeys, setAccountDraftKeys] = useState<Set<PermissionKey>>(new Set());
  const [savingAccountPerms, setSavingAccountPerms] = useState(false);
  const [accountPermError, setAccountPermError] = useState('');
  const [accountPermStatus, setAccountPermStatus] = useState('');

  useEffect(() => {
    return PermissionService.subscribe(() => {
      setPermVersion(PermissionService.getVersion());
    });
  }, []);

  const loadAccounts = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [res] = await Promise.all([
        fetchAllUsersAndInvites(),
        PermissionService.isSuperAdmin(currentAccount)
          ? fetchAllPermissionPolicies(currentAccount).catch(() => [])
          : Promise.resolve([]),
      ]);
      setUsers(res.users);
      setInvites(res.invites);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل الحسابات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rolePolicyOptions = useMemo(() => getRolePolicyDropdownOptions(), []);
  const accountRoleOptions = useMemo(() => getAccountRoleDropdownOptions(), []);

  const selectedRoleTarget = useMemo<{
    targetId: 'user' | 'admin';
    label: string;
    hasCustom: boolean;
  }>(() => {
    if (permTargetRole === 'role:admin') {
      return {
        targetId: 'admin',
        label: 'دور: مشرف',
        hasCustom: Boolean(PermissionService.getState().rolePolicies.admin),
      };
    }
    return {
      targetId: 'user',
      label: 'دور: مستخدم عادي',
      hasCustom: Boolean(PermissionService.getState().rolePolicies.user),
    };
  }, [permTargetRole, permVersion]);

  useEffect(() => {
    setDraftKeys(new Set(PermissionService.getEffectiveRolePermissions(selectedRoleTarget.targetId)));
  }, [selectedRoleTarget.targetId, permVersion]);

  const assignableForSelectedRole = useMemo(
    () => getAssignablePermissionsForTargetRole(selectedRoleTarget.targetId),
    [selectedRoleTarget.targetId]
  );

  const groupedRoleAssignableDefs = useMemo(() => {
    const order: PermissionSectionId[] = ['navigation', 'admin'];
    return order
      .map((section) => ({
        section,
        title: PERMISSION_SECTION_TITLES[section],
        items: assignableForSelectedRole.filter((d) => d.section === section),
      }))
      .filter((g) => g.items.length > 0);
  }, [assignableForSelectedRole]);

  // Scoped snapshot strictly for the single selected user in the Account Permissions dialog
  const scopedAccountSnapshot = useMemo(
    () => buildScopedAccountPermissionsSnapshot(users, accountPermissionsUid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users, accountPermissionsUid, permVersion]
  );

  useEffect(() => {
    if (!scopedAccountSnapshot) {
      setAccountDraftKeys(new Set());
      return;
    }
    setAccountDraftKeys(new Set(scopedAccountSnapshot.allowedKeys));
  }, [scopedAccountSnapshot]);

  const scopedAccountAssignableDefs = useMemo(() => {
    if (!scopedAccountSnapshot || scopedAccountSnapshot.isSuperAdmin) return [];
    const defs = getAssignablePermissionsForTargetRole(
      scopedAccountSnapshot.effectiveRoleForPermissions
    );
    const order: PermissionSectionId[] = ['navigation', 'admin'];
    return order
      .map((section) => ({
        section,
        title: PERMISSION_SECTION_TITLES[section],
        items: defs.filter((d) => d.section === section),
      }))
      .filter((g) => g.items.length > 0);
  }, [scopedAccountSnapshot]);

  const toggleDraftKey = (key: PermissionKey) => {
    setDraftKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAccountDraftKey = (key: PermissionKey) => {
    setAccountDraftKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveRolePermissions = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setSavingPerms(true);
    try {
      const cleanedKeys = sanitizeScopedUserDraftKeys(
        draftKeys,
        selectedRoleTarget.targetId
      );
      await savePermissionPolicy(
        currentAccount,
        'role',
        selectedRoleTarget.targetId,
        cleanedKeys
      );
      PermissionService.applyRolePolicy(selectedRoleTarget.targetId, cleanedKeys);
      setStatusMsg(`تم حفظ صلاحيات الإعدادات لـ (${selectedRoleTarget.label}) بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الصلاحيات');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleResetRolePermissions = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setSavingPerms(true);
    try {
      await resetPermissionPolicy(
        currentAccount,
        'role',
        selectedRoleTarget.targetId
      );
      PermissionService.applyRolePolicy(selectedRoleTarget.targetId, null);
      setDraftKeys(new Set(DEFAULT_ROLE_PERMISSIONS[selectedRoleTarget.targetId]));
      setStatusMsg(`تمت إعادة صلاحيات (${selectedRoleTarget.label}) إلى الوضع الافتراضي.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إعادة ضبط الصلاحيات');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleOpenAccountPermissions = (targetUser: UserAccount) => {
    if (targetUser.uid === currentAccount.uid) return;
    setAccountPermError('');
    setAccountPermStatus('');
    setAccountPermissionsUid(targetUser.uid);
    const snapshot = buildScopedAccountPermissionsSnapshot(users, targetUser.uid);
    setAccountDraftKeys(new Set(snapshot?.allowedKeys ?? []));
  };

  const handleCloseAccountPermissions = () => {
    if (savingAccountPerms) return;
    setAccountPermissionsUid(null);
    setAccountDraftKeys(new Set());
    setAccountPermError('');
    setAccountPermStatus('');
  };

  const handleSaveScopedAccountPermissions = async () => {
    if (!scopedAccountSnapshot || scopedAccountSnapshot.isSuperAdmin) return;
    const targetUser = scopedAccountSnapshot.account;
    setAccountPermError('');
    setAccountPermStatus('');
    setSavingAccountPerms(true);
    try {
      const cleanedKeys = sanitizeScopedUserDraftKeys(
        accountDraftKeys,
        scopedAccountSnapshot.effectiveRoleForPermissions
      );
      await savePermissionPolicy(
        currentAccount,
        'user',
        targetUser.uid,
        cleanedKeys
      );
      PermissionService.applyUserPolicy(targetUser.uid, cleanedKeys);
      setAccountPermStatus(`تم حفظ صلاحيات حساب (${targetUser.displayName}) بنجاح.`);
    } catch (err) {
      setAccountPermError(err instanceof Error ? err.message : 'تعذر حفظ صلاحيات الحساب');
    } finally {
      setSavingAccountPerms(false);
    }
  };

  const handleResetScopedAccountPermissions = async () => {
    if (!scopedAccountSnapshot || scopedAccountSnapshot.isSuperAdmin) return;
    const targetUser = scopedAccountSnapshot.account;
    setAccountPermError('');
    setAccountPermStatus('');
    setSavingAccountPerms(true);
    try {
      await resetPermissionPolicy(currentAccount, 'user', targetUser.uid);
      PermissionService.applyUserPolicy(targetUser.uid, null);
      const inherited = PermissionService.getEffectiveRolePermissions(
        scopedAccountSnapshot.effectiveRoleForPermissions
      );
      setAccountDraftKeys(new Set(inherited));
      setAccountPermStatus(`تمت إعادة صلاحيات حساب (${targetUser.displayName}) إلى وضع دوره الافتراضي.`);
    } catch (err) {
      setAccountPermError(err instanceof Error ? err.message : 'تعذر إعادة ضبط صلاحيات الحساب');
    } finally {
      setSavingAccountPerms(false);
    }
  };

  const { disabledUsers, activeUsers } = useMemo(() => {
    const disabled: UserAccount[] = [];
    const active: UserAccount[] = [];
    for (const u of users) {
      if (!u.active) disabled.push(u);
      else active.push(u);
    }
    disabled.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    active.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { disabledUsers: disabled, activeUsers: active };
  }, [users]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!newEmail.trim() || !newEmail.includes('@')) {
      setErrorMsg('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    setSaving(true);
    try {
      await createAccountInvite(currentAccount, newEmail, newName, newRole);
      setNewEmail('');
      setNewName('');
      setNewRole('user');
      setStatusMsg('تمت إضافة الحساب المصرح به مسبقاً بنجاح.');
      await loadAccounts();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء الحساب');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUser = async (
    target: UserAccount,
    role: UserRole,
    active: boolean,
    customSuccess?: string,
    fromScopedModal = false
  ) => {
    if (target.uid === currentAccount.uid) return;
    if (fromScopedModal) {
      setAccountPermError('');
      setAccountPermStatus('');
    } else {
      setErrorMsg('');
      setStatusMsg('');
    }
    setBusyUid(target.uid);
    try {
      await updateAccountRoleAndStatus(currentAccount, target, role, active);
      setUsers((prev) => applyScopedRoleUpdateToUsers(prev, target.uid, role, active));
      if (customSuccess) {
        if (fromScopedModal) setAccountPermStatus(customSuccess);
        else setStatusMsg(customSuccess);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحديث الحساب';
      if (fromScopedModal) setAccountPermError(msg);
      else setErrorMsg(msg);
    } finally {
      setBusyUid(null);
    }
  };

  const handleDeleteInvite = async (invite: AccountInvite) => {
    setErrorMsg('');
    try {
      await deleteAccountInvite(currentAccount, invite);
      setInvites((prev) => prev.filter((i) => i.id !== invite.id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف الدعوة');
    }
  };

  const renderScopedAccountDetailsBody = () => {
    if (!scopedAccountSnapshot) return null;
    return (
      <>
        <div className="flex items-center justify-between border-b theme-border px-5 py-4 gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SettingsBackButton
              onClick={handleCloseAccountPermissions}
              disabled={savingAccountPerms}
              label="رجوع"
            />
            <Icon name="shield" className="h-5 w-5 shrink-0 text-[var(--app-primary-strong)]" />
            <div className="min-w-0">
              <h3 id="scoped-account-permissions-title" className="text-base font-bold truncate">
                صلاحيات الحساب
              </h3>
              <p className="text-xs theme-muted-text truncate">
                {scopedAccountSnapshot.account.displayName}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingAccountPerms}
            onClick={dockedInGear ? onClose : handleCloseAccountPermissions}
            className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-muted-text hover:opacity-80 theme-elevated shrink-0"
            data-tooltip="إغلاق"
            aria-label={dockedInGear ? 'إغلاق القسم' : 'إغلاق نافذة صلاحيات الحساب'}
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
      </>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      dir="rtl"
      onClick={onClose}
    >
      {dockedInGear && scopedAccountSnapshot ? (
        <div
          key={scopedAccountSnapshot.account.uid}
          className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {renderScopedAccountDetailsBody()}
          <div className="p-5 overflow-y-auto flex-1 space-y-4">
            {accountPermError && (
              <div className="rounded-xl border border-red-400/50 theme-elevated px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {accountPermError}
              </div>
            )}

            {accountPermStatus && (
              <div className="rounded-xl border theme-border theme-accent-soft px-4 py-3 text-sm font-medium flex items-center gap-2">
                <Icon name="check" className="h-4 w-4 shrink-0 text-[var(--app-primary-strong)]" />
                <span>{accountPermStatus}</span>
              </div>
            )}

            <div className="rounded-xl border theme-border theme-elevated p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs theme-muted-text">المستخدم المحدد</div>
                  <div className="text-base font-bold truncate">
                    {scopedAccountSnapshot.account.displayName}
                  </div>
                  <div className="text-xs theme-muted-text font-mono-tabular truncate" dir="ltr">
                    {scopedAccountSnapshot.account.email}
                  </div>
                </div>
                <span className="inline-flex items-center rounded-lg border theme-border theme-surface px-2.5 py-1 text-xs font-semibold">
                  {ROLE_LABELS[scopedAccountSnapshot.account.role]}
                </span>
              </div>

              <div className="pt-2 border-t theme-border/60 space-y-1.5">
                <label
                  htmlFor="scoped-account-role-select-docked"
                  className="block text-xs font-semibold"
                >
                  الدور
                </label>
                <select
                  id="scoped-account-role-select-docked"
                  disabled={busyUid === scopedAccountSnapshot.account.uid || savingAccountPerms}
                  value={scopedAccountSnapshot.account.role}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    void handleUpdateUser(
                      scopedAccountSnapshot.account,
                      nextRole,
                      scopedAccountSnapshot.account.active,
                      `تم تحديث دور حساب (${scopedAccountSnapshot.account.displayName}) إلى «${ROLE_LABELS[nextRole]}» فقط.`,
                      true
                    );
                  }}
                  className="w-full min-h-[48px] rounded-xl border theme-border theme-surface px-3.5 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none disabled:opacity-60"
                >
                  {accountRoleOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <p className="text-xs theme-muted-text">
                {scopedAccountSnapshot.isSuperAdmin
                  ? 'يمتلك المدير الرئيسي جميع الصلاحيات دائماً ولا يمكن تقييدها.'
                  : scopedAccountSnapshot.hasCustomPolicy
                  ? 'يمتلك هذا الحساب صلاحيات مخصصة مرتبطة به وحده.'
                  : 'يرث هذا الحساب حالياً صلاحيات دوره تلقائياً، وأي تعديل هنا ينطبق عليه وحده.'}
              </p>
            </div>

            {!scopedAccountSnapshot.isSuperAdmin && (
              <>
                <div className="space-y-4">
                  {scopedAccountAssignableDefs.map((group) => (
                    <div
                      key={group.section}
                      className="rounded-xl border theme-border theme-surface overflow-hidden"
                    >
                      <div className="border-b theme-border theme-elevated px-4 py-2.5 text-xs font-bold theme-muted-text">
                        {group.title}
                      </div>
                      <div className="divide-y divide-[var(--app-border)]/30">
                        {group.items.map((def) => {
                          const checked = accountDraftKeys.has(def.key);
                          return (
                            <label
                              key={def.key}
                              className={`flex items-start gap-3 px-4 py-3 min-h-[48px] cursor-pointer transition-colors ${
                                checked ? 'theme-accent-soft' : 'hover:opacity-90'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAccountDraftKey(def.key)}
                                className="mt-1 h-5 w-5 shrink-0 rounded accent-[var(--app-primary-strong)] cursor-pointer"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold">{def.title}</div>
                                <div className="text-xs theme-muted-text">{def.description}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t theme-border">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingAccountPerms}
                      onClick={() =>
                        setAccountDraftKeys(new Set(scopedAccountSnapshot.assignableKeys))
                      }
                      className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      disabled={savingAccountPerms}
                      onClick={() => setAccountDraftKeys(new Set())}
                      className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      إلغاء الكل
                    </button>
                    <button
                      type="button"
                      disabled={savingAccountPerms || !scopedAccountSnapshot.hasCustomPolicy}
                      onClick={() => void handleResetScopedAccountPermissions()}
                      className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-surface px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                    >
                      <Icon name="rotate-ccw" className="h-4 w-4" />
                      <span>إعادة للوضع الافتراضي</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={savingAccountPerms}
                    onClick={() => void handleSaveScopedAccountPermissions()}
                    className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-[var(--app-primary-strong)] px-6 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
                  >
                    <Icon name="check" className="h-4 w-4" />
                    <span>{savingAccountPerms ? 'جارٍ الحفظ...' : 'حفظ الصلاحيات'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
      <div
        className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b theme-border px-6 py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <Icon name="users" className="h-5 w-5 shrink-0 text-[var(--app-primary-strong)]" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">إدارة الحسابات والصلاحيات</h2>
              <p className="text-xs theme-muted-text">
                تعيين الأدوار وتحديد صلاحيات الإعدادات لكل دور أو حساب
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-muted-text hover:opacity-80 theme-elevated shrink-0"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-2 border-b theme-border px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('accounts');
              setErrorMsg('');
              setStatusMsg('');
            }}
            className={`flex-1 min-h-[48px] rounded-xl border px-3 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'accounts'
                ? 'border-[var(--app-primary-strong)] bg-[var(--app-primary-strong)] text-[var(--app-on-accent)]'
                : 'theme-border theme-elevated text-[var(--app-text)] hover:opacity-90'
            }`}
          >
            <Icon name="users" className="h-4 w-4 shrink-0" />
            <span className="truncate">الحسابات والأدوار</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('permissions');
              setErrorMsg('');
              setStatusMsg('');
            }}
            className={`flex-1 min-h-[48px] rounded-xl border px-3 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'permissions'
                ? 'border-[var(--app-primary-strong)] bg-[var(--app-primary-strong)] text-[var(--app-on-accent)]'
                : 'theme-border theme-elevated text-[var(--app-text)] hover:opacity-90'
            }`}
          >
            <Icon name="shield" className="h-4 w-4 shrink-0" />
            <span className="truncate">صلاحيات الأدوار</span>
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {errorMsg && (
            <div className="rounded-xl border border-red-400/50 theme-elevated px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {statusMsg && (
            <div className="rounded-xl border theme-border theme-accent-soft px-4 py-3 text-sm font-medium flex items-center gap-2">
              <Icon name="check" className="h-4 w-4 shrink-0 text-[var(--app-primary-strong)]" />
              <span>{statusMsg}</span>
            </div>
          )}

          {activeTab === 'permissions' ? (
            <div className="space-y-5">
              <div className="rounded-xl border theme-border theme-elevated p-4 space-y-3">
                <label
                  htmlFor="perm-target-select"
                  className="block text-sm font-semibold"
                >
                  اختر الدور لتحديد الإعدادات المسموحة له افتراضياً
                </label>
                <select
                  id="perm-target-select"
                  value={permTargetRole}
                  onChange={(e) => {
                    setPermTargetRole(e.target.value as 'role:user' | 'role:admin');
                    setErrorMsg('');
                    setStatusMsg('');
                  }}
                  className="w-full min-h-[48px] rounded-xl border theme-border theme-surface px-3.5 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
                >
                  {rolePolicyOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs theme-muted-text">
                  {selectedRoleTarget.hasCustom
                    ? 'يتم حالياً تطبيق صلاحيات مخصصة لهذا الدور.'
                    : 'يتم حالياً تطبيق الصلاحيات الافتراضية لهذا الدور.'}{' '}
                  لتعديل صلاحيات حساب بعينه، اضغط على زر «الصلاحيات» بجانب الحساب في قسم «الحسابات النشطة».
                </p>
              </div>

              <div className="space-y-4">
                {groupedRoleAssignableDefs.map((group) => (
                  <div
                    key={group.section}
                    className="rounded-xl border theme-border theme-surface overflow-hidden"
                  >
                    <div className="border-b theme-border theme-elevated px-4 py-2.5 text-xs font-bold theme-muted-text">
                      {group.title}
                    </div>
                    <div className="divide-y divide-[var(--app-border)]/30">
                      {group.items.map((def) => {
                        const checked = draftKeys.has(def.key);
                        return (
                          <label
                            key={def.key}
                            className={`flex items-start gap-3 px-4 py-3 min-h-[48px] cursor-pointer transition-colors ${
                              checked ? 'theme-accent-soft' : 'hover:opacity-90'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDraftKey(def.key)}
                              className="mt-1 h-5 w-5 shrink-0 rounded accent-[var(--app-primary-strong)] cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold">{def.title}</div>
                              <div className="text-xs theme-muted-text">{def.description}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t theme-border">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingPerms}
                    onClick={() =>
                      setDraftKeys(new Set(assignableForSelectedRole.map((d) => d.key)))
                    }
                    className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    تحديد الكل
                  </button>
                  <button
                    type="button"
                    disabled={savingPerms}
                    onClick={() => setDraftKeys(new Set())}
                    className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    إلغاء الكل
                  </button>
                  <button
                    type="button"
                    disabled={savingPerms || !selectedRoleTarget.hasCustom}
                    onClick={() => void handleResetRolePermissions()}
                    className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-surface px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                  >
                    <Icon name="rotate-ccw" className="h-4 w-4" />
                    <span>إعادة للوضع الافتراضي</span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={savingPerms}
                  onClick={() => void handleSaveRolePermissions()}
                  className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-[var(--app-primary-strong)] px-6 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
                >
                  <Icon name="check" className="h-4 w-4" />
                  <span>{savingPerms ? 'جارٍ الحفظ...' : 'حفظ الصلاحيات'}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Create / Pre-authorize Account Form */}
              <form
                onSubmit={handleCreateInvite}
                className="rounded-xl border theme-border p-4 space-y-3"
              >
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Icon name="user-plus" className="h-4 w-4 text-[var(--app-primary-strong)]" />
                  <span>إضافة حساب وتحديد دوره المسبق</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="user@gmail.com"
                    className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-sm text-left focus:border-[var(--app-primary-strong)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="الاسم المعروض"
                    className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
                  >
                    <option value="user">{ROLE_LABELS.user}</option>
                    <option value="admin">{ROLE_LABELS.admin}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-medium text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? 'جارٍ الإنشاء...' : 'إنشاء الدعوة'}
                  </button>
                </div>
              </form>

              {loading ? (
                <div className="py-10 text-center text-sm theme-muted-text">جارٍ التحميل...</div>
              ) : (
                <>
                  {/* Active Users Section */}
                  <div>
                    <h3 className="text-sm font-semibold mb-3">
                      الحسابات النشطة ({activeUsers.length})
                    </h3>
                    <div className="divide-y divide-[var(--app-border)]/30 rounded-xl border theme-border">
                      {activeUsers.map((u) => {
                        const isSelfOrRoot = u.uid === currentAccount.uid;
                        const isBusy = busyUid === u.uid;
                        return (
                          <div
                            key={u.uid}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                          >
                            <div>
                              <div className="font-semibold">{u.displayName}</div>
                              <div className="text-xs theme-muted-text font-mono-tabular" dir="ltr">
                                {u.email}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              {!isSelfOrRoot && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAccountPermissions(u)}
                                  className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold hover:opacity-90"
                                >
                                  <Icon name="shield" className="h-4 w-4 text-[var(--app-primary-strong)]" />
                                  <span>الصلاحيات</span>
                                </button>
                              )}
                              <select
                                disabled={isSelfOrRoot || isBusy}
                                value={u.role}
                                onChange={(e) =>
                                  void handleUpdateUser(u, e.target.value as UserRole, u.active)
                                }
                                className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-xs disabled:opacity-60"
                              >
                                {accountRoleOptions.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                disabled={isSelfOrRoot || isBusy}
                                onClick={() =>
                                  void handleUpdateUser(
                                    u,
                                    u.role,
                                    false,
                                    `تم تعليق حساب (${u.displayName}).`
                                  )
                                }
                                className="min-h-[48px] rounded-xl border border-red-400/50 px-3.5 text-xs font-medium text-red-700 dark:text-red-300 hover:opacity-90 disabled:opacity-50"
                              >
                                إيقاف الحساب
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {disabledUsers.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold mb-3">
                        حسابات موقوفة ({disabledUsers.length})
                      </h3>
                      <div className="divide-y divide-[var(--app-border)]/30 rounded-xl border theme-border">
                        {disabledUsers.map((u) => {
                          const isBusy = busyUid === u.uid;
                          return (
                            <div
                              key={u.uid}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                            >
                              <div>
                                <div className="font-semibold">{u.displayName}</div>
                                <div className="text-xs theme-muted-text font-mono-tabular" dir="ltr">
                                  {u.email}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateUser(
                                    u,
                                    u.role,
                                    true,
                                    `تمت إعادة تفعيل حساب (${u.displayName}).`
                                  )
                                }
                                className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--app-primary-strong)] px-3.5 text-xs font-semibold text-[var(--app-primary-strong)] theme-accent-soft hover:opacity-90 disabled:opacity-50"
                              >
                                <Icon name="user-check" className="h-4 w-4" />
                                <span>إعادة التفعيل</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {invites.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold mb-3">
                        حسابات مهيأة بانتظار تسجيل الدخول ({invites.length})
                      </h3>
                      <div className="divide-y divide-[var(--app-border)]/30 rounded-xl border theme-border">
                        {invites.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex items-center justify-between gap-3 p-3.5 text-sm"
                          >
                            <div>
                              <div className="font-medium">
                                {inv.displayName} · <span className="text-xs theme-muted-text">{ROLE_LABELS[inv.role]}</span>
                              </div>
                              <div className="text-xs theme-muted-text" dir="ltr">
                                {inv.email}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteInvite(inv)}
                              className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl text-red-600 hover:opacity-80"
                              title="إلغاء"
                              aria-label="إلغاء الدعوة"
                            >
                              <Icon name="trash" className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      )}

      {/* Focused Account-Scoped Permissions Window (standalone modal mode) */}
      {!dockedInGear && scopedAccountSnapshot && (
        <div
          key={scopedAccountSnapshot.account.uid}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scoped-account-permissions-title"
          onClick={(e) => {
            e.stopPropagation();
            handleCloseAccountPermissions();
          }}
        >
          <div
            className="w-[90vw] max-w-2xl rounded-xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b theme-border px-5 py-4 gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon name="shield" className="h-5 w-5 shrink-0 text-[var(--app-primary-strong)]" />
                <div className="min-w-0">
                  <h3 id="scoped-account-permissions-title" className="text-base font-bold truncate">
                    صلاحيات الحساب
                  </h3>
                  <p className="text-xs theme-muted-text truncate">
                    {scopedAccountSnapshot.account.displayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingAccountPerms}
                onClick={handleCloseAccountPermissions}
                className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-muted-text hover:opacity-80 theme-elevated shrink-0"
                data-tooltip="إغلاق"
                aria-label="إغلاق نافذة صلاحيات الحساب"
              >
                <Icon name="x" className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {accountPermError && (
                <div className="rounded-xl border border-red-400/50 theme-elevated px-4 py-3 text-sm text-red-700 dark:text-red-300">
                  {accountPermError}
                </div>
              )}

              {accountPermStatus && (
                <div className="rounded-xl border theme-border theme-accent-soft px-4 py-3 text-sm font-medium flex items-center gap-2">
                  <Icon name="check" className="h-4 w-4 shrink-0 text-[var(--app-primary-strong)]" />
                  <span>{accountPermStatus}</span>
                </div>
              )}

              {/* Selected Account Identity Card (NO other users shown anywhere) */}
              <div className="rounded-xl border theme-border theme-elevated p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs theme-muted-text">المستخدم المحدد</div>
                    <div className="text-base font-bold truncate">
                      {scopedAccountSnapshot.account.displayName}
                    </div>
                    <div className="text-xs theme-muted-text font-mono-tabular truncate" dir="ltr">
                      {scopedAccountSnapshot.account.email}
                    </div>
                  </div>
                  <span className="inline-flex items-center rounded-lg border theme-border theme-surface px-2.5 py-1 text-xs font-semibold">
                    {ROLE_LABELS[scopedAccountSnapshot.account.role]}
                  </span>
                </div>

                {/* Role Dropdown: STRICTLY roles only, NEVER user names */}
                <div className="pt-2 border-t theme-border/60 space-y-1.5">
                  <label
                    htmlFor="scoped-account-role-select"
                    className="block text-xs font-semibold"
                  >
                    الدور
                  </label>
                  <select
                    id="scoped-account-role-select"
                    disabled={
                      busyUid === scopedAccountSnapshot.account.uid ||
                      savingAccountPerms
                    }
                    value={scopedAccountSnapshot.account.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      void handleUpdateUser(
                        scopedAccountSnapshot.account,
                        nextRole,
                        scopedAccountSnapshot.account.active,
                        `تم تحديث دور حساب (${scopedAccountSnapshot.account.displayName}) إلى «${ROLE_LABELS[nextRole]}» فقط.`,
                        true
                      );
                    }}
                    className="w-full min-h-[48px] rounded-xl border theme-border theme-surface px-3.5 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none disabled:opacity-60"
                  >
                    {accountRoleOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-xs theme-muted-text">
                  {scopedAccountSnapshot.isSuperAdmin
                    ? 'يمتلك المدير الرئيسي جميع الصلاحيات دائماً ولا يمكن تقييدها.'
                    : scopedAccountSnapshot.hasCustomPolicy
                    ? 'يمتلك هذا الحساب صلاحيات مخصصة مرتبطة به وحده.'
                    : 'يرث هذا الحساب حالياً صلاحيات دوره تلقائياً، وأي تعديل هنا ينطبق عليه وحده.'}
                </p>
              </div>

              {!scopedAccountSnapshot.isSuperAdmin && (
                <>
                  <div className="space-y-4">
                    {scopedAccountAssignableDefs.map((group) => (
                      <div
                        key={group.section}
                        className="rounded-xl border theme-border theme-surface overflow-hidden"
                      >
                        <div className="border-b theme-border theme-elevated px-4 py-2.5 text-xs font-bold theme-muted-text">
                          {group.title}
                        </div>
                        <div className="divide-y divide-[var(--app-border)]/30">
                          {group.items.map((def) => {
                            const checked = accountDraftKeys.has(def.key);
                            return (
                              <label
                                key={def.key}
                                className={`flex items-start gap-3 px-4 py-3 min-h-[48px] cursor-pointer transition-colors ${
                                  checked ? 'theme-accent-soft' : 'hover:opacity-90'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleAccountDraftKey(def.key)}
                                  className="mt-1 h-5 w-5 shrink-0 rounded accent-[var(--app-primary-strong)] cursor-pointer"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-semibold">{def.title}</div>
                                  <div className="text-xs theme-muted-text">{def.description}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t theme-border">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingAccountPerms}
                        onClick={() =>
                          setAccountDraftKeys(new Set(scopedAccountSnapshot.assignableKeys))
                        }
                        className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        تحديد الكل
                      </button>
                      <button
                        type="button"
                        disabled={savingAccountPerms}
                        onClick={() => setAccountDraftKeys(new Set())}
                        className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        إلغاء الكل
                      </button>
                      <button
                        type="button"
                        disabled={savingAccountPerms || !scopedAccountSnapshot.hasCustomPolicy}
                        onClick={() => void handleResetScopedAccountPermissions()}
                        className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-surface px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                      >
                        <Icon name="rotate-ccw" className="h-4 w-4" />
                        <span>إعادة للوضع الافتراضي</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={savingAccountPerms}
                      onClick={() => void handleSaveScopedAccountPermissions()}
                      className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-[var(--app-primary-strong)] px-6 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
                    >
                      <Icon name="check" className="h-4 w-4" />
                      <span>{savingAccountPerms ? 'جارٍ الحفظ...' : 'حفظ الصلاحيات'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
