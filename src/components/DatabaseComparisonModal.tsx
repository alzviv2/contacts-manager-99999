import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  compareDatabasesAsync,
  type ComparisonProgressInfo,
  type DatabaseComparisonResult,
  type FieldDiffEntry,
} from '../services/databaseComparison';
import { loadAndVerifyBackupContacts } from '../services/firestoreService';
import { getAllCachedContacts } from '../services/offlineDb';
import type { BackupMetadata, Contact } from '../types/contact';

interface DatabaseComparisonModalProps {
  latestBackup: BackupMetadata | null;
  prefetchedBackupContacts?: Contact[] | null;
  onClose: () => void;
  embedded?: boolean;
  onBack?: () => void;
}

type DetailKind = 'added' | 'modified' | 'deleted';

type DetailRow =
  | {
      kind: 'modified';
      id: string;
      name: string;
      diffs: FieldDiffEntry[];
    }
  | {
      kind: 'added' | 'deleted';
      id: string;
      name: string;
      contact: Contact;
    };

const KIND_LABELS: Record<DetailKind, string> = {
  added: 'مضاف',
  modified: 'معدّل',
  deleted: 'محذوف',
};

const KIND_BADGE_CLASSES: Record<DetailKind, string> = {
  added:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  modified:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  deleted:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
};

const PAGE_SIZE = 50;

const HIDDEN_TECHNICAL_KEYS = new Set([
  'id',
  'version',
  'updatedAt',
  'updatedBy',
  'createdAt',
  'createdBy',
  'normalizedPhones',
  'deleted',
  'deletedAt',
  'deletedBy',
  'deleteReason',
]);

function formatCompactAddress(c: Contact): string {
  return [c.governorate, c.district, c.subDistrict, c.village, c.street]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' - ');
}

export const DatabaseComparisonModal: React.FC<DatabaseComparisonModalProps> = ({
  latestBackup,
  prefetchedBackupContacts,
  onClose,
  embedded = false,
  onBack,
}) => {
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<ComparisonProgressInfo>({
    phase: 'reading_local',
    label: 'جارٍ قراءة البيانات الحالية...',
    percent: 10,
    processed: 0,
    total: 0,
  });
  const [result, setResult] = useState<DatabaseComparisonResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const cancelRef = useRef(false);

  const loadDetails = useCallback(async () => {
    cancelRef.current = false;
    setLoading(true);
    setErrorMsg('');

    try {
      setProgress({
        phase: 'reading_local',
        label: 'جارٍ قراءة آخر نسخة من التخزين المحلي...',
        percent: 10,
        processed: 0,
        total: 0,
      });
      const currentContacts = await getAllCachedContacts();
      if (cancelRef.current) return;

      let backupContacts: Contact[] = [];
      if (prefetchedBackupContacts) {
        backupContacts = prefetchedBackupContacts;
      } else if (latestBackup) {
        setProgress({
          phase: 'fetching',
          label: 'جارٍ جلب بطاقات آخر نسخة احتياطية...',
          percent: 30,
          processed: 0,
          total: 0,
        });
        const check = await loadAndVerifyBackupContacts(latestBackup);
        if (cancelRef.current) return;
        if (!check.valid) {
          throw new Error(check.reason || 'تعذر قراءة بيانات آخر نسخة احتياطية.');
        }
        backupContacts = check.contacts;
      }

      const compared = await compareDatabasesAsync(currentContacts, backupContacts, {
        sourceLabel: 'الحالة الحالية',
        chunkSize: 250,
        isCancelled: () => cancelRef.current,
        onProgress: (info) => {
          if (!cancelRef.current) setProgress(info);
        },
      });
      if (cancelRef.current || !compared) return;

      setResult(compared);
      setVisibleLimit(PAGE_SIZE);
    } catch (err) {
      if (!cancelRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : 'تعذر تحميل تفاصيل التغييرات.'
        );
      }
    } finally {
      if (!cancelRef.current) {
        setLoading(false);
      }
    }
  }, [latestBackup, prefetchedBackupContacts]);

  useEffect(() => {
    void loadDetails();
    return () => {
      cancelRef.current = true;
    };
  }, [loadDetails]);

  // Only added, modified (including format-only diffs), and deleted — NO identical rows
  const detailRows = useMemo<DetailRow[]>(() => {
    if (!result) return [];
    const rows: DetailRow[] = [];

    for (const item of result.localOnly) {
      rows.push({
        kind: 'added',
        id: item.id,
        name: item.name,
        contact: item.contact,
      });
    }
    for (const item of result.modified) {
      rows.push({
        kind: 'modified',
        id: item.id,
        name: item.name,
        diffs: item.diffs,
      });
    }
    for (const item of result.formatOnly) {
      rows.push({
        kind: 'modified',
        id: item.id,
        name: item.name,
        diffs: item.diffs,
      });
    }
    for (const item of result.cloudOnly) {
      rows.push({
        kind: 'deleted',
        id: item.id,
        name: item.name,
        contact: item.contact,
      });
    }

    return rows;
  }, [result]);

  const visibleRows = detailRows.slice(0, visibleLimit);
  const hasMore = detailRows.length > visibleLimit;

  const addedCount = result?.summary.localOnlyCount ?? 0;
  const modifiedCount =
    (result?.summary.modifiedCount ?? 0) + (result?.summary.formatOnlyCount ?? 0);
  const deletedCount = result?.summary.cloudOnlyCount ?? 0;

  const innerContent = (
    <>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">
                تفاصيل التغييرات منذ آخر نسخة احتياطية
              </h2>
              {latestBackup && (
                <p className="text-xs theme-muted-text truncate mt-0.5 tabular-nums">
                  {new Date(latestBackup.createdAt).toLocaleString('ar-YE-u-nu-latn')}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 theme-muted-text hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <Icon name="alert-triangle" className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loading && (
            <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 p-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-teal-900 dark:text-teal-200">
                <span>{progress.label}</span>
                <span className="tabular-nums">{progress.percent}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-teal-100 dark:bg-teal-900/60 overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-600 dark:bg-teal-400 transition-all duration-150"
                  style={{ width: `${Math.max(5, progress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {!loading && result && (
            <>
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold pb-1">
                <span className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-emerald-800 dark:text-emerald-200 tabular-nums">
                  المضاف: {addedCount}
                </span>
                <span className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-amber-800 dark:text-amber-200 tabular-nums">
                  المعدّل: {modifiedCount}
                </span>
                <span className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1 text-rose-800 dark:text-rose-200 tabular-nums">
                  المحذوف: {deletedCount}
                </span>
              </div>

              {detailRows.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 py-8 text-center text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                  لا توجد تغييرات جديدة منذ آخر نسخة احتياطية
                </div>
              ) : (
                <div className="space-y-2.5">
                  {visibleRows.map((row) => {
                    const visibleDiffs =
                      'diffs' in row
                        ? row.diffs.filter((d) => !HIDDEN_TECHNICAL_KEYS.has(d.key))
                        : [];
                    return (
                      <div
                        key={`${row.kind}:${row.id}`}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-bold text-sm truncate min-w-0">{row.name}</div>
                          {row.kind !== 'modified' && (
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${KIND_BADGE_CLASSES[row.kind]}`}
                            >
                              {KIND_LABELS[row.kind]}
                            </span>
                          )}
                        </div>

                        {'diffs' in row ? (
                          visibleDiffs.length > 0 && (
                            <div className="space-y-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/80 text-xs">
                              {visibleDiffs.map((diff) => (
                                <div key={diff.key} className="space-y-1">
                                  <div className="font-semibold">{diff.label}</div>
                                  <div className="space-y-0.5 text-slate-700 dark:text-slate-300">
                                    <div>
                                      <span className="font-medium">النسخة الاحتياطية: </span>
                                      <span dir={diff.isPhoneField ? 'ltr' : undefined} className="break-words whitespace-pre-wrap">
                                        {diff.cloudValue}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="font-medium">الحالي: </span>
                                      <span dir={diff.isPhoneField ? 'ltr' : undefined} className="break-words whitespace-pre-wrap">
                                        {diff.localValue}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )
                        ) : (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs theme-muted-text pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                            {row.contact.phones?.length > 0 && (
                              <span className="inline-flex items-center gap-1 tabular-nums" dir="ltr">
                                <Icon name="phone" className="h-3.5 w-3.5 shrink-0" />
                                <span>{row.contact.phones.join(' ، ')}</span>
                              </span>
                            )}
                            {formatCompactAddress(row.contact) && (
                              <span className="inline-flex items-center gap-1">
                                <Icon name="map-pin" className="h-3.5 w-3.5 shrink-0" />
                                <span>{formatCompactAddress(row.contact)}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {hasMore && (
                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                        className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        عرض المزيد ({detailRows.length - visibleLimit} متبقية)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-700 px-5 py-3 shrink-0 text-xs theme-muted-text">
          <span>للقراءة فقط — لا يتم تعديل أو حذف أو إنشاء أي بيانات تلقائيًا</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            إغلاق
          </button>
        </div>
    </>
  );

  if (embedded) {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden" dir="rtl">
        {innerContent}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      dir="rtl"
    >
      <div className="w-[95vw] max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 theme-surface shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden">
        {innerContent}
      </div>
    </div>
  );
};
