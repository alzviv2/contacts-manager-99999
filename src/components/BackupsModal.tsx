import React, { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import { DatabaseComparisonModal } from './DatabaseComparisonModal';
import { downloadBlobFile } from '../utils/browserHelpers';
import {
  BACKUP_FINGERPRINT_META_KEY,
  computeContactsSha256Hex,
  computeDatasetFingerprintAsync,
  diffFingerprintMaps,
  type BackupStateFingerprint,
} from '../services/databaseComparison';
import {
  getAllCachedContacts,
  getSyncMetaValue,
  setSyncMetaValue,
} from '../services/offlineDb';
import {
  createCloudBackup,
  deleteBackups,
  fetchBackupsList,
  fetchBackupScheduleSetting,
  loadAndVerifyBackupContacts,
  restoreContactsFromBackup,
  saveBackupScheduleSetting,
  syncLatestBackupPointer,
} from '../services/firestoreService';
import { exportContacts, type ExportFormat } from '../services/exportEngine';
import type { AppSetting, BackupMetadata, Contact, UserAccount } from '../types/contact';

type BackupDownloadFormat = 'json' | ExportFormat;

const BACKUP_DOWNLOAD_FORMATS: Array<{
  id: BackupDownloadFormat;
  label: string;
  sub: string;
  iconName: IconName;
}> = [
  { id: 'json', label: 'بيانات خام', sub: 'نسخة كاملة', iconName: 'file-json' },
  { id: 'xlsx', label: 'إكسل', sub: 'جدول إكسل', iconName: 'file-spreadsheet' },
  { id: 'csv', label: 'جدول نصي', sub: 'فواصل نصية', iconName: 'file-text' },
  { id: 'vcf', label: 'VCF', sub: 'جهات اتصال', iconName: 'contact' },
  { id: 'html', label: 'صفحة ويب', sub: 'تقرير للعرض', iconName: 'globe' },
];

interface BackupsModalProps {
  account: UserAccount;
  currentContacts: Contact[];
  initialFocusSection?: 'create' | 'restore' | 'restore_latest';
  onClose: () => void;
  onBack?: () => void;
  dockedInGear?: boolean;
}

export const BackupsModal: React.FC<BackupsModalProps> = ({
  account,
  currentContacts,
  initialFocusSection,
  onClose,
  onBack,
  dockedInGear = false,
}) => {
  const createSectionRef = useRef<HTMLFormElement | null>(null);
  const restoreSectionRef = useRef<HTMLDivElement | null>(null);
  const confirmRestoreRef = useRef<HTMLDivElement | null>(null);
  const initialFocusAppliedRef = useRef(false);
  const [preparingLatestRestore, setPreparingLatestRestore] = useState(false);
  const [backups, setBackups] = useState<BackupMetadata[]>([]);
  const [backupName, setBackupName] = useState('');
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [frequency, setFrequency] = useState<AppSetting['frequency']>('daily');
  const [retentionCount, setRetentionCount] = useState(7);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState('');
  const [confirmRestore, setConfirmRestore] = useState<{
    backup: BackupMetadata;
    contacts: Contact[];
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Backup status comparison state (read-only, minimal cloud reads)
  const [checkingChanges, setCheckingChanges] = useState(false);
  const [backupCheckResult, setBackupCheckResult] = useState<{
    hasChanges: boolean;
    backup: BackupMetadata | null;
    addedCount: number;
    modifiedCount: number;
    deletedCount: number;
    prefetchedBackupContacts: Contact[] | null;
  } | null>(null);
  const [showDbComparisonModal, setShowDbComparisonModal] = useState(false);

  // Backup deletion states
  const [selectedBackupIds, setSelectedBackupIds] = useState<Set<string>>(new Set());
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<'none' | 'all' | 'selected' | 'single'>('none');
  const [singleDeleteTarget, setSingleDeleteTarget] = useState<BackupMetadata | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Multi-format download dialog state
  const [downloadTargetBackup, setDownloadTargetBackup] = useState<BackupMetadata | null>(null);
  const [downloadFormat, setDownloadFormat] = useState<BackupDownloadFormat>('xlsx');
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [list, sched] = await Promise.all([
        fetchBackupsList(),
        fetchBackupScheduleSetting(),
      ]);
      setBackups(list);
      if (list.length > 0) {
        // Ensure Firestore rules pointer locks the newest backup even for pre-existing backups
        void syncLatestBackupPointer(account);
      }
      if (sched) {
        setAutoEnabled(sched.autoBackupEnabled);
        setFrequency(sched.frequency);
        setRetentionCount(sched.retentionCount);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل النسخ الاحتياطية');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (loading || !initialFocusSection || initialFocusAppliedRef.current) return;
    initialFocusAppliedRef.current = true;
    if (initialFocusSection === 'restore_latest') {
      if (backups.length === 0) {
        setErrorMsg('لا توجد نسخ احتياطية محفوظة للاستعادة منها.');
        window.requestAnimationFrame(() => {
          restoreSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        return;
      }
      const newest = backups.reduce((latest, candidate) =>
        candidate.createdAt > latest.createdAt ? candidate : latest
      );
      setPreparingLatestRestore(true);
      void (async () => {
        try {
          const check = await loadAndVerifyBackupContacts(newest);
          if (!check.valid) {
            setErrorMsg(check.reason || 'لا يمكن استعادة نسخة تالفة');
            return;
          }
          setConfirmRestore({ backup: newest, contacts: check.contacts });
          window.requestAnimationFrame(() => {
            confirmRestoreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة آخر نسخة احتياطية');
        } finally {
          setPreparingLatestRestore(false);
        }
      })();
      return;
    }
    const target =
      initialFocusSection === 'restore' ? restoreSectionRef.current : createSectionRef.current;
    if (target) {
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [initialFocusSection, loading, backups]);

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setVerifyMsg('');
    setCreating(true);
    try {
      const label =
        backupName.trim() ||
        `نسخة يدوية ${new Date().toLocaleDateString('ar-YE-u-nu-latn')} ${new Date().toLocaleTimeString('ar-YE-u-nu-latn')}`;
      const freshLocal = await getAllCachedContacts().catch(() => currentContacts);
      const created = await createCloudBackup(account, freshLocal, label, 'manual');
      setBackups((prev) => [created, ...prev]);
      setBackupName('');
      // Cache fingerprint of the just-created backup for zero-read future checks
      void (async () => {
        try {
          const fp = await computeDatasetFingerprintAsync(freshLocal);
          if (fp) {
            const record: BackupStateFingerprint = {
              backupId: created.id,
              backupCreatedAt: created.createdAt,
              checksum: created.checksum,
              overallHash: fp.overallHash,
              contactCount: fp.contactCount,
              contactHashes: fp.contactHashes,
            };
            await setSyncMetaValue(BACKUP_FINGERPRINT_META_KEY, JSON.stringify(record));
          }
        } catch {
          // Non-blocking local cache write
        }
      })();
      if (backupCheckResult) {
        setBackupCheckResult({
          hasChanges: false,
          backup: created,
          addedCount: 0,
          modifiedCount: 0,
          deletedCount: 0,
          prefetchedBackupContacts: null,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    setErrorMsg('');
    try {
      await saveBackupScheduleSetting(account, {
        autoBackupEnabled: autoEnabled,
        frequency,
        retentionCount,
      });
      setVerifyMsg('تم حفظ جدول النسخ الاحتياطي التلقائي بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الجدول');
    } finally {
      setSavingSchedule(false);
    }
  };

  const readCachedBackupFingerprint = async (
    backupId: string
  ): Promise<BackupStateFingerprint | null> => {
    try {
      const raw = await getSyncMetaValue(BACKUP_FINGERPRINT_META_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as BackupStateFingerprint;
      if (
        parsed &&
        parsed.backupId === backupId &&
        typeof parsed.overallHash === 'string' &&
        parsed.contactHashes &&
        typeof parsed.contactHashes === 'object'
      ) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  };

  const writeCachedBackupFingerprint = async (fp: BackupStateFingerprint): Promise<void> => {
    try {
      await setSyncMetaValue(BACKUP_FINGERPRINT_META_KEY, JSON.stringify(fp));
    } catch {
      // Non-blocking local optimization cache
    }
  };

  const handleCompareDb = async () => {
    setCheckingChanges(true);
    setErrorMsg('');
    setVerifyMsg('');
    try {
      // Always read the latest local contacts directly from local storage
      const freshLocal = await getAllCachedContacts();
      const latestBackup = backups.length > 0 ? backups[0] : null;

      if (!latestBackup) {
        setBackupCheckResult({
          hasChanges: freshLocal.length > 0,
          backup: null,
          addedCount: freshLocal.length,
          modifiedCount: 0,
          deletedCount: 0,
          prefetchedBackupContacts: null,
        });
        return;
      }

      const currentFp = await computeDatasetFingerprintAsync(freshLocal);
      if (!currentFp) return;

      // 1. Zero-cloud-read check using locally stored per-backup hash fingerprint
      const cachedFp = await readCachedBackupFingerprint(latestBackup.id);
      if (cachedFp) {
        if (cachedFp.overallHash === currentFp.overallHash) {
          setBackupCheckResult({
            hasChanges: false,
            backup: latestBackup,
            addedCount: 0,
            modifiedCount: 0,
            deletedCount: 0,
            prefetchedBackupContacts: null,
          });
          return;
        }
        const diff = diffFingerprintMaps(currentFp.contactHashes, cachedFp.contactHashes);
        setBackupCheckResult({
          hasChanges: diff.hasChanges,
          backup: latestBackup,
          addedCount: diff.addedCount,
          modifiedCount: diff.modifiedCount,
          deletedCount: diff.deletedCount,
          prefetchedBackupContacts: null,
        });
        return;
      }

      // 2. Zero-chunk-read check against stored BackupMetadata SHA-256 checksum
      if (latestBackup.checksum) {
        try {
          const currentChecksum = await computeContactsSha256Hex(freshLocal);
          if (currentChecksum === latestBackup.checksum) {
            await writeCachedBackupFingerprint({
              backupId: latestBackup.id,
              backupCreatedAt: latestBackup.createdAt,
              checksum: latestBackup.checksum,
              overallHash: currentFp.overallHash,
              contactCount: currentFp.contactCount,
              contactHashes: currentFp.contactHashes,
            });
            setBackupCheckResult({
              hasChanges: false,
              backup: latestBackup,
              addedCount: 0,
              modifiedCount: 0,
              deletedCount: 0,
              prefetchedBackupContacts: null,
            });
            return;
          }
        } catch {
          // Fall through to one-time chunk read if crypto.subtle unavailable
        }
      }

      // 3. One-time read of latest backup chunks to build and cache its hash fingerprint
      const check = await loadAndVerifyBackupContacts(latestBackup);
      if (!check.valid) {
        setErrorMsg(check.reason || 'تعذر قراءة آخر نسخة احتياطية للمقارنة.');
        return;
      }
      const backupFp = await computeDatasetFingerprintAsync(check.contacts);
      if (!backupFp) return;

      await writeCachedBackupFingerprint({
        backupId: latestBackup.id,
        backupCreatedAt: latestBackup.createdAt,
        checksum: latestBackup.checksum,
        overallHash: backupFp.overallHash,
        contactCount: backupFp.contactCount,
        contactHashes: backupFp.contactHashes,
      });

      const diff = diffFingerprintMaps(currentFp.contactHashes, backupFp.contactHashes);
      setBackupCheckResult({
        hasChanges: diff.hasChanges,
        backup: latestBackup,
        addedCount: diff.addedCount,
        modifiedCount: diff.modifiedCount,
        deletedCount: diff.deletedCount,
        prefetchedBackupContacts: check.contacts,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر فحص التغييرات منذ آخر نسخة احتياطية.');
    } finally {
      setCheckingChanges(false);
    }
  };

  const handleCreateBackupFromComparison = async () => {
    setErrorMsg('');
    setVerifyMsg('');
    setCreating(true);
    try {
      const freshLocal = await getAllCachedContacts().catch(() => currentContacts);
      const label = `نسخة يدوية ${new Date().toLocaleDateString('ar-YE-u-nu-latn')} ${new Date().toLocaleTimeString('ar-YE-u-nu-latn')}`;
      const created = await createCloudBackup(account, freshLocal, label, 'manual');
      setBackups((prev) => [created, ...prev]);
      const fp = await computeDatasetFingerprintAsync(freshLocal);
      if (fp) {
        await writeCachedBackupFingerprint({
          backupId: created.id,
          backupCreatedAt: created.createdAt,
          checksum: created.checksum,
          overallHash: fp.overallHash,
          contactCount: fp.contactCount,
          contactHashes: fp.contactHashes,
        });
      }
      setBackupCheckResult({
        hasChanges: false,
        backup: created,
        addedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        prefetchedBackupContacts: null,
      });
      setVerifyMsg('تم إنشاء نسخة احتياطية جديدة بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية');
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadBackup = async (
    backup: BackupMetadata,
    format: BackupDownloadFormat
  ) => {
    setErrorMsg('');
    setVerifyMsg('');
    setDownloadingBackup(true);
    try {
      const check = await loadAndVerifyBackupContacts(backup);
      if (!check.valid) {
        setErrorMsg(check.reason || 'النسخة غير سليمة');
        return;
      }
      const safeBackupName = backup.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'backup';
      if (format === 'json') {
        const payload = JSON.stringify(
          {
            metadata: backup,
            contacts: check.contacts,
          },
          null,
          2
        );
        const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
        downloadBlobFile(blob, `${safeBackupName}.json`);
        setVerifyMsg(`تم تنزيل النسخة (${backup.name}) بصيغة بيانات كاملة بنجاح.`);
      } else {
        await exportContacts(check.contacts, format, safeBackupName);
        const formatLabel = BACKUP_DOWNLOAD_FORMATS.find((f) => f.id === format)?.label || format;
        setVerifyMsg(
          `تم تنزيل النسخة (${backup.name}) بصيغة ${formatLabel} (${check.contacts.length} جهة اتصال).`
        );
      }
      setDownloadTargetBackup(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تنزيل النسخة');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleVerifyIntegrity = async (backup: BackupMetadata) => {
    setErrorMsg('');
    setVerifyMsg('');
    try {
      const check = await loadAndVerifyBackupContacts(backup);
      if (check.valid) {
        setVerifyMsg(`تم فحص سلامة النسخة (${backup.name}): سليمة 100% (${check.contacts.length} جهة اتصال).`);
      } else {
        setErrorMsg(check.reason || 'فشل فحص السلامة');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل الفحص');
    }
  };

  const handlePrepareRestore = async (backup: BackupMetadata) => {
    setErrorMsg('');
    setVerifyMsg('');
    try {
      const check = await loadAndVerifyBackupContacts(backup);
      if (!check.valid) {
        setErrorMsg(check.reason || 'لا يمكن استعادة نسخة تالفة');
        return;
      }
      setConfirmRestore({ backup, contacts: check.contacts });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة النسخة');
    }
  };

  const handleConfirmRestore = async () => {
    if (!confirmRestore) return;
    setRestoring(true);
    setErrorMsg('');
    try {
      await restoreContactsFromBackup(
        account,
        confirmRestore.backup,
        confirmRestore.contacts,
        currentContacts
      );
      setVerifyMsg(`تمت استعادة النسخة (${confirmRestore.backup.name}) بنجاح.`);
      setConfirmRestore(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشلت استعادة النسخة');
    } finally {
      setRestoring(false);
    }
  };

  // Latest backup (by createdAt) is automatically protected from deletion
  const latestBackup =
    backups.length > 0
      ? backups.reduce((newest, candidate) =>
          candidate.createdAt > newest.createdAt ? candidate : newest
        )
      : null;
  const latestBackupId = latestBackup?.id ?? null;
  const deletableBackups = latestBackupId
    ? backups.filter((b) => b.id !== latestBackupId)
    : backups;

  const handleExecuteDeleteBackups = async () => {
    setDeleting(true);
    setErrorMsg('');
    setVerifyMsg('');
    try {
      let targetIds: string[] = [];
      if (confirmDeleteMode === 'all') {
        targetIds = backups.map((b) => b.id);
      } else if (confirmDeleteMode === 'selected') {
        targetIds = Array.from(selectedBackupIds);
      } else if (confirmDeleteMode === 'single' && singleDeleteTarget) {
        targetIds = [singleDeleteTarget.id];
      }
      if (targetIds.length === 0) return;

      const deleteRes = await deleteBackups(account, targetIds);
      const removedSet = new Set(
        deleteRes.latestBackupId
          ? targetIds.filter((id) => id !== deleteRes.latestBackupId)
          : targetIds
      );
      if (deleteRes.deletedCount > 0) {
        setBackups((prev) => prev.filter((b) => !removedSet.has(b.id)));
      }
      setSelectedBackupIds(new Set());
      setConfirmDeleteMode('none');
      setSingleDeleteTarget(null);

      if (deleteRes.keptLatestBackup) {
        if (deleteRes.deletedCount > 0) {
          setVerifyMsg(
            `تم حذف ${deleteRes.deletedCount} نسخة احتياطية. تم الاحتفاظ بآخر نسخة احتياطية.`
          );
        } else {
          setVerifyMsg('لا يمكن حذف آخر نسخة احتياطية.');
        }
      } else {
        setVerifyMsg(`تم بنجاح حذف ${deleteRes.deletedCount} نسخة احتياطية.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل حذف النسخ الاحتياطية');
    } finally {
      setDeleting(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} بايت`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} ميجابايت`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4" dir="rtl">
      {dockedInGear && showDbComparisonModal && backupCheckResult ? (
        <div className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
          <DatabaseComparisonModal
            embedded
            latestBackup={backupCheckResult.backup}
            prefetchedBackupContacts={backupCheckResult.prefetchedBackupContacts}
            onBack={() => setShowDbComparisonModal(false)}
            onClose={() => {
              setShowDbComparisonModal(false);
              onClose();
            }}
          />
        </div>
      ) : dockedInGear && downloadTargetBackup ? (
        <div className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-5 py-3.5 gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <SettingsBackButton onClick={() => setDownloadTargetBackup(null)} />
              <div className="min-w-0">
                <h3 className="text-base font-bold truncate">تنزيل النسخة الاحتياطية</h3>
                <p className="text-xs theme-muted-text truncate mt-0.5">
                  {downloadTargetBackup.name} ({downloadTargetBackup.kind === 'auto' ? 'نسخ تلقائي' : 'نسخ يدوي'} · {downloadTargetBackup.contactCount} جهة)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDownloadTargetBackup(null);
                onClose();
              }}
              className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              data-tooltip="إغلاق"
              aria-label="إغلاق"
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 overflow-y-auto flex-1 space-y-4">
            <div>
              <label className="block text-xs font-semibold mb-2">
                اختر صيغة التنزيل (نفس صيغ الاستيراد والتصدير والنسخ الكامل):
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {BACKUP_DOWNLOAD_FORMATS.map(({ id, label, sub, iconName }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDownloadFormat(id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-2 text-xs font-semibold transition-colors ${
                      downloadFormat === id
                        ? 'border-teal-700 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon name={iconName} className="h-4 w-4" />
                    <span>{label}</span>
                    <span className="text-[10px] font-normal opacity-75">{sub}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-700 pt-4">
              <button
                type="button"
                onClick={() => setDownloadTargetBackup(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-medium"
              >
                رجوع
              </button>
              <button
                type="button"
                disabled={downloadingBackup}
                onClick={() => void handleDownloadBackup(downloadTargetBackup, downloadFormat)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Icon name="download" className="h-3.5 w-3.5" />
                <span>
                  {downloadingBackup ? 'جارٍ التجهيز...' : `تنزيل (${downloadFormat.toUpperCase()})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
      <div className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-6 py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="text-lg font-bold truncate">النسخ الاحتياطية</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 theme-muted-text hover:bg-slate-100 dark:hover:bg-slate-800"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          {verifyMsg && (
            <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800 flex items-center gap-2">
              <Icon name="check-circle" className="h-4 w-4 shrink-0" />
              <span>{verifyMsg}</span>
            </div>
          )}

          {/* Manual Backup */}
          <form
            ref={createSectionRef}
            onSubmit={handleCreateManual}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={backupName}
              onChange={(e) => setBackupName(e.target.value)}
              placeholder="اسم النسخة الاحتياطية (اختياري)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Icon name="hard-drive" className="h-4 w-4" />
              <span>{creating ? 'جارٍ الحفظ...' : `إنشاء نسخة الآن (${currentContacts.length})`}</span>
            </button>
          </form>

          {/* Auto Backup Schedule */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">جدولة النسخ التلقائي</h3>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoEnabled}
                  onChange={(e) => setAutoEnabled(e.target.checked)}
                  className="accent-teal-700 h-4 w-4"
                />
                <span>تفعيل النسخ التلقائي</span>
              </label>

              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as AppSetting['frequency'])}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-1.5 text-sm"
              >
                <option value="daily">يومياً</option>
                <option value="weekly">أسبوعياً</option>
                <option value="monthly">شهرياً</option>
              </select>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-600 dark:text-slate-300">الاحتفاظ بآخر:</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={retentionCount}
                  onChange={(e) => setRetentionCount(Number(e.target.value) || 7)}
                  className="w-16 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2 py-1 text-sm tabular-nums"
                />
                <span className="text-xs text-slate-600 dark:text-slate-300">نسخ</span>
              </div>

              <button
                type="button"
                disabled={savingSchedule}
                onClick={handleSaveSchedule}
                className="rounded-lg border border-teal-700 px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
              >
                {savingSchedule ? 'جارٍ الحفظ...' : 'حفظ الجدول'}
              </button>
            </div>
          </div>

          {/* Database Comparison Tool */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">فحص الداتا والتحقق (محلي وسحابي)</h3>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={checkingChanges}
                onClick={() => void handleCompareDb()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
              >
                <Icon name="database" className="h-4 w-4" />
                <span>
                  {checkingChanges
                    ? 'جارٍ التحقق...'
                    : 'مقارنة قاعدة البيانات المحلية بالسحابية'}
                </span>
              </button>
            </div>

            {backupCheckResult && !backupCheckResult.hasChanges && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 px-4 py-3 text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-2.5">
                <Icon name="check-circle" className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {backupCheckResult.backup
                    ? `لا توجد تغييرات جديدة منذ آخر نسخة احتياطية (${new Date(backupCheckResult.backup.createdAt).toLocaleString('ar-YE-u-nu-latn')})`
                    : 'لا توجد تغييرات جديدة'}
                </span>
              </div>
            )}

            {backupCheckResult && backupCheckResult.hasChanges && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/85 dark:bg-amber-950/35 px-4 py-3.5 space-y-3 text-amber-950 dark:text-amber-100">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                  <Icon name="alert-triangle" className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>توجد تغييرات جديدة منذ آخر نسخة احتياطية</span>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
                  <span>المضاف: {backupCheckResult.addedCount}</span>
                  <span>المعدّل: {backupCheckResult.modifiedCount}</span>
                  <span>المحذوف: {backupCheckResult.deletedCount}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => void handleCreateBackupFromComparison()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Icon name="hard-drive" className="h-3.5 w-3.5" />
                    <span>{creating ? 'جارٍ الإنشاء...' : 'إنشاء نسخة احتياطية الآن'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDbComparisonModal(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/80 dark:border-amber-600 bg-white/80 dark:bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-800"
                  >
                    <span>عرض التفاصيل</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {preparingLatestRestore && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
              جارٍ تجهيز وفحص سلامة آخر نسخة احتياطية للاستعادة...
            </div>
          )}

          {confirmRestore && (
            <div
              ref={confirmRestoreRef}
              className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3"
            >
              <div className="text-sm font-bold text-amber-900">
                تأكيد استبدال البيانات الحالية
              </div>
              <p className="text-xs text-amber-800">
                سيتم استعادة النسخة «{confirmRestore.backup.name}» ({confirmRestore.contacts.length} جهة اتصال)
                واستبدال القائمة الحالية (مع حفظ السجلات المستبعدة في سلة المحذوفات). هل تود المتابعة؟
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={handleConfirmRestore}
                  className="rounded-lg bg-amber-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                >
                  {restoring ? 'جارٍ الاستعادة...' : 'تأكيد الاستعادة'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestore(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Backups List */}
          <div ref={restoreSectionRef} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                النسخ المحفوظة ({backups.length})
              </h3>
            </div>

            {/* Batch Selection & Delete Bar */}
            {backups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    disabled={deletableBackups.length === 0}
                    checked={
                      deletableBackups.length > 0 &&
                      selectedBackupIds.size === deletableBackups.length
                    }
                    onChange={(e) =>
                      setSelectedBackupIds(
                        e.target.checked
                          ? new Set(deletableBackups.map((b) => b.id))
                          : new Set()
                      )
                    }
                    className="accent-teal-700 disabled:opacity-50"
                  />
                  <span>
                    تحديد الكل ({selectedBackupIds.size} / {deletableBackups.length})
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedBackupIds.size > 0 && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDeleteMode('selected')}
                      className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2.5 py-1 text-red-700 hover:bg-red-100 font-medium"
                    >
                      <Icon name="trash" className="h-3.5 w-3.5" />
                      <span>حذف المحدد ({selectedBackupIds.size})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deleting || deletableBackups.length === 0}
                    onClick={() => setConfirmDeleteMode('all')}
                    title={
                      deletableBackups.length === 0
                        ? 'لا يمكن حذف آخر نسخة احتياطية'
                        : 'حذف جميع النسخ الأقدم مع الاحتفاظ بآخر نسخة احتياطية'
                    }
                    className="inline-flex items-center gap-1 rounded border border-red-400 bg-red-600 px-2.5 py-1 text-white hover:bg-red-700 font-medium disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                    <span>حذف جميع النسخ</span>
                  </button>
                </div>
              </div>
            )}

            {/* Delete Confirmation Banner */}
            {confirmDeleteMode !== 'none' && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-red-900">
                <span>
                  {confirmDeleteMode === 'all'
                    ? `هل تريد حذف النسخ القديمة (${deletableBackups.length} نسخة) نهائياً؟ سيتم الاحتفاظ بآخر نسخة احتياطية.`
                    : confirmDeleteMode === 'selected'
                    ? `هل تريد حذف ${selectedBackupIds.size} نسخة محددة نهائياً؟`
                    : `هل تريد حذف النسخة «${singleDeleteTarget?.name}» نهائياً؟`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteMode('none');
                      setSingleDeleteTarget(null);
                    }}
                    className="rounded border border-slate-300 bg-white px-3 py-1 text-slate-700"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleExecuteDeleteBackups()}
                    className="rounded bg-red-600 px-3 py-1 font-bold text-white hover:bg-red-700"
                  >
                    {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف النهائي'}
                  </button>
                </div>
              </div>
            )}

            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500">جارٍ التحميل...</div>
            ) : backups.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                لا توجد نسخ احتياطية محفوظة بعد.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {backups.map((b) => {
                  const isProtectedLatest = b.id === latestBackupId;
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isProtectedLatest}
                          checked={!isProtectedLatest && selectedBackupIds.has(b.id)}
                          title={
                            isProtectedLatest ? 'لا يمكن حذف آخر نسخة احتياطية' : undefined
                          }
                          onChange={(e) => {
                            if (isProtectedLatest) return;
                            setSelectedBackupIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(b.id);
                              else next.delete(b.id);
                              return next;
                            });
                          }}
                          className="mt-1 accent-teal-700 disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{b.name}</span>
                            {isProtectedLatest && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/40 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-200">
                                <Icon name="lock" className="h-3 w-3 shrink-0" />
                                <span>محمية — آخر نسخة</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {b.kind === 'auto' ? 'نسخ تلقائي' : 'نسخ يدوي'} ·{' '}
                            {b.contactCount} جهة · {formatBytes(b.sizeBytes)} ·{' '}
                            {new Date(b.createdAt).toLocaleString('ar-YE-u-nu-latn')}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleVerifyIntegrity(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Icon name="shield-check" className="h-3.5 w-3.5 text-teal-700" />
                          <span>فحص السلامة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDownloadTargetBackup(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Icon name="download" className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                          <span>تنزيل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrepareRestore(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50"
                        >
                          <Icon name="rotate-ccw" className="h-3.5 w-3.5" />
                          <span>استعادة</span>
                        </button>
                        <button
                          type="button"
                          disabled={isProtectedLatest}
                          title={
                            isProtectedLatest ? 'لا يمكن حذف آخر نسخة احتياطية' : undefined
                          }
                          data-tooltip={
                            isProtectedLatest ? 'لا يمكن حذف آخر نسخة احتياطية' : undefined
                          }
                          onClick={() => {
                            if (isProtectedLatest) return;
                            setSingleDeleteTarget(b);
                            setConfirmDeleteMode('single');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                        >
                          <Icon name="trash" className="h-3.5 w-3.5 text-red-600" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {!dockedInGear && downloadTargetBackup && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4" dir="rtl">
            <div className="w-[90vw] max-w-full h-auto rounded-2xl border border-slate-200 dark:border-slate-700 theme-surface shadow-2xl overflow-y-auto max-h-[90dvh]">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-5 py-3.5">
                <div>
                  <h3 className="text-base font-bold">تنزيل النسخة الاحتياطية</h3>
                  <p className="text-xs theme-muted-text mt-0.5">
                    {downloadTargetBackup.name} ({downloadTargetBackup.kind === 'auto' ? 'نسخ تلقائي' : 'نسخ يدوي'} · {downloadTargetBackup.contactCount} جهة)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDownloadTargetBackup(null)}
                  className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                  data-tooltip="إغلاق"
                  aria-label="إغلاق"
                >
                  <Icon name="x" className="h-4 w-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-2">
                    اختر صيغة التنزيل (نفس صيغ الاستيراد والتصدير والنسخ الكامل):
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {BACKUP_DOWNLOAD_FORMATS.map(({ id, label, sub, iconName }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDownloadFormat(id)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-2 text-xs font-semibold transition-colors ${
                          downloadFormat === id
                            ? 'border-teal-700 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon name={iconName} className="h-4 w-4" />
                        <span>{label}</span>
                        <span className="text-[10px] font-normal opacity-75">{sub}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-700 pt-4">
                  <button
                    type="button"
                    onClick={() => setDownloadTargetBackup(null)}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-medium"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={downloadingBackup}
                    onClick={() =>
                      void handleDownloadBackup(
                        downloadTargetBackup,
                        downloadFormat
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                    <span>
                      {downloadingBackup
                        ? 'جارٍ التجهيز...'
                        : `تنزيل (${downloadFormat.toUpperCase()})`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {!dockedInGear && showDbComparisonModal && backupCheckResult && (
          <DatabaseComparisonModal
            latestBackup={backupCheckResult.backup}
            prefetchedBackupContacts={backupCheckResult.prefetchedBackupContacts}
            onClose={() => setShowDbComparisonModal(false)}
          />
        )}
      </div>
      )}
    </div>
  );
};
