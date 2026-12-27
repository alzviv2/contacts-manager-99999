import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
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
  ASSIGNABLE_PERMISSION_DEFINITIONS,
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
}

const ROLE_LABELS: Record<UserRole, string> = {
  user: 'مستخدم عادي',
  admin: 'مشرف',
  super_admin: 'مدير رئيسي',
};

export const AccountsModal: React.FC<AccountsModalProps> = ({
  currentAccount,
  onClose,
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

  // Permissions editor state (super_admin only)
  const [permTargetValue, setPermTargetValue] = useState<string>('role:user');
  const [draftKeys, setDraftKeys] = useState<Set<PermissionKey>>(new Set());
  const [savingPerms, setSavingPerms] = useState(false);
  const [permVersion, setPermVersion] = useState(() => PermissionService.getVersion());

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

  const editableUsers = useMemo(
    () => users.filter((u) => u.role !== 'super_admin'),
    [users]
  );

  const selectedTarget = useMemo<{
    targetType: 'role' | 'user';
    targetId: string;
    label: string;
    hasCustom: boolean;
    inheritedRole?: 'user' | 'admin';
  }>(() => {
    if (permTargetValue === 'role:admin') {
      return {
        targetType: 'role',
        targetId: 'admin',
        label: 'دور: مشرف',
        hasCustom: Boolean(PermissionService.getState().rolePolicies.admin),
      };
    }
    if (permTargetValue.startsWith('user:')) {
      const uid = permTargetValue.slice(5);
      const u = users.find((x) => x.uid === uid);
      return {
        targetType: 'user',
        targetId: uid,
        label: u ? `مستخدم: ${u.displayName}` : 'مستخدم محدد',
        hasCustom: PermissionService.hasCustomUserPolicy(uid),
        inheritedRole: u?.role === 'admin' ? 'admin' : 'user',
      };
    }
    return {
      targetType: 'role',
      targetId: 'user',
      label: 'دور: مستخدم عادي',
      hasCustom: Boolean(PermissionService.getState().rolePolicies.user),
    };
  }, [permTargetValue, users, permVersion]);

  useEffect(() => {
    if (selectedTarget.targetType === 'role') {
      const role = selectedTarget.targetId === 'admin' ? 'admin' : 'user';
      setDraftKeys(new Set(PermissionService.getEffectiveRolePermissions(role)));
    } else {
      const targetUser = users.find((u) => u.uid === selectedTarget.targetId);
      if (targetUser) {
        setDraftKeys(new Set(PermissionService.getAllowedKeysForAccount(targetUser)));
      }
    }
  }, [selectedTarget.targetType, selectedTarget.targetId, users, permVersion]);

  const groupedAssignableDefs = useMemo(() => {
    const order: PermissionSectionId[] = ['navigation', 'admin'];
    return order
      .map((section) => ({
        section,
        title: PERMISSION_SECTION_TITLES[section],
        items: ASSIGNABLE_PERMISSION_DEFINITIONS.filter((d) => d.section === section),
      }))
      .filter((g) => g.items.length > 0);
  }, []);

  const toggleDraftKey = (key: PermissionKey) => {
    setDraftKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSavePermissions = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setSavingPerms(true);
    try {
      await savePermissionPolicy(
        currentAccount,
        selectedTarget.targetType,
        selectedTarget.targetId,
        Array.from(draftKeys)
      );
      setStatusMsg(`تم حفظ صلاحيات الإعدادات لـ (${selectedTarget.label}) بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الصلاحيات');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleResetPermissions = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setSavingPerms(true);
    try {
      await resetPermissionPolicy(
        currentAccount,
        selectedTarget.targetType,
        selectedTarget.targetId
      );
      if (selectedTarget.targetType === 'role') {
        const role = selectedTarget.targetId === 'admin' ? 'admin' : 'user';
        setDraftKeys(new Set(DEFAULT_ROLE_PERMISSIONS[role]));
      } else if (selectedTarget.inheritedRole) {
        setDraftKeys(
          new Set(PermissionService.getEffectiveRolePermissions(selectedTarget.inheritedRole))
        );
      }
      setStatusMsg(`تمت إعادة صلاحيات (${selectedTarget.label}) إلى الوضع الافتراضي.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إعادة ضبط الصلاحيات');
    } finally {
      setSavingPerms(false);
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
    customSuccess?: string
  ) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyUid(target.uid);
    try {
      await updateAccountRoleAndStatus(currentAccount, target, role, active);
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role, active } : u))
      );
      if (customSuccess) setStatusMsg(customSuccess);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث الحساب');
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b theme-border px-6 py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon name="users" className="h-5 w-5 shrink-0 text-[var(--app-primary-strong)]" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">إدارة الحسابات والصلاحيات</h2>
              <p className="text-xs theme-muted-text">
                تعيين الأدوار وتحديد صلاحيات الإعدادات لكل دور أو مستخدم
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
            <span className="truncate">صلاحيات الإعدادات</span>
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
                  اختر الدور أو المستخدم لتحديد الإعدادات المسموحة له
                </label>
                <select
                  id="perm-target-select"
                  value={permTargetValue}
                  onChange={(e) => {
                    setPermTargetValue(e.target.value);
                    setErrorMsg('');
                    setStatusMsg('');
                  }}
                  className="w-full min-h-[48px] rounded-xl border theme-border theme-surface px-3.5 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
                >
                  <optgroup label="الأدوار">
                    <option value="role:user">دور: مستخدم عادي</option>
                    <option value="role:admin">دور: مشرف</option>
                  </optgroup>
                  {editableUsers.length > 0 && (
                    <optgroup label="المستخدمون المحددون">
                      {editableUsers.map((u) => (
                        <option key={u.uid} value={`user:${u.uid}`}>
                          {u.displayName} ({ROLE_LABELS[u.role]}) — {u.email}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="text-xs theme-muted-text">
                  {selectedTarget.targetType === 'role'
                    ? selectedTarget.hasCustom
                      ? 'يتم حالياً تطبيق صلاحيات مخصصة لهذا الدور.'
                      : 'يتم حالياً تطبيق الصلاحيات الافتراضية لهذا الدور.'
                    : selectedTarget.hasCustom
                    ? 'يمتلك هذا المستخدم صلاحيات مخصصة تتجاوز صلاحيات دوره.'
                    : 'يرث هذا المستخدم حالياً صلاحيات دوره تلقائياً.'}
                  {' '}المدير الرئيسي يملك كل الصلاحيات دائماً.
                </p>
              </div>

              <div className="space-y-4">
                {groupedAssignableDefs.map((group) => (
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
                      setDraftKeys(new Set(ASSIGNABLE_PERMISSION_DEFINITIONS.map((d) => d.key)))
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
                    disabled={savingPerms || !selectedTarget.hasCustom}
                    onClick={() => void handleResetPermissions()}
                    className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-surface px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                  >
                    <Icon name="rotate-ccw" className="h-4 w-4" />
                    <span>إعادة للوضع الافتراضي</span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={savingPerms}
                  onClick={() => void handleSavePermissions()}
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
                                  onClick={() => {
                                    setPermTargetValue(`user:${u.uid}`);
                                    setActiveTab('permissions');
                                    setErrorMsg('');
                                    setStatusMsg('');
                                  }}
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
                                <option value="user">{ROLE_LABELS.user}</option>
                                <option value="admin">{ROLE_LABELS.admin}</option>
                                <option value="super_admin">{ROLE_LABELS.super_admin}</option>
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
    </div>
  );
};
