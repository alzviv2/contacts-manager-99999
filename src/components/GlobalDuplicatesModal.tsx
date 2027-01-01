import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  pruneDeletedContactsFromResult,
  scanGlobalDuplicatesAsync,
  type DuplicateFilterCategory,
  type DuplicateType,
  type GlobalDuplicatesScanResult,
  type ScanProgressInfo,
} from '../services/comprehensiveDuplicates';
import { deleteDuplicateContacts } from '../services/firestoreService';
import { PermissionService } from '../services/permissionService';
import type { Contact, UserAccount } from '../types/contact';

interface GlobalDuplicatesModalProps {
  account: UserAccount;
  contacts: Contact[];
  onOpenContact: (contact: Contact) => void;
  onContactsDeleted: (removedIds: string[]) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
  onBack?: () => void;
  embedded?: boolean;
  onSummaryCountChange?: (label: string | null) => void;
}

const TYPE_LABELS: Record<DuplicateType, string> = {
  name: 'أسماء',
  phone: 'أرقام',
  full_card: 'بطاقة كاملة',
};

const TYPE_BADGE_CLASSES: Record<DuplicateType, string> = {
  full_card:
    'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
  phone:
    'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300',
  name:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
};

const FILTER_TABS: Array<{ id: DuplicateFilterCategory; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'name', label: 'أسماء' },
  { id: 'phone', label: 'أرقام' },
  { id: 'full_card', label: 'بطاقة كاملة' },
];

export const GlobalDuplicatesModal: React.FC<GlobalDuplicatesModalProps> = ({
  account,
  contacts,
  onOpenContact,
  onContactsDeleted,
  onToast,
  onClose,
  onBack,
  embedded = false,
  onSummaryCountChange,
}) => {
  const isAuthorized =
    PermissionService.isSuperAdmin(account) &&
    PermissionService.can(account, 'settings.global_duplicates');

  const [scanning, setScanning] = useState(true);
  const [progress, setProgress] = useState<ScanProgressInfo>({
    percent: 0,
    processed: 0,
    total: contacts.length,
  });
  const [scanResult, setScanResult] = useState<GlobalDuplicatesScanResult | null>(null);
  const [activeFilter, setActiveFilter] = useState<DuplicateFilterCategory>('all');
  // Strictly individual manual selection; nothing selected by default
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [visibleGroupsLimit, setVisibleGroupsLimit] = useState(40);
  const cancelRef = useRef(false);
  const initialContactsRef = useRef<Contact[]>(contacts);

  const runScan = useCallback(
    async (sourceContacts: Contact[]) => {
      if (!isAuthorized) {
        setScanning(false);
        setScanResult(null);
        return;
      }
      cancelRef.current = false;
      setScanning(true);
      setErrorMsg('');
      setSelectedIds(new Set());
      setProgress({
        percent: 0,
        processed: 0,
        total: sourceContacts.length,
      });
      const res = await scanGlobalDuplicatesAsync(sourceContacts, {
        chunkSize: 250,
        isCancelled: () => cancelRef.current,
        onProgress: (info) => {
          if (!cancelRef.current) setProgress(info);
        },
      });
      if (cancelRef.current || !res) return;
      setScanResult(res);
      setVisibleGroupsLimit(40);
      setScanning(false);
    },
    [isAuthorized]
  );

  useEffect(() => {
    void runScan(initialContactsRef.current);
    return () => {
      cancelRef.current = true;
    };
  }, [runScan]);

  const contactById = useMemo(() => {
    const map = new Map<string, Contact>();
    if (scanResult) {
      for (const g of scanResult.groups) {
        for (const c of g.contacts) {
          map.set(c.id, c);
        }
      }
    }
    return map;
  }, [scanResult]);

  const filteredGroups = useMemo(() => {
    if (!scanResult) return [];
    if (activeFilter === 'all') return scanResult.groups;
    return scanResult.groups.filter((g) => g.type === activeFilter);
  }, [scanResult, activeFilter]);

  const displayedGroups = useMemo(
    () => filteredGroups.slice(0, visibleGroupsLimit),
    [filteredGroups, visibleGroupsLimit]
  );

  const toggleSingleCard = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    if (!isAuthorized || deleting || selectedIds.size === 0) return;
    const targets: Contact[] = [];
    for (const id of selectedIds) {
      const found = contactById.get(id);
      if (found) targets.push(found);
    }
    if (targets.length === 0) {
      setShowConfirmDelete(false);
      setSelectedIds(new Set());
      return;
    }

    setDeleting(true);
    setErrorMsg('');
    try {
      const deletedCount = await deleteDuplicateContacts(account, targets);
      const removedIds = targets.map((c) => c.id);
      const deletedSet = new Set(removedIds);

      setScanResult((prev) => (prev ? pruneDeletedContactsFromResult(prev, deletedSet) : prev));
      setSelectedIds(new Set());
      setShowConfirmDelete(false);
      onContactsDeleted(removedIds);
      onToast(`تم نقل ${deletedCount} بطاقة إلى سلة المحذوفات`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر نقل البطاقات المحددة إلى سلة المحذوفات');
      setShowConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!embedded || !onSummaryCountChange) return;
    if (scanning || !scanResult) {
      onSummaryCountChange(null);
    } else {
      onSummaryCountChange(
        `المجموعات: ${scanResult.summary.totalGroups} · المكررة: ${scanResult.summary.duplicateCardsCount}`
      );
    }
  }, [embedded, onSummaryCountChange, scanResult, scanning]);

  if (!isAuthorized) {
    return null;
  }

  const content = (
    <div
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden'
          : 'w-[94vw] max-w-4xl rounded-2xl border theme-border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Header (hidden when embedded in unified hub) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-3 border-b theme-border px-4 sm:px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} disabled={deleting} />}
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl theme-accent-soft text-[var(--app-primary-strong)] shrink-0">
              <Icon name="layers" size={20} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">بحث التكرار الشامل</h2>
              <p className="text-xs theme-muted-text truncate">
                فحص تكرار الأسماء والأرقام والبطاقة كاملة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanning || deleting}
              onClick={() => void runScan(contacts)}
              data-tooltip="إعادة الفحص"
              aria-label="إعادة الفحص"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border theme-border theme-elevated hover:opacity-90 disabled:opacity-50"
            >
              <Icon name="refresh-cw" size={18} className={scanning ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              data-tooltip="إغلاق"
              aria-label="إغلاق"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border theme-border hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Icon name="x" size={20} />
            </button>
          </div>
        </div>
      )}

        {/* Summary & Filters */}
        <div className="border-b theme-border px-4 sm:px-6 py-3 space-y-3 shrink-0">
          {scanResult && !scanning && (
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl border theme-border theme-elevated px-3 py-2">
                <div className="text-[11px] theme-muted-text">إجمالي المجموعات</div>
                <div className="text-base font-bold tabular-nums">{scanResult.summary.totalGroups}</div>
              </div>
              <div className="rounded-xl border theme-border theme-elevated px-3 py-2">
                <div className="text-[11px] theme-muted-text">عدد البطاقات المكررة</div>
                <div className="text-base font-bold tabular-nums text-[var(--app-primary-strong)]">
                  {scanResult.summary.duplicateCardsCount}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar" dir="rtl">
            {FILTER_TABS.map((tab) => {
              const count = !scanResult
                ? 0
                : tab.id === 'all'
                ? scanResult.summary.totalGroups
                : tab.id === 'name'
                ? scanResult.summary.nameGroups
                : tab.id === 'phone'
                ? scanResult.summary.phoneGroups
                : scanResult.summary.fullCardGroups;
              const isActive = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setActiveFilter(tab.id);
                    setVisibleGroupsLimit(40);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
                    isActive
                      ? 'border-[var(--app-primary-strong)] bg-[var(--app-primary-strong)] text-[var(--app-on-accent)]'
                      : 'theme-border theme-elevated hover:opacity-90'
                  }`}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
            {scanResult && !scanning && (
              <span className="shrink-0 whitespace-nowrap text-[11px] theme-muted-text mr-auto tabular-nums">
                فحص {scanResult.summary.scannedContacts} بطاقة ({scanResult.summary.durationMs} مللي ثانية)
              </span>
            )}
            {embedded && (
              <button
                type="button"
                disabled={scanning || deleting}
                onClick={() => void runScan(contacts)}
                data-tooltip="إعادة الفحص"
                aria-label="إعادة الفحص"
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border theme-border theme-elevated px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <Icon name="refresh-cw" size={14} className={scanning ? 'animate-spin' : ''} />
                <span>إعادة الفحص</span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-3">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {scanning ? (
            <div className="py-12 space-y-4 max-w-md mx-auto text-center">
              <div className="text-sm font-bold">جارٍ فحص التكرار الشامل...</div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--app-primary-strong)] transition-all duration-150"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
              <div className="text-xs theme-muted-text tabular-nums">
                {progress.percent}% · {progress.processed} / {progress.total} بطاقة
              </div>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Icon name="check-circle" size={32} className="mx-auto text-[#009B72]" />
              <div className="text-sm font-bold">لا توجد تكرارات ضمن هذا التصنيف</div>
              <div className="text-xs theme-muted-text">
                تم فحص الأسماء والأرقام والبطاقة كاملة دون العثور على تكرار.
              </div>
            </div>
          ) : (
            <>
              {displayedGroups.map((group) => (
                <article
                  key={group.id}
                  className="rounded-2xl border theme-border theme-elevated/40 p-3.5 sm:p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-bold ${TYPE_BADGE_CLASSES[group.type]}`}
                      >
                        {TYPE_LABELS[group.type]}
                      </span>
                      <span className="inline-flex items-center rounded-lg bg-[var(--app-primary-strong)] text-[var(--app-on-accent)] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                        {group.repeatCount} بطاقات
                      </span>
                      <span className="text-xs theme-muted-text break-words">
                        {group.matchLabel}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {group.contacts.map((c) => {
                      const isChecked = selectedIds.has(c.id);
                      return (
                        <div
                          key={c.id}
                          className={`rounded-xl border p-2.5 sm:p-3 flex items-center justify-between gap-2 transition-colors ${
                            isChecked
                              ? 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/25'
                              : 'theme-border theme-surface'
                          }`}
                        >
                          <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSingleCard(c.id)}
                              aria-label={`تحديد ${c.name}`}
                              className="mt-1 h-4 w-4 accent-red-600 shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold break-words">
                                  {c.name}
                                </span>
                                {c.batchNumber && (
                                  <span className="rounded border theme-border px-1.5 py-0.2 text-[10px] font-semibold tabular-nums">
                                    الدفعة {c.batchNumber}
                                  </span>
                                )}
                              </div>
                              {c.phones.length > 0 && (
                                <div
                                  dir="ltr"
                                  className="text-[11px] font-mono-tabular theme-muted-text text-right break-all"
                                >
                                  {c.phones.join(' | ')}
                                </div>
                              )}
                            </div>
                          </label>

                          <button
                            type="button"
                            onClick={() => onOpenContact(c)}
                            data-tooltip="فتح البطاقة"
                            aria-label={`فتح البطاقة ${c.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border theme-border theme-surface px-2.5 py-1.5 text-xs font-semibold hover:opacity-90 shrink-0 whitespace-nowrap"
                          >
                            <Icon name="eye" size={14} />
                            <span>فتح البطاقة</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}

              {filteredGroups.length > visibleGroupsLimit && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleGroupsLimit((prev) => prev + 40)}
                    className="rounded-xl border theme-border theme-surface px-5 py-2 text-xs font-semibold hover:opacity-90"
                  >
                    عرض المزيد ({filteredGroups.length - visibleGroupsLimit} مجموعة متبقية)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Action Bar (appears only when >= 1 card is individually selected) */}
        {selectedIds.size > 0 && (
          <div className="sticky bottom-0 z-10 border-t theme-border theme-surface px-4 sm:px-6 py-3 flex items-center justify-end gap-3 shrink-0 shadow-lg">
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setErrorMsg('');
                setShowConfirmDelete(true);
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
            >
              <Icon name="trash" size={16} />
              <span>حذف المحدد ({selectedIds.size})</span>
            </button>
          </div>
        )}

      {/* Confirmation Dialog (inline inside embedded pane or modal overlay when standalone) */}
      {showConfirmDelete && selectedIds.size > 0 && (
        <div
          className={
            embedded
              ? 'mx-3 sm:mx-4 mb-3 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/90 p-4 shadow-md space-y-3 shrink-0'
              : 'fixed inset-0 z-60 flex items-center justify-center bg-slate-900/65 p-4'
          }
          dir="rtl"
          role="alertdialog"
          aria-modal={!embedded}
          aria-labelledby="dup-delete-confirm-title"
          onClick={(e) => {
            e.stopPropagation();
            if (!embedded && !deleting) setShowConfirmDelete(false);
          }}
        >
          <div
            className={
              embedded
                ? 'space-y-3'
                : 'w-full max-w-md rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/90 p-5 shadow-2xl space-y-4'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <Icon
                name="alert-triangle"
                size={20}
                className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
              />
              <div className="space-y-1.5">
                <h3
                  id="dup-delete-confirm-title"
                  className="text-base font-bold text-amber-950 dark:text-amber-100"
                >
                  تأكيد النقل إلى سلة المحذوفات
                </h3>
                <p className="text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                  سيتم نقل (<span className="font-bold tabular-nums">{selectedIds.size}</span>) بطاقة إلى سلة المحذوفات، وليس حذفًا نهائيًا. يمكنك استعادتها لاحقًا من السلة.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-amber-300/60 dark:border-amber-800/60">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setShowConfirmDelete(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'جارٍ النقل...' : 'نقل إلى السلة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      {content}
    </div>
  );
};
