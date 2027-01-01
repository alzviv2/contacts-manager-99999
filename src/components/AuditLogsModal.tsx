import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import { clearAuditLogs, fetchAuditLogs, revertAuditOperation } from '../services/firestoreService';
import type { AuditAction, AuditLog, UserAccount } from '../types/contact';

interface AuditLogsModalProps {
  account?: UserAccount | null;
  onClose: () => void;
  onBack?: () => void;
  dockedInGear?: boolean;
}

const FILTER_ACTION_LABELS: Partial<Record<AuditAction, string>> = {
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف إلى السلة',
  restore: 'استعادة',
  permanent_delete: 'حذف نهائي',
  trash_empty: 'إفراغ سلة المحذوفات',
  audit_clear: 'إفراغ سجل النشاط',
  change_requests_clear: 'مسح طلبات التعديل السابقة',
  duplicate_merge: 'دمج بطاقات مكررة',
  import: 'استيراد',
  export: 'تصدير',
  backup_create: 'إنشاء نسخة احتياطية',
  backup_restore: 'استعادة نسخة احتياطية',
  geo_backup_create: 'نسخة احتياطية جغرافية',
  geo_backup_restore: 'استعادة جغرافية',
  geo_manage: 'إدارة القاعدة الجغرافية',
  geo_import: 'استيراد مواقع جغرافية',
  geo_review_approve: 'اعتماد مراجعة موقع',
  geo_review_correct: 'تصحيح مراجعة موقع',
  geo_review_skip: 'تخطي مراجعة موقع',
  geo_trash: 'نقل للسلة الجغرافية',
  geo_restore: 'استعادة جغرافية',
  geo_permanent_delete: 'حذف جغرافي نهائي',
  geo_trash_empty: 'إفراغ السلة الجغرافية',
  geo_merge: 'دمج جغرافي',
  account_update: 'إدارة حساب',
  user_approve: 'اعتماد حساب مستخدم',
  user_reject: 'رفض طلب حساب',
  request_submit: 'تقديم طلب مراجعة',
  approve: 'اعتماد طلب',
  reject: 'رفض طلب',
  revert: 'تراجع عن عملية',
  app_update_publish: 'نشر تحديث التطبيق',
  app_update_deactivate: 'إيقاف إشعار التحديث',
};

export const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف إلى السلة',
  restore: 'استعادة',
  permanent_delete: 'حذف نهائي',
  trash_empty: 'إفراغ سلة المحذوفات',
  audit_clear: 'إفراغ سجل النشاط',
  change_requests_clear: 'مسح طلبات التعديل السابقة',
  duplicate_merge: 'دمج بطاقات مكررة',
  import: 'استيراد',
  export: 'تصدير',
  backup_create: 'إنشاء نسخة احتياطية',
  backup_restore: 'استعادة نسخة احتياطية',
  geo_backup_create: 'إنشاء نسخة احتياطية جغرافية',
  geo_backup_restore: 'استعادة نسخة احتياطية جغرافية',
  geo_manage: 'تحديث قاعدة البيانات الجغرافية',
  geo_import: 'استيراد مواقع جغرافية',
  geo_review_approve: 'اعتماد مراجعة موقع',
  geo_review_correct: 'تصحيح مراجعة موقع',
  geo_review_skip: 'تخطي مراجعة موقع',
  geo_trash: 'نقل للسلة الجغرافية',
  geo_restore: 'استعادة جغرافية',
  geo_permanent_delete: 'حذف جغرافي نهائي',
  geo_trash_empty: 'إفراغ السلة الجغرافية',
  geo_merge: 'دمج جغرافي',
  account_update: 'إدارة حساب',
  user_approve: 'اعتماد حساب مستخدم',
  user_reject: 'رفض طلب حساب',
  request_submit: 'تقديم طلب مراجعة',
  approve: 'اعتماد طلب',
  reject: 'رفض طلب',
  revert: 'تراجع عن عملية',
  document_upload: 'عملية سابقة (أرشيف)',
  document_delete: 'عملية سابقة (أرشيف)',
  app_update_publish: 'نشر تحديث التطبيق',
  app_update_deactivate: 'إيقاف إشعار التحديث',
};

export const AuditLogsModal: React.FC<AuditLogsModalProps> = ({
  account,
  onClose,
  onBack,
  dockedInGear = false,
}) => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [confirmingLog, setConfirmingLog] = useState<AuditLog | null>(null);
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState('');

  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadLogs = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchAuditLogs(account);
      setLogs(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل سجل النشاط');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const handleExecuteRevert = async () => {
    if (!confirmingLog || !account) return;
    setReverting(true);
    setRevertError('');
    try {
      await revertAuditOperation(account, confirmingLog);
      setSuccessMsg(`تم بنجاح التراجع عن العمليـة (${ACTION_LABELS[confirmingLog.action] || confirmingLog.action})`);
      setConfirmingLog(null);
      await loadLogs();
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      setRevertError(err instanceof Error ? err.message : 'فشل تنفيذ التراجع');
    } finally {
      setReverting(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        (log.targetName || '').toLowerCase().includes(q)
      );
    });
  }, [logs, searchText, actionFilter]);

  const canRevert = Boolean(account && account.active && account.role === 'super_admin');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4" dir="rtl">
      {dockedInGear && confirmingLog ? (
        <div className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 px-5 py-3.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <SettingsBackButton
                onClick={() => setConfirmingLog(null)}
                disabled={reverting}
              />
              <Icon name="rotate-ccw" className="h-5 w-5 text-teal-700 shrink-0" />
              <h3 className="text-base font-bold truncate">تأكيد التراجع عن العملية</h3>
            </div>
            <button
              type="button"
              disabled={reverting}
              onClick={() => {
                setConfirmingLog(null);
                onClose();
              }}
              className="rounded-lg p-1.5 theme-muted-text hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="إغلاق"
              title="إغلاق"
            >
              <Icon name="x" className="h-5 w-5" />
            </button>
          </div>
          <div className="p-5 overflow-y-auto flex-1 space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              أنت على وشك التراجع عن عملية <strong className="text-slate-900 dark:text-slate-100">{ACTION_LABELS[confirmingLog.action] || confirmingLog.action}</strong> المنفذة بواسطة <strong className="text-slate-900 dark:text-slate-100">{confirmingLog.actorName}</strong>.
            </p>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1.5 text-slate-700 dark:text-slate-200">
              <div><strong>التفاصيل:</strong> {confirmingLog.details}</div>
              <div><strong>الوقت:</strong> {new Date(confirmingLog.timestamp).toLocaleString('ar-YE-u-nu-latn')}</div>
              {confirmingLog.targetName && <div><strong>العنصر المستهدف:</strong> {confirmingLog.targetName}</div>}
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-2.5">
              سيتم استعادة البيانات أو الحالة السابقة المرتبطة بهذه العملية بأمان. سيتم توثيق عملية التراجع في سجل النشاط دون حذف السجل الأصلي.
            </p>
            {revertError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {revertError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-700">
              <button
                type="button"
                disabled={reverting}
                onClick={() => setConfirmingLog(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                رجوع
              </button>
              <button
                type="button"
                disabled={reverting}
                onClick={() => void handleExecuteRevert()}
                className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 flex items-center gap-2"
              >
                {reverting ? 'جارٍ تنفيذ التراجع...' : 'تأكيد التراجع'}
              </button>
            </div>
          </div>
        </div>
      ) : (
      <div className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
        <div className="sticky top-0 z-10 shrink-0 theme-surface relative flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pl-14 pr-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 left-4 rounded-lg p-1.5 theme-muted-text hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="إغلاق"
            title="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="text-lg font-bold truncate">سجل النشاط</h2>
          </div>
          <div className="flex items-center gap-2">
            {logs.length > 0 && account?.role === 'super_admin' && (
              <button
                type="button"
                disabled={loading || clearing}
                onClick={() => setShowClearConfirm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Icon name="trash" className="h-3.5 w-3.5" />
                <span>إفراغ السجل</span>
              </button>
            )}
          </div>
        </div>

        <div className="border-b border-slate-200 dark:border-slate-700 px-6 py-3 flex flex-wrap items-center gap-3 bg-slate-50 dark:bg-slate-800/60">
          <div className="relative flex-1 min-w-[200px]">
            <Icon name="search" className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="بحث في السجل..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 pr-9 pl-3 py-1.5 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as 'all' | AuditAction)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-1.5 text-sm"
          >
            <option value="all">جميع العمليات</option>
            {Object.entries(FILTER_ACTION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {successMsg}
            </div>
          )}

          {showClearConfirm && account?.role === 'super_admin' && (
            <div className="mb-4 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-4 space-y-3">
              <div className="text-sm font-bold text-red-900 dark:text-red-300">
                تأكيد إفراغ سجل النشاط بالكامل ({logs.length} عملية)
              </div>
              <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
                سيتم حذف السجلات المعروضة ({logs.length} سجل) نهائياً، مع توثيق عملية الإفراغ في سجل الرقابة الإدارية غير القابل للحذف.
              </p>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => setShowClearConfirm(false)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={async () => {
                    if (!account) return;
                    setClearing(true);
                    setErrorMsg('');
                    try {
                      const count = await clearAuditLogs(account);
                      setLogs([]);
                      setShowClearConfirm(false);
                      setSuccessMsg(`تم بنجاح إفراغ سجل النشاط (${count} سجل).`);
                      setTimeout(() => setSuccessMsg(''), 5000);
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'فشل إفراغ سجل النشاط');
                    } finally {
                      setClearing(false);
                    }
                  }}
                  className="rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {clearing ? 'جارٍ الإفراغ...' : 'تأكيد إفراغ السجل نهائياً'}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">جارٍ تحميل السجل...</div>
          ) : errorMsg ? null : filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">لا توجد سجلات مطابقة.</div>
          ) : (
            <div className="space-y-3" role="list" aria-label="قائمة سجل النشاط">
              {filteredLogs.map((log) => {
                const isContactReversible = ['create', 'update', 'delete', 'restore'].includes(log.action);
                const isGeoReversible =
                  account?.role === 'super_admin' &&
                  Boolean(log.geoRevertData) &&
                  (log.action === 'geo_review_approve' || log.action === 'geo_review_correct');
                const isReversible = isContactReversible || isGeoReversible;
                return (
                  <article
                    key={log.id}
                    role="listitem"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-4 space-y-2.5 hover:border-[var(--app-accent)]/50 transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {ACTION_LABELS[log.action] || log.action}
                        </div>
                        <div className="text-xs theme-muted-text flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium text-slate-700 dark:text-slate-300">{log.actorName}</span>
                          <span dir="ltr" className="ltr-field text-[11px]">{log.actorEmail}</span>
                        </div>
                      </div>
                      <div className="text-[11px] theme-muted-text tabular-nums whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString('ar-YE-u-nu-latn')}
                      </div>
                    </div>

                    <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                      {log.details}
                    </div>

                    {(log.requesterName ||
                      log.beforeData ||
                      log.afterData ||
                      log.originalValue ||
                      log.approvedValue) && (
                      <div className="rounded-lg border border-slate-200/70 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2 text-[11px] theme-muted-text space-y-0.5">
                        {log.requesterName && (
                          <div>
                            صاحب الطلب: <strong>{log.requesterName}</strong>
                          </div>
                        )}
                        {log.beforeData && (
                          <div>
                            قبل: {(log.beforeData as { name?: string }).name || ''}
                          </div>
                        )}
                        {log.afterData && (
                          <div>
                            بعد: {(log.afterData as { name?: string }).name || ''}
                          </div>
                        )}
                        {log.originalValue && (
                          <div>
                            القيمة الأصلية: <strong>{log.originalValue}</strong>
                          </div>
                        )}
                        {log.approvedValue && (
                          <div>
                            القيمة المعتمدة: <strong>{log.approvedValue}</strong>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      {isReversible ? (
                        canRevert ? (
                          <button
                            type="button"
                            onClick={() => setConfirmingLog(log)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100 transition-colors"
                          >
                            <Icon name="rotate-ccw" className="h-3.5 w-3.5" />
                            <span>تراجع</span>
                          </button>
                        ) : (
                          <span className="text-xs theme-muted-text">للمشرفين فقط</span>
                        )
                      ) : (
                        <span className="text-xs theme-muted-text" title="لا يمكن التراجع عن هذه العملية نهائياً">
                          لا يمكن التراجع
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Revert Confirmation Modal (standalone mode) */}
      {!dockedInGear && confirmingLog && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/60 p-4" dir="rtl">
          <div className="w-[90vw] max-w-full h-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Icon name="rotate-ccw" className="h-5 w-5 text-teal-700" />
              تأكيد التراجع عن العملية
            </h3>
            <p className="text-sm text-slate-600">
              أنت على وشك التراجع عن عملية <strong className="text-slate-900">{ACTION_LABELS[confirmingLog.action] || confirmingLog.action}</strong> المنفذة بواسطة <strong className="text-slate-900">{confirmingLog.actorName}</strong>.
            </p>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5 text-slate-700">
              <div><strong>التفاصيل:</strong> {confirmingLog.details}</div>
              <div><strong>الوقت:</strong> {new Date(confirmingLog.timestamp).toLocaleString('ar-YE-u-nu-latn')}</div>
              {confirmingLog.targetName && <div><strong>العنصر المستهدف:</strong> {confirmingLog.targetName}</div>}
            </div>

            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              سيتم استعادة البيانات أو الحالة السابقة المرتبطة بهذه العملية بأمان. سيتم توثيق عملية التراجع في سجل النشاط دون حذف السجل الأصلي.
            </p>

            {revertError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {revertError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={reverting}
                onClick={() => setConfirmingLog(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={reverting}
                onClick={() => void handleExecuteRevert()}
                className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 flex items-center gap-2"
              >
                {reverting ? 'جارٍ تنفيذ التراجع...' : 'تأكيد التراجع'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
