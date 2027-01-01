import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  emptyEntireTrash,
  fetchTrashContacts,
  findTrashRestoreConflicts,
  restoreManyFromTrash,
  type TrashRestoreConflict,
} from '../services/firestoreService';
import { PermissionService } from '../services/permissionService';
import {
  groupTrashContactsForDisplay,
  type TrashDisplayGroup,
} from '../services/trashGrouping';
import type { Contact, TrashContact, UserAccount } from '../types/contact';

interface TrashModalProps {
  account: UserAccount;
  activeContacts: Contact[];
  initialEmptyConfirm?: boolean;
  onTrashCountChange?: (count: number) => void;
  onRestoredMany?: (restoredList: Contact[]) => void;
  onClose: () => void;
  onBack?: () => void;
}

interface BulkGroupRowProps {
  group: TrashDisplayGroup;
  expanded: boolean;
  allChecked: boolean;
  someChecked: boolean;
  disabled: boolean;
  onToggleSelect: () => void;
  onToggleExpand: () => void;
}

const BulkGroupRow: React.FC<BulkGroupRowProps> = ({
  group,
  expanded,
  allChecked,
  someChecked,
  disabled,
  onToggleSelect,
  onToggleExpand,
}) => {
  const checkboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = someChecked && !allChecked;
    }
  }, [someChecked, allChecked]);

  return (
    <div
      className={`transition-colors ${
        allChecked || someChecked ? 'theme-accent-soft' : 'theme-surface'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-3 min-h-[48px]">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={allChecked}
          disabled={disabled}
          onChange={onToggleSelect}
          aria-label={`تحديد ${group.title} (${group.count})`}
          className="h-5 w-5 shrink-0 rounded accent-[var(--app-primary-strong)] cursor-pointer disabled:cursor-not-allowed"
        />
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          className="min-h-[48px] min-w-0 flex-1 flex items-center justify-between gap-3 text-right hover:opacity-90 transition-opacity"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="font-bold truncate">{group.title}</div>
            <div className="text-xs theme-muted-text tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{group.count} سجل</span>
              {group.deletedAt > 0 && (
                <span>· {new Date(group.deletedAt).toLocaleString('ar-YE-u-nu-latn')}</span>
              )}
              {group.deletedByName && <span>· {group.deletedByName}</span>}
            </div>
          </div>
          <span
            aria-label={expanded ? 'إخفاء السجلات' : 'عرض السجلات'}
            title={expanded ? 'إخفاء السجلات' : 'عرض السجلات'}
            data-tooltip={expanded ? 'إخفاء السجلات' : 'عرض السجلات'}
            className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-elevated theme-muted-text shrink-0"
          >
            {expanded ? <Icon name="chevron-up" className="h-5 w-5" /> : <Icon name="chevron-down" className="h-5 w-5" />}
          </span>
        </button>
      </div>

      {expanded && (
        <div className="border-t theme-border theme-elevated px-5 py-2.5 divide-y divide-[var(--app-border)]/25">
          {group.items.map((child) => {
            const childAddress = [
              child.governorate,
              child.district,
              child.subDistrict,
              child.village,
              child.street,
              child.batchNumber ? `الدفعة ${child.batchNumber}` : '',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div key={child.id} className="py-2 space-y-0.5">
                <div className="text-sm font-semibold truncate">{child.name}</div>
                {child.phones.length > 0 && (
                  <div
                    dir="ltr"
                    className="text-xs theme-muted-text font-mono-tabular text-right truncate"
                  >
                    {child.phones.join(' | ')}
                  </div>
                )}
                {childAddress && (
                  <div className="text-xs theme-muted-text truncate">{childAddress}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const TrashModal: React.FC<TrashModalProps> = ({
  account,
  activeContacts,
  initialEmptyConfirm = false,
  onTrashCountChange,
  onRestoredMany,
  onClose,
  onBack,
}) => {
  const canRestore = PermissionService.can(account, 'settings.trash');
  const canEmptyTrash = PermissionService.isSuperAdmin(account);
  const initialEmptyAppliedRef = useRef(false);

  const [items, setItems] = useState<TrashContact[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showEmptyConfirm, setShowEmptyConfirm] = useState(false);
  const [pendingConflicts, setPendingConflicts] = useState<{
    itemsToRestore: TrashContact[];
    conflicts: TrashRestoreConflict[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const syncCount = useCallback(
    (nextCount: number) => {
      onTrashCountChange?.(nextCount);
    },
    [onTrashCountChange]
  );

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    setPendingConflicts(null);
    setShowEmptyConfirm(false);
    try {
      const list = await fetchTrashContacts();
      const sorted = [...list].sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
      setItems(sorted);
      setSelectedIds(new Set());
      setExpandedGroupIds(new Set());
      syncCount(sorted.length);
      if (
        initialEmptyConfirm &&
        !initialEmptyAppliedRef.current &&
        canEmptyTrash
      ) {
        initialEmptyAppliedRef.current = true;
        if (sorted.length > 0) {
          setShowEmptyConfirm(true);
        } else {
          setStatusMsg('سلة المحذوفات فارغة حالياً.');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل سلة المحذوفات');
    } finally {
      setLoading(false);
    }
  }, [canEmptyTrash, initialEmptyConfirm, syncCount]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const groups = useMemo(() => groupTrashContactsForDisplay(items), [items]);
  const totalCount = items.length;
  const isEmpty = !loading && totalCount === 0;

  const allSelected =
    totalCount > 0 && items.every((item) => selectedIds.has(item.id));

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds]
  );

  const toggleSelectAll = () => {
    if (!canRestore || busy || isEmpty) return;
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((item) => item.id)));
    }
  };

  const toggleSelectIds = (ids: string[]) => {
    if (!canRestore || busy || ids.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const everySelected = ids.every((id) => next.has(id));
      if (everySelected) {
        for (const id of ids) next.delete(id);
      } else {
        for (const id of ids) next.add(id);
      }
      return next;
    });
  };

  const toggleExpandGroup = (groupId: string) => {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const executeRestore = async (targets: TrashContact[], allowConflicts: boolean) => {
    if (!canRestore || busy || targets.length === 0) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    setShowEmptyConfirm(false);
    try {
      PermissionService.assertPermission(account, 'settings.trash');
      const { restored, conflicts } = await restoreManyFromTrash(account, targets, {
        allowConflicts,
      });

      const restoredIds = new Set(restored.map((c) => c.id));
      if (restoredIds.size > 0) {
        const nextItems = items.filter((item) => !restoredIds.has(item.id));
        setItems(nextItems);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of restoredIds) next.delete(id);
          return next;
        });
        syncCount(nextItems.length);
        onRestoredMany?.(restored);
      }

      if (!allowConflicts && conflicts.length > 0) {
        setPendingConflicts({
          itemsToRestore: conflicts.map((c) => c.item),
          conflicts,
        });
        if (restored.length > 0) {
          setStatusMsg(`تمت استعادة ${restored.length} سجل وبقي ${conflicts.length} سجل يتطلب تأكيدًا.`);
        }
        return;
      }

      setPendingConflicts(null);
      if (restored.length > 0) {
        setStatusMsg(`تمت استعادة ${restored.length} سجل إلى الدليل.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذرت استعادة السجلات المحددة');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSelected = async () => {
    if (!canRestore || busy || isEmpty || selectedItems.length === 0) return;
    setErrorMsg('');
    setStatusMsg('');
    setShowEmptyConfirm(false);

    const localConflicts = findTrashRestoreConflicts(selectedItems, activeContacts);
    if (localConflicts.length > 0) {
      setPendingConflicts({
        itemsToRestore: selectedItems,
        conflicts: localConflicts,
      });
      return;
    }

    await executeRestore(selectedItems, false);
  };

  const handleConfirmEmptyTrash = async () => {
    if (!canEmptyTrash || busy || isEmpty) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    setPendingConflicts(null);
    try {
      const deletedCount = await emptyEntireTrash(account);
      setItems([]);
      setSelectedIds(new Set());
      setExpandedGroupIds(new Set());
      setShowEmptyConfirm(false);
      syncCount(0);
      setStatusMsg(`تم إفراغ سلة المحذوفات وحذف ${deletedCount} سجل نهائيًا.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إفراغ سلة المحذوفات');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="w-[90vw] max-w-full h-auto rounded-2xl border theme-border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: Title ONLY (no count) */}
        <div className="sticky top-0 z-10 shrink-0 theme-surface flex items-center justify-between border-b theme-border px-5 py-3.5 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="simplified-arabic-title text-lg font-bold truncate">سلة المحذوفات</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-elevated theme-muted-text hover:opacity-80 transition-opacity shrink-0"
            aria-label="إغلاق"
            title="إغلاق"
            data-tooltip="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Icon-Only Toolbar directly below title + Total count */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b theme-border theme-elevated px-5 py-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || busy || isEmpty || !canRestore}
              onClick={toggleSelectAll}
              title="تحديد الكل"
              data-tooltip="تحديد الكل"
              aria-label="تحديد الكل"
              aria-pressed={allSelected}
              className={`min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl border transition-opacity disabled:opacity-40 hover:opacity-90 ${
                allSelected
                  ? 'border-[var(--app-primary-strong)] theme-accent-soft text-[var(--app-primary-strong)]'
                  : 'theme-border theme-surface'
              }`}
            >
              {allSelected ? (
                <Icon name="check-square" className="h-5 w-5" />
              ) : (
                <Icon name="square" className="h-5 w-5" />
              )}
            </button>

            <button
              type="button"
              disabled={loading || busy || isEmpty || !canRestore || selectedIds.size === 0}
              onClick={() => void handleRestoreSelected()}
              title="استعادة"
              data-tooltip="استعادة"
              aria-label="استعادة"
              className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl bg-[var(--app-primary-strong)] text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-40 transition-opacity"
            >
              <Icon name="rotate-ccw" className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} />
            </button>

            {canEmptyTrash && (
              <button
                type="button"
                disabled={loading || busy || isEmpty}
                onClick={() => {
                  setPendingConflicts(null);
                  setShowEmptyConfirm(true);
                }}
                title="إفراغ السلة"
                data-tooltip="إفراغ السلة"
                aria-label="إفراغ السلة"
                className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl border theme-border theme-surface text-red-600 dark:text-red-300 hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                <Icon name="trash" className="h-5 w-5" />
              </button>
            )}
          </div>

          <div className="text-sm font-semibold tabular-nums theme-muted-text px-1">
            الإجمالي: {totalCount}
          </div>
        </div>

        {/* Confirm Empty Trash Panel (plain text buttons only) */}
        {showEmptyConfirm && canEmptyTrash && !isEmpty && (
          <div
            role="alertdialog"
            aria-label="تأكيد إفراغ السلة"
            className="border-b theme-border theme-accent-soft px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0"
          >
            <p className="text-sm font-semibold tabular-nums">
              سيتم حذف {totalCount} سجل نهائيًا من سلة المحذوفات. هل تريد المتابعة؟
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmEmptyTrash()}
                className="min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
              >
                تأكيد
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowEmptyConfirm(false)}
                className="min-h-[48px] rounded-xl border theme-border theme-surface px-4 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {/* Restore Conflict Alert (plain text buttons only) */}
        {pendingConflicts && (
          <div
            role="alertdialog"
            aria-label="تنبيه وجود سجل مطابق"
            className="border-b theme-border theme-accent-soft px-5 py-3.5 space-y-3 shrink-0"
          >
            <div className="space-y-1">
              <p className="text-sm font-bold">
                يوجد سجل مطابق في الدليل ({pendingConflicts.conflicts.length})
              </p>
              <ul className="text-xs theme-muted-text space-y-1 max-h-28 overflow-y-auto">
                {pendingConflicts.conflicts.slice(0, 10).map(({ item, reason }) => (
                  <li key={item.id} className="truncate">
                    • <span className="font-semibold">{item.name}</span>: {reason}
                  </li>
                ))}
                {pendingConflicts.conflicts.length > 10 && (
                  <li className="tabular-nums">
                    • و{pendingConflicts.conflicts.length - 10} سجل آخر
                  </li>
                )}
              </ul>
              <p className="text-xs font-medium">
                هل تريد المتابعة واستعادة السجلات المحددة أم الإلغاء؟
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeRestore(pendingConflicts.itemsToRestore, true)}
                className="min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
              >
                استعادة
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingConflicts(null)}
                className="min-h-[48px] rounded-xl border theme-border theme-surface px-4 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-2.5">
          {errorMsg && (
            <div className="rounded-xl border border-red-400/50 theme-elevated px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {statusMsg && (
            <div className="rounded-xl border theme-border theme-accent-soft px-4 py-3 text-sm font-medium">
              {statusMsg}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm theme-muted-text">جارٍ التحميل...</div>
          ) : isEmpty ? (
            <div className="py-12 text-center text-sm font-semibold theme-muted-text">
              سلة المحذوفات فارغة
            </div>
          ) : (
            <div className="divide-y divide-[var(--app-border)]/30 rounded-xl border theme-border overflow-hidden">
              {groups.map((group) => {
                if (group.kind === 'bulk') {
                  const groupIds = group.items.map((it) => it.id);
                  const allGroupChecked = groupIds.every((id) => selectedIds.has(id));
                  const someGroupChecked = groupIds.some((id) => selectedIds.has(id));
                  return (
                    <BulkGroupRow
                      key={group.groupId}
                      group={group}
                      expanded={expandedGroupIds.has(group.groupId)}
                      allChecked={allGroupChecked}
                      someChecked={someGroupChecked}
                      disabled={!canRestore || busy}
                      onToggleSelect={() => toggleSelectIds(groupIds)}
                      onToggleExpand={() => toggleExpandGroup(group.groupId)}
                    />
                  );
                }

                const item = group.items[0];
                const checked = selectedIds.has(item.id);
                const address = [
                  item.governorate,
                  item.district,
                  item.subDistrict,
                  item.village,
                  item.street,
                  item.batchNumber ? `الدفعة ${item.batchNumber}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3 px-4 py-3 min-h-[48px] cursor-pointer transition-colors ${
                      checked ? 'theme-accent-soft' : 'theme-surface hover:opacity-90'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canRestore || busy}
                      onChange={() => toggleSelectIds([item.id])}
                      aria-label={`تحديد ${item.name}`}
                      className="mt-1 h-5 w-5 shrink-0 rounded accent-[var(--app-primary-strong)] cursor-pointer disabled:cursor-not-allowed"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-semibold truncate">{item.name}</div>
                      {item.phones.length > 0 && (
                        <div
                          dir="ltr"
                          className="text-xs theme-muted-text font-mono-tabular text-right truncate"
                        >
                          {item.phones.join(' | ')}
                        </div>
                      )}
                      {address && (
                        <div className="text-xs theme-muted-text truncate">{address}</div>
                      )}
                      <div className="text-[11px] theme-muted-text tabular-nums">
                        {item.deletedByName}
                        {item.deletedAt > 0
                          ? ` · ${new Date(item.deletedAt).toLocaleString('ar-YE-u-nu-latn')}`
                          : ''}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
