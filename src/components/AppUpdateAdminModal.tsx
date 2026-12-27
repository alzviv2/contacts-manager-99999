import React, { useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import {
  canManageAppUpdates,
  computeFileSha256Hex,
  isValidSha256Hex,
  parseAndNormalizeApkUrl,
  WEB_APP_VERSION_CODE,
} from '../services/appUpdatePolicy';
import {
  deactivateAppUpdateConfig,
  publishAppUpdateConfig,
} from '../services/firestoreService';
import type { AppUpdateConfig, AppUpdateType, UserAccount } from '../types/contact';

interface AppUpdateAdminModalProps {
  account: UserAccount;
  currentConfig: AppUpdateConfig | null;
  onUpdated: (nextConfig: AppUpdateConfig) => void;
  onStartTestUpdate?: (previewConfig: AppUpdateConfig) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export const AppUpdateAdminModal: React.FC<AppUpdateAdminModalProps> = ({
  account,
  currentConfig,
  onUpdated,
  onStartTestUpdate,
  onToast,
  onClose,
}) => {
  const isSuperAdmin = canManageAppUpdates(account.role, account.active);
  const [versionName, setVersionName] = useState(
    currentConfig?.versionName || '1.0.1'
  );
  const [versionCodeStr, setVersionCodeStr] = useState(() =>
    String(
      currentConfig
        ? Math.max(WEB_APP_VERSION_CODE, currentConfig.versionCode)
        : WEB_APP_VERSION_CODE + 1
    )
  );
  const [minSupportedStr, setMinSupportedStr] = useState(() =>
    String(currentConfig?.minSupportedVersionCode || 1)
  );
  const [apkUrl, setApkUrl] = useState(
    currentConfig?.downloadUrl || currentConfig?.apkUrl || ''
  );
  const [sha256, setSha256] = useState(currentConfig?.sha256 || '');
  const [updateType, setUpdateType] = useState<AppUpdateType>(
    currentConfig?.updateType === 'mandatory' ? 'mandatory' : 'optional'
  );
  const [changelog, setChangelog] = useState(currentConfig?.changelog || '');
  const [isActive, setIsActive] = useState(currentConfig?.isActive ?? true);

  const [saving, setSaving] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [hashingApk, setHashingApk] = useState(false);
  const [selectedApkName, setSelectedApkName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const apkFileInputRef = useRef<HTMLInputElement | null>(null);

  const urlCheck = useMemo(() => {
    if (!apkUrl.trim()) return null;
    return parseAndNormalizeApkUrl(apkUrl);
  }, [apkUrl]);

  const shaClean = sha256.trim();
  const shaValid = useMemo(() => {
    if (!shaClean) return false;
    return isValidSha256Hex(shaClean);
  }, [shaClean]);

  const handleApkFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setHashingApk(true);
    setSelectedApkName(file.name);
    try {
      const digestHex = await computeFileSha256Hex(file);
      setSha256(digestHex);
      onToast(`تم حساب بصمة SHA-256 للملف ${file.name}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر حساب بصمة SHA-256 للملف المحدد.'
      );
    } finally {
      setHashingApk(false);
    }
  };

  const validateAndNormalizeInputs = () => {
    const parsedCode = Number.parseInt(versionCodeStr, 10) || 0;
    const parsedMin = Math.min(
      Math.max(1, parsedCode),
      Math.max(1, Number.parseInt(minSupportedStr, 10) || 1)
    );

    if (!versionName.trim()) {
      setErrorMsg('يرجى إدخال رقم الإصدار (versionName).');
      return null;
    }
    if (parsedCode < 1) {
      setErrorMsg('رقم البناء (versionCode) يجب أن يكون 1 أو أكبر.');
      return null;
    }
    if (!urlCheck || !urlCheck.success || !urlCheck.normalizedUrl || !urlCheck.source) {
      setErrorMsg(
        urlCheck?.error ||
          'يرجى إدخال رابط HTTPS صالح من Google Drive أو GitHub.'
      );
      return null;
    }
    if (!shaValid) {
      setErrorMsg('بصمة SHA-256 يجب أن تتكون من 64 محرفاً سداسي عشري.');
      return null;
    }

    return {
      versionName: versionName.trim(),
      parsedCode,
      parsedMin,
      normalizedUrl: urlCheck.normalizedUrl,
      source: urlCheck.source,
      sha256: shaClean.toLowerCase(),
    };
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const valid = validateAndNormalizeInputs();
    if (!valid) return;

    setSaving(true);
    try {
      const saved = await publishAppUpdateConfig(account, {
        versionName: valid.versionName,
        versionCode: valid.parsedCode,
        apkUrl: apkUrl.trim(),
        sha256: valid.sha256,
        changelog: changelog.trim(),
        updateType,
        minSupportedVersionCode: valid.parsedMin,
        isActive,
      });
      onUpdated(saved);
      onToast(`تم نشر إعدادات التحديث v${saved.versionName} بنجاح`);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر حفظ ونشر التحديث.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStartTest = () => {
    setErrorMsg('');
    if (!isSuperAdmin) {
      setErrorMsg('تجربة التحديث متاحة للمدير الرئيسي فقط.');
      return;
    }
    const valid = validateAndNormalizeInputs();
    if (!valid) return;

    const previewConfig: AppUpdateConfig = {
      id: 'app_update',
      versionName: valid.versionName,
      versionCode: valid.parsedCode,
      apkUrl: valid.normalizedUrl,
      downloadUrl: valid.normalizedUrl,
      source: valid.source,
      sha256: valid.sha256,
      changelog: changelog.trim(),
      releasedAt: Date.now(),
      updateType,
      minSupportedVersionCode: valid.parsedMin,
      isActive: true,
      updatedBy: account.uid,
      updatedByName: account.displayName || account.email,
      updatedAt: Date.now(),
    };

    onStartTestUpdate?.(previewConfig);
  };

  const handleDeactivate = async () => {
    if (!currentConfig) return;
    setErrorMsg('');
    setDeactivating(true);
    try {
      const updated = await deactivateAppUpdateConfig(account, currentConfig);
      onUpdated(updated);
      onToast('تم إيقاف إشعار التحديث الحالي');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر إيقاف إشعار التحديث.'
      );
    } finally {
      setDeactivating(false);
    }
  };

  const busy = saving || deactivating || hashingApk;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
      dir="rtl"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-2xl border theme-border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b theme-border px-5 py-4 gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl theme-accent-soft text-[var(--app-primary-strong)] flex items-center justify-center shrink-0">
              <Icon name="shield-check" size={20} className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="simplified-arabic-title text-base sm:text-lg font-bold truncate">
                إدارة تحديثات التطبيق المركزية
              </h2>
              <p className="text-[11px] theme-muted-text">
                يُحفظ في <span dir="ltr">public_config/app_update</span> ويصل تلقائياً لجميع المستخدمين والزوار.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl theme-elevated hover:opacity-80 shrink-0 disabled:opacity-50"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" />
          </button>
        </div>

        <form id="app-update-admin-form" onSubmit={handlePublish} className="flex-1 min-h-0 p-5 space-y-3.5 overflow-y-auto overscroll-contain">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold">رقم الإصدار (versionName)</span>
              <input
                type="text"
                dir="ltr"
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                placeholder="1.0.1"
                maxLength={32}
                required
                className="w-full min-h-[42px] rounded-xl border theme-border theme-elevated px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">رقم البناء (versionCode)</span>
              <input
                type="number"
                dir="ltr"
                min={1}
                value={versionCodeStr}
                onChange={(e) =>
                  setVersionCodeStr(e.target.value.replace(/\D+/g, ''))
                }
                required
                className="w-full min-h-[42px] rounded-xl border theme-border theme-elevated px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-semibold">
              الحد الأدنى المدعوم (minSupportedVersionCode)
            </span>
            <input
              type="number"
              dir="ltr"
              min={1}
              value={minSupportedStr}
              onChange={(e) =>
                setMinSupportedStr(e.target.value.replace(/\D+/g, ''))
              }
              required
              className="w-full min-h-[42px] rounded-xl border theme-border theme-elevated px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="app-update-apk-url"
                className="text-xs font-semibold"
              >
                رابط تنزيل ملف التطبيق * (GitHub Releases أو Google Drive)
              </label>
              {urlCheck?.success && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                  ✓ مصدر (
                  {urlCheck.source === 'google_drive' ? 'Google Drive' : 'GitHub'})
                </span>
              )}
            </div>
            <input
              id="app-update-apk-url"
              type="url"
              dir="ltr"
              value={apkUrl}
              onChange={(e) => setApkUrl(e.target.value)}
              placeholder="https://drive.google.com/file/d/... أو https://github.com/..."
              required
              className="w-full min-h-[42px] rounded-xl border theme-border theme-elevated px-3 text-xs focus:border-[var(--app-primary-strong)] focus:outline-none"
            />
            <p className="text-[11px] theme-muted-text leading-relaxed">
              يتم تحويل روابط Google Drive تلقائياً لرابط التنزيل المباشر. روابط مجلدات Drive غير مقبولة.
            </p>
            {urlCheck && urlCheck.success && urlCheck.normalizedUrl && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 px-3 py-2 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/15 px-1.5 py-0.5 text-emerald-800 dark:text-emerald-200">
                    {urlCheck.source === 'google_drive' ? 'Google Drive' : 'GitHub'}
                  </span>
                  <span>الرابط المخزَّن النهائي:</span>
                </div>
                <div
                  dir="ltr"
                  className="font-mono text-[11px] break-all select-all"
                >
                  {urlCheck.normalizedUrl}
                </div>
              </div>
            )}
            {urlCheck && !urlCheck.success && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 px-3 py-2 text-[11px]">
                {urlCheck.error}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="app-update-sha256"
                className="text-xs font-semibold"
              >
                قيمة بصمة التحقق من السلامة (SHA-256) *
              </label>
              <span
                dir="ltr"
                className={`text-[11px] font-mono tabular-nums font-semibold ${
                  shaValid
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'theme-muted-text'
                }`}
              >
                {shaClean.length}/64
              </span>
            </div>
            <input
              id="app-update-sha256"
              type="text"
              dir="ltr"
              value={sha256}
              onChange={(e) => setSha256(e.target.value.trim())}
              placeholder="أدخل 64 محرفاً سداسي عشري أو اختر ملف APK أدناه"
              maxLength={64}
              required
              className="w-full min-h-[42px] rounded-xl border theme-border theme-elevated px-3 font-mono text-xs focus:border-[var(--app-primary-strong)] focus:outline-none"
            />
            <div className="pt-1 space-y-1.5">
              <input
                ref={apkFileInputRef}
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                onChange={(e) => void handleApkFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => apkFileInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border theme-border theme-elevated px-3.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <Icon name="file-up" size={16} className="h-4 w-4 text-[var(--app-primary-strong)]" />
                <span>
                  {hashingApk
                    ? 'جارٍ حساب SHA-256...'
                    : 'اختيار ملف APK'}
                </span>
              </button>
              {selectedApkName && !hashingApk && (
                <span className="mr-2 text-[11px] theme-muted-text" dir="ltr">
                  {selectedApkName}
                </span>
              )}
              <p className="text-[11px] theme-muted-text leading-relaxed">
                اختر ملف APK محلياً ليقوم المتصفح بحساب بصمة SHA-256 تلقائياً عبر crypto.subtle دون رفع الملف.
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-semibold block">نوع التحديث</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUpdateType('optional')}
                className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                  updateType === 'optional'
                    ? 'border-[var(--app-primary-strong)] theme-accent-soft text-[var(--app-primary-strong)]'
                    : 'theme-border theme-elevated'
                }`}
              >
                تحديث اختياري
              </button>
              <button
                type="button"
                onClick={() => setUpdateType('mandatory')}
                className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                  updateType === 'mandatory'
                    ? 'border-red-600 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                    : 'theme-border theme-elevated'
                }`}
              >
                تحديث إلزامي
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-semibold">وصف التحديث والتغييرات الجديدة</span>
            <textarea
              rows={3}
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
              maxLength={4000}
              placeholder="اكتب أبرز التحسينات والإصلاحات في هذا الإصدار..."
              className="w-full rounded-xl border theme-border theme-elevated p-3 text-xs leading-relaxed focus:border-[var(--app-primary-strong)] focus:outline-none"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border theme-border theme-elevated px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs font-semibold">تفعيل إشعار التحديث للمستخدمين</span>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[var(--app-primary-strong)]"
            />
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
              {errorMsg}
            </div>
          )}

          {currentConfig && currentConfig.isActive && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDeactivate()}
              className="w-full min-h-[42px] rounded-xl border border-red-500 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
            >
              {deactivating ? 'جارٍ الإيقاف...' : 'إيقاف إشعار التحديث الحالي'}
            </button>
          )}

        </form>

        <div className="shrink-0 px-5 py-3.5 border-t theme-border flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[44px] flex-1 min-w-[90px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            إلغاء
          </button>
          {isSuperAdmin && onStartTestUpdate && (
            <button
              type="button"
              disabled={busy}
              onClick={handleStartTest}
              className="min-h-[44px] flex-[1.2] min-w-[130px] rounded-xl border border-amber-500/70 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 px-3 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              <Icon name="sparkles" size={16} className="h-4 w-4 shrink-0" />
              <span>تجربة التحديث</span>
            </button>
          )}
          <button
            type="submit"
            form="app-update-admin-form"
            disabled={busy}
            className="min-h-[44px] flex-[1.5] min-w-[150px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-xs font-bold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ والنشر...' : 'حفظ ونشر التحديث'}
          </button>
        </div>
      </div>
    </div>
  );
};
