import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import {
  isValidHttpsApkUrl,
  WEB_APP_VERSION_CODE,
  WEB_APP_VERSION_NAME,
} from '../services/appUpdatePolicy';
import {
  cancelAndCleanupApkUpdate,
  isNativeAndroidApkUpdater,
  runApkDownloadVerifyAndInstall,
  type ApkUpdateProgressEvent,
} from '../services/apkUpdater';
import { copyTextToClipboard } from '../utils/browserHelpers';
import type { AppUpdateConfig, AppUpdateEvaluation } from '../types/contact';

interface AppUpdateNoticeModalProps {
  config: AppUpdateConfig;
  evaluation: AppUpdateEvaluation;
  installedVersionName?: string;
  installedVersionCode?: number;
  testMode?: boolean;
  onDismissOptional: () => void;
  onClosePreviewOnly: () => void;
  onCloseTestMode?: (completionToast?: string) => void;
}

function formatDownloadedBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getProgressPhaseLabel(phase: ApkUpdateProgressEvent['phase']): string {
  switch (phase) {
    case 'downloading':
      return 'جارٍ تنزيل ملف APK...';
    case 'verifying':
      return 'جارٍ التحقق من بصمة SHA-256...';
    case 'permission':
      return 'بانتظار منح إذن تثبيت الحزم...';
    case 'installing':
      return 'جارٍ فتح مثبّت أندرويد...';
    case 'cleaned':
      return 'تم التحقق وتنظيف الملف المؤقت بنجاح.';
    default:
      return 'جارٍ التنفيذ...';
  }
}

export const AppUpdateNoticeModal: React.FC<AppUpdateNoticeModalProps> = ({
  config,
  evaluation,
  installedVersionName = WEB_APP_VERSION_NAME,
  installedVersionCode = WEB_APP_VERSION_CODE,
  testMode = false,
  onDismissOptional,
  onClosePreviewOnly,
  onCloseTestMode,
}) => {
  const [copiedHash, setCopiedHash] = useState(false);
  const [runningUpdate, setRunningUpdate] = useState(false);
  const [progressEvent, setProgressEvent] =
    useState<ApkUpdateProgressEvent | null>(null);
  const [updateError, setUpdateError] = useState('');
  const [updateStatusText, setUpdateStatusText] = useState('');
  const isMountedRef = useRef(true);

  const rawUrl = (config.downloadUrl || config.apkUrl || '').trim();
  const safeDownloadUrl = isValidHttpsApkUrl(rawUrl) ? rawUrl : '';
  const nativeAndroid = isNativeAndroidApkUpdater();
  const useInAppUpdater = testMode || nativeAndroid;

  const sourceLabel =
    config.source === 'google_drive'
      ? 'Google Drive'
      : config.source === 'github'
      ? 'GitHub'
      : 'رابط مباشر آمن';

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (testMode) {
        void cancelAndCleanupApkUpdate();
      }
    };
  }, [testMode]);

  const handleCopyHash = async () => {
    if (!config.sha256) return;
    const ok = await copyTextToClipboard(config.sha256);
    if (ok) {
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 2000);
    }
  };

  const handleCloseOrCancel = () => {
    if (testMode) {
      void cancelAndCleanupApkUpdate();
      setRunningUpdate(false);
      setProgressEvent(null);
      setUpdateError('');
      setUpdateStatusText('');
      onCloseTestMode?.();
      return;
    }
    if (!evaluation.isMandatory && !runningUpdate) {
      onClosePreviewOnly();
    }
  };

  const handleTriggerApkUpdate = async () => {
    if (!safeDownloadUrl) {
      setUpdateError('رابط تنزيل التحديث غير صالح.');
      return;
    }

    setUpdateError('');
    setUpdateStatusText('');
    setRunningUpdate(true);
    setProgressEvent({
      phase: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: -1,
    });

    try {
      const result = await runApkDownloadVerifyAndInstall({
        url: safeDownloadUrl,
        expectedSha256: config.sha256,
        testMode,
        versionCode: config.versionCode,
        onProgress: (ev) => {
          if (isMountedRef.current) {
            setProgressEvent(ev);
          }
        },
      });

      if (testMode) {
        await cancelAndCleanupApkUpdate();
        if (result.launchedInstaller) {
          if (isMountedRef.current) {
            setRunningUpdate(false);
            setProgressEvent(null);
            onCloseTestMode?.(
              'اكتملت تجربة التحديث وحُذف ملف الـAPK المؤقت من التخزين.'
            );
          }
          return;
        }
        if (isMountedRef.current) {
          setUpdateStatusText(
            'تم تنزيل الملف والتحقق من بصمة SHA-256 بنجاح وحُذف الملف المؤقت. على جهاز أندرويد يُفتح مثبّت النظام تلقائياً.'
          );
        }
      } else if (isMountedRef.current) {
        setUpdateStatusText(
          'تم التحقق من سلامة الملف وفتح مثبّت أندرويد بنجاح.'
        );
      }
    } catch (err) {
      if (testMode) {
        await cancelAndCleanupApkUpdate();
      }
      if (isMountedRef.current) {
        setUpdateError(
          err instanceof Error ? err.message : 'تعذر إكمال عملية التحديث.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setRunningUpdate(false);
      }
    }
  };

  const canCloseModal = testMode || (!evaluation.isMandatory && !runningUpdate);
  const progressPct = progressEvent
    ? Math.min(100, Math.max(0, Math.round(progressEvent.progress)))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
      dir="rtl"
      onClick={() => {
        if (canCloseModal) {
          handleCloseOrCancel();
        }
      }}
    >
      <div
        className={`w-full max-w-lg rounded-2xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh] ${
          evaluation.isMandatory
            ? 'border-red-300 dark:border-red-700'
            : 'theme-border'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b theme-border px-5 py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                evaluation.isMandatory
                  ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                  : 'theme-accent-soft text-[var(--app-primary-strong)]'
              }`}
            >
              <Icon
                name={evaluation.isMandatory ? 'alert-triangle' : 'download'}
                size={20}
                className="h-5 w-5"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={`simplified-arabic-title text-base sm:text-lg font-bold truncate ${
                    evaluation.isMandatory
                      ? 'text-red-700 dark:text-red-300'
                      : ''
                  }`}
                >
                  {evaluation.isMandatory
                    ? 'تحديث إلزامي للتطبيق'
                    : 'تحديث متاح للتطبيق'}
                </h2>
                {testMode && (
                  <span className="inline-flex items-center rounded-full border border-amber-400 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 shrink-0">
                    وضع تجربة
                  </span>
                )}
              </div>
              <p className="text-xs theme-muted-text tabular-nums" dir="ltr">
                v{installedVersionName} ({installedVersionCode}) → v
                {config.versionName} ({config.versionCode})
              </p>
            </div>
          </div>

          {canCloseModal && (
            <button
              type="button"
              onClick={handleCloseOrCancel}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl theme-elevated hover:opacity-80 shrink-0"
              data-tooltip="إغلاق"
              aria-label="إغلاق نافذة التحديث"
            >
              <Icon name="x" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {testMode && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <strong className="font-bold">وضع تجربة:</strong> محلي على جهاز
              المشرف فقط — لن يتم الكتابة في قاعدة البيانات أو إشعار أي مستخدم،
              وسيُحذف ملف الـAPK المؤقت فور انتهاء التثبيت أو إلغائه.
            </div>
          )}

          {evaluation.reason && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed font-medium ${
                evaluation.isMandatory
                  ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                  : 'theme-border theme-accent-soft'
              }`}
            >
              {evaluation.reason}
            </div>
          )}

          {config.changelog && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold">ما الجديد في هذا الإصدار:</div>
              <div className="rounded-xl border theme-border theme-elevated p-3 text-xs leading-relaxed whitespace-pre-line">
                {config.changelog}
              </div>
            </div>
          )}

          <div className="rounded-xl border theme-border theme-elevated p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="theme-muted-text">مصدر التنزيل:</span>
              <span className="font-semibold" dir="ltr">
                {sourceLabel}
              </span>
            </div>
            {testMode && safeDownloadUrl && (
              <div className="space-y-1">
                <span className="theme-muted-text block">الرابط المستخدم للتجربة:</span>
                <div
                  dir="ltr"
                  className="font-mono text-[11px] break-all rounded-lg border theme-border px-2.5 py-1.5"
                >
                  {safeDownloadUrl}
                </div>
              </div>
            )}
            {config.sha256 && (
              <div className="flex items-center justify-between gap-2">
                <span className="theme-muted-text shrink-0">بصمة SHA-256:</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <code className="text-[11px] font-mono truncate" dir="ltr">
                    {config.sha256.slice(0, 14)}...{config.sha256.slice(-8)}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyHash()}
                    className="rounded-lg border theme-border px-2 py-1 text-[11px] hover:opacity-80 shrink-0 inline-flex items-center gap-1"
                    title="نسخ البصمة الكاملة"
                    data-tooltip="نسخ البصمة"
                  >
                    <Icon
                      name={copiedHash ? 'check' : 'copy'}
                      size={14}
                      className="h-3.5 w-3.5"
                    />
                    <span>{copiedHash ? 'تم' : 'نسخ'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {(runningUpdate || progressEvent) && !updateError && (
            <div className="rounded-xl border theme-border theme-elevated p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {progressEvent
                    ? getProgressPhaseLabel(progressEvent.phase)
                    : 'جارٍ التحضير...'}
                </span>
                <span
                  dir="ltr"
                  className="font-mono font-bold tabular-nums text-[var(--app-primary-strong)]"
                >
                  {progressPct}%
                </span>
              </div>
              <progress
                value={progressPct}
                max={100}
                className="w-full h-2.5 overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-slate-200 dark:[&::-webkit-progress-bar]:bg-slate-700 [&::-webkit-progress-value]:bg-[var(--app-primary-strong)] [&::-moz-progress-bar]:bg-[var(--app-primary-strong)]"
              />
              {progressEvent && progressEvent.downloadedBytes > 0 && (
                <div
                  className="flex items-center justify-between text-[11px] theme-muted-text tabular-nums"
                  dir="ltr"
                >
                  <span>
                    {formatDownloadedBytes(progressEvent.downloadedBytes)}
                    {progressEvent.totalBytes > 0
                      ? ` / ${formatDownloadedBytes(progressEvent.totalBytes)}`
                      : ''}
                  </span>
                </div>
              )}
            </div>
          )}

          {updateStatusText && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              {updateStatusText}
            </div>
          )}

          {updateError && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
              {updateError}
            </div>
          )}
        </div>

        <div className="border-t theme-border px-5 py-3.5 flex items-center gap-2.5">
          {testMode ? (
            <button
              type="button"
              onClick={handleCloseOrCancel}
              className="min-h-[44px] flex-1 rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90"
            >
              {runningUpdate ? 'إلغاء التجربة' : 'إغلاق التجربة'}
            </button>
          ) : (
            !evaluation.isMandatory && (
              <button
                type="button"
                disabled={runningUpdate}
                onClick={onDismissOptional}
                className="min-h-[44px] flex-1 rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                لاحقاً
              </button>
            )
          )}

          {safeDownloadUrl ? (
            useInAppUpdater ? (
              <button
                type="button"
                disabled={runningUpdate}
                onClick={() => void handleTriggerApkUpdate()}
                className={`min-h-[44px] flex-[1.5] rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2 text-white hover:opacity-90 disabled:opacity-60 ${
                  evaluation.isMandatory
                    ? 'bg-red-600'
                    : 'bg-[var(--app-primary-strong)] text-[var(--app-on-accent)]'
                }`}
              >
                <Icon
                  name={runningUpdate ? 'refresh-cw' : 'download'}
                  size={16}
                  className={`h-4 w-4 ${runningUpdate ? 'animate-spin' : ''}`}
                />
                <span>{runningUpdate ? 'جارٍ التحديث...' : 'تحديث'}</span>
              </button>
            ) : (
              <a
                href={safeDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-h-[44px] flex-[1.5] rounded-xl px-4 text-xs font-bold inline-flex items-center justify-center gap-2 text-white hover:opacity-90 ${
                  evaluation.isMandatory
                    ? 'bg-red-600'
                    : 'bg-[var(--app-primary-strong)] text-[var(--app-on-accent)]'
                }`}
              >
                <Icon name="download" size={16} className="h-4 w-4" />
                <span>تنزيل التحديث (APK)</span>
              </a>
            )
          ) : (
            <button
              type="button"
              disabled
              className="min-h-[44px] flex-[1.5] rounded-xl bg-slate-300 px-4 text-xs font-bold text-slate-600 cursor-not-allowed"
            >
              رابط التنزيل غير متاح حالياً
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
