import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import { auth } from '../firebase';
import { canDecideChangeRequest, canReviewChangeRequests } from '../services/changeRequestPolicy';
import { clearAllChangeRequests, reviewChangeRequest } from '../services/firestoreService';
import { getDisplayCountryName } from '../data/yemenData';
import type {
  ChangeRequest,
  ChangeRequestProposedData,
  Contact,
  UserAccount,
} from '../types/contact';

interface ChangeRequestsModalProps {
  account: UserAccount;
  requests: ChangeRequest[];
  contacts?: Contact[];
  onClose: () => void;
  onToast: (msg: string) => void;
  onCleared?: () => void;
  onBack?: () => void;
  dockedInGear?: boolean;
}

const ScrollableFadeRow: React.FC<{
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  ariaLabel?: string;
}> = ({ children, className = '', contentClassName = '', ariaLabel }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const [fades, setFades] = useState<{ start: boolean; end: boolean }>({
    start: false,
    end: false,
  });

  const updateFades = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 2) {
      setFades((prev) => (prev.start || prev.end ? { start: false, end: false } : prev));
      return;
    }
    const absScroll = Math.abs(el.scrollLeft);
    // In RTL, start is the right edge (absScroll === 0) and end is the left edge (absScroll === maxScroll).
    const nextStart = absScroll > 2;
    const nextEnd = absScroll < maxScroll - 2;
    setFades((prev) =>
      prev.start === nextStart && prev.end === nextEnd
        ? prev
        : { start: nextStart, end: nextEnd }
    );
  }, []);

  useEffect(() => {
    updateFades();
    const el = scrollRef.current;
    if (!el) return;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateFades);
      ro.observe(el);
    }
    window.addEventListener('resize', updateFades);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateFades);
    };
  }, [updateFades, children]);

  const maskImage = useMemo(() => {
    if (fades.start && fades.end) {
      return 'linear-gradient(to left, transparent 0px, black 28px, black calc(100% - 28px), transparent 100%)';
    }
    if (fades.end) {
      return 'linear-gradient(to right, transparent 0px, black 28px, black 100%)';
    }
    if (fades.start) {
      return 'linear-gradient(to left, transparent 0px, black 28px, black 100%)';
    }
    return 'none';
  }, [fades.start, fades.end]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('select, input, textarea')) return;
    const el = scrollRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state.active) return;
    const el = scrollRef.current;
    if (!el) return;
    const dx = e.clientX - state.startX;
    if (!state.moved && Math.abs(dx) > 4) {
      state.moved = true;
    }
    if (state.moved) {
      el.scrollLeft = state.startScrollLeft - dx;
    }
  };

  const handleMouseUpOrLeave = () => {
    dragStateRef.current.active = false;
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragStateRef.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      dragStateRef.current.moved = false;
    }
  };

  return (
    <div className={`relative min-w-0 ${className}`} dir="rtl">
      <div
        ref={scrollRef}
        dir="rtl"
        role={ariaLabel ? 'toolbar' : undefined}
        aria-label={ariaLabel}
        onScroll={updateFades}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUpOrLeave}
        onMouseLeave={handleMouseUpOrLeave}
        onClickCapture={handleClickCapture}
        className={`flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar select-none [webkit-overflow-scrolling:touch] ${contentClassName}`}
        style={
          maskImage !== 'none'
            ? { maskImage, WebkitMaskImage: maskImage }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
};

function formatAddressLine(data: ChangeRequestProposedData): string {
  return [
    getDisplayCountryName(data.country, data.governorate),
    data.governorate,
    data.district,
    data.subDistrict,
    data.village,
    data.street,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim())
    .filter((v, idx, arr) => idx === 0 || v !== arr[idx - 1])
    .join(' ← ');
}

function contactToCompareShape(c: Contact): ChangeRequestProposedData {
  return {
    name: c.name,
    batchNumber: c.batchNumber,
    country: c.country,
    governorate: c.governorate,
    district: c.district,
    subDistrict: c.subDistrict,
    village: c.village,
    street: c.street,
    block: '',
    ...(c.social ? { social: c.social } : {}),
    ...(c.customFields && c.customFields.length > 0 ? { customFields: c.customFields } : {}),
    phones: c.phones,
    normalizedPhones: c.normalizedPhones,
  };
}

function DataSnapshotBox({
  title,
  data,
  compareWith,
  tone = 'neutral',
}: {
  title: string;
  data: ChangeRequestProposedData;
  compareWith?: ChangeRequestProposedData;
  tone?: 'neutral' | 'proposed' | 'danger';
}) {
  const addr = formatAddressLine(data);
  const compareAddr = compareWith ? formatAddressLine(compareWith) : '';
  const phonesText = data.phones.join(' | ');
  const comparePhones = compareWith ? compareWith.phones.join(' | ') : '';

  const nameChanged = Boolean(compareWith && compareWith.name !== data.name);
  const phonesChanged = Boolean(compareWith && comparePhones !== phonesText);
  const addrChanged = Boolean(compareWith && compareAddr !== addr);
  const batchChanged = Boolean(
    compareWith && (compareWith.batchNumber || '') !== (data.batchNumber || '')
  );
  const emailText = (data.social?.email || '').trim();
  const compareEmail = (compareWith?.social?.email || '').trim();
  const emailChanged = Boolean(compareWith && compareEmail !== emailText);
  const customFieldsList = data.customFields || [];
  const compareCustomFields = JSON.stringify(compareWith?.customFields || []);
  const customFieldsChanged = Boolean(
    compareWith && compareCustomFields !== JSON.stringify(customFieldsList)
  );

  const boxClass =
    tone === 'proposed'
      ? 'border-emerald-200/90 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-800/60'
      : tone === 'danger'
      ? 'border-red-200/90 bg-red-50/50 dark:bg-red-950/20 dark:border-red-800/60'
      : 'border-slate-200/90 bg-slate-50/70 dark:bg-slate-800/40 dark:border-slate-700';

  return (
    <div className={`rounded-xl border p-3 space-y-1.5 text-xs ${boxClass}`}>
      <div className="font-bold text-slate-800 dark:text-slate-100">{title}</div>
      <div>
        <span className="theme-muted-text">الاسم: </span>
        <strong className={nameChanged ? 'text-[#004D46] underline decoration-dotted' : ''}>
          {data.name || '—'}
        </strong>
      </div>
      <div>
        <span className="theme-muted-text">الهاتف: </span>
        <span
          dir="ltr"
          className={`inline-block font-mono-tabular ${
            phonesChanged ? 'font-bold text-[#004D46]' : ''
          }`}
        >
          {phonesText || 'بدون رقم'}
        </span>
      </div>
      <div>
        <span className="theme-muted-text">العنوان: </span>
        <span className={addrChanged ? 'font-semibold text-[#004D46]' : ''}>
          {addr || 'بدون عنوان'}
        </span>
      </div>
      <div>
        <span className="theme-muted-text">رقم الدفعة: </span>
        <strong className={batchChanged ? 'text-[#004D46]' : ''}>
          {data.batchNumber ? `الدفعة ${data.batchNumber}` : '—'}
        </strong>
      </div>
      {(emailText || emailChanged) && (
        <div>
          <span className="theme-muted-text">البريد الإلكتروني: </span>
          <span
            dir="ltr"
            className={`inline-block break-all ${
              emailChanged ? 'font-bold text-[#004D46]' : ''
            }`}
          >
            {emailText || '—'}
          </span>
        </div>
      )}
      {(customFieldsList.length > 0 || customFieldsChanged) && (
        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
          <span className="theme-muted-text block mb-0.5">الحقول الإضافية:</span>
          {customFieldsList.length === 0 ? (
            <span className={customFieldsChanged ? 'font-semibold text-[#004D46]' : 'theme-muted-text'}>
              بدون حقول إضافية
            </span>
          ) : (
            <div className="space-y-0.5">
              {customFieldsList.map((f, idx) => (
                <div key={idx} className={customFieldsChanged ? 'font-semibold text-[#004D46]' : ''}>
                  <span>{f.label}: </span>
                  <span>{f.value || '—'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const ChangeRequestsModal: React.FC<ChangeRequestsModalProps> = ({
  account,
  requests,
  contacts = [],
  onClose,
  onToast,
  onCleared,
  onBack,
  dockedInGear = false,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [filterType, setFilterType] = useState<'all' | 'create' | 'update' | 'delete'>('all');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const currentAuthCtx = {
    isSignedIn: Boolean(auth.currentUser),
    uid: auth.currentUser?.uid ?? null,
    emailVerified: Boolean(auth.currentUser?.emailVerified),
  };

  const reviewPermission = canReviewChangeRequests(account, currentAuthCtx);
  const isAdmin = reviewPermission.allowed;
  const isSuperAdmin =
    isAdmin &&
    account.role === 'super_admin' &&
    account.active !== false;

  const handleConfirmClearAll = async () => {
    if (!isSuperAdmin || clearingAll) return;
    setErrorMsg('');
    setClearingAll(true);
    try {
      const deletedCount = await clearAllChangeRequests(account);
      setShowClearConfirm(false);
      onCleared?.();
      if (deletedCount > 0) {
        onToast(`تم مسح ${deletedCount} طلب تعديل سابق بنجاح`);
      } else {
        onToast('لا توجد طلبات تعديل لحذفها');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر مسح طلبات التعديل السابقة');
      setShowClearConfirm(false);
    } finally {
      setClearingAll(false);
    }
  };

  const contactById = useMemo(
    () => new Map(contacts.map((c) => [c.id, c])),
    [contacts]
  );

  const visibleRequests = useMemo(
    () =>
      requests.filter((r) => {
        if (filterStatus !== 'all' && r.status !== filterStatus) return false;
        if (filterType !== 'all' && r.requestType !== filterType) return false;
        return true;
      }),
    [requests, filterStatus, filterType]
  );

  const handleDecision = async (req: ChangeRequest, decision: 'approved' | 'rejected') => {
    if (busyId) return;
    const policyCheck = canDecideChangeRequest(account, req, decision, {
      isSignedIn: Boolean(auth.currentUser),
      uid: auth.currentUser?.uid ?? null,
      emailVerified: Boolean(auth.currentUser?.emailVerified),
    });
    if (!policyCheck.allowed) {
      const deniedMsg = policyCheck.reason || 'غير مصرح لك بالموافقة على الطلبات أو رفضها.';
      setErrorMsg(deniedMsg);
      onToast(deniedMsg);
      return;
    }
    setErrorMsg('');
    setBusyId(req.id);
    try {
      await reviewChangeRequest(account, req, decision, reviewNotes[req.id] || '');
      if (decision === 'approved') {
        if (req.requestType === 'delete') {
          onToast(`تمت الموافقة على الحذف ونقل (${req.proposedData.name}) إلى سلة المحذوفات`);
        } else if (req.requestType === 'create') {
          onToast(`تمت الموافقة وإضافة (${req.proposedData.name}) إلى الدليل`);
        } else {
          onToast(`تمت الموافقة وحفظ تعديلات (${req.proposedData.name})`);
        }
      } else {
        onToast(`تم رفض الطلب (${req.proposedData.name}) وبقيت البيانات الأصلية كما هي`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تنفيذ المراجعة');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-2 sm:p-4" dir="rtl">
      <div className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-xl flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-6 py-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="text-lg font-bold truncate">طلبات التعديل</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Status, Operation Type & Actions Toolbar (single scrollable RTL row) */}
        {isAdmin && (
          <div className="border-b border-slate-200 dark:border-slate-700 px-4 sm:px-6 py-3">
            <ScrollableFadeRow ariaLabel="شريط أدوات طلبات التعديل">
              {(
                [
                  { id: 'all', label: `الكل (${requests.length})` },
                  {
                    id: 'pending',
                    label: `قيد المراجعة (${requests.filter((r) => r.status === 'pending').length})`,
                  },
                  {
                    id: 'approved',
                    label: `تمت الموافقة (${requests.filter((r) => r.status === 'approved').length})`,
                  },
                  {
                    id: 'rejected',
                    label: `مرفوض (${requests.filter((r) => r.status === 'rejected').length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={filterStatus === tab.id}
                  onClick={() => setFilterStatus(tab.id)}
                  className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    filterStatus === tab.id
                      ? 'border-[#004D46] bg-[#004D46] text-white shadow-sm ring-1 ring-[#004D46]/30'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <select
                value={filterType}
                onChange={(e) =>
                  setFilterType(e.target.value as 'all' | 'create' | 'update' | 'delete')
                }
                className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 py-1.5 text-xs font-medium"
                aria-label="تصفية حسب نوع العملية"
              >
                <option value="all">كل العمليات</option>
                <option value="update">طلبات التعديل</option>
                <option value="delete">طلبات الحذف</option>
                <option value="create">طلبات الإضافة</option>
              </select>

              {isSuperAdmin && (
                <button
                  type="button"
                  disabled={clearingAll || Boolean(busyId) || requests.length === 0}
                  onClick={() => setShowClearConfirm(true)}
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-800/70 dark:text-red-400 dark:hover:bg-red-950/30 disabled:opacity-45"
                >
                  <Icon name="trash" className="h-3.5 w-3.5 shrink-0" />
                  <span>مسح الطلبات السابقة</span>
                </button>
              )}
            </ScrollableFadeRow>
          </div>
        )}

        <div className="p-6 overflow-y-auto flex-1 space-y-3">
          {!isAdmin ? (
            <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-4 py-6 text-center text-sm font-semibold text-red-700 dark:text-red-300">
              {reviewPermission.reason ||
                'مراجعة طلبات التعديل والاعتماد أو الرفض مقتصرة على المشرفين والمدير الرئيسي فقط.'}
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {errorMsg}
                </div>
              )}

              {dockedInGear && showClearConfirm && isSuperAdmin && (
                <div
                  role="alertdialog"
                  aria-label="تأكيد مسح الطلبات السابقة"
                  className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 space-y-3"
                >
                  <div className="text-sm font-bold text-red-700 dark:text-red-300 flex items-center gap-2">
                    <Icon name="alert-triangle" className="h-4 w-4 shrink-0" />
                    <span>تأكيد مسح الطلبات السابقة</span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    سيتم حذف جميع طلبات التعديل السابقة نهائيًا، ولا يمكن التراجع.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={clearingAll}
                      onClick={() => setShowClearConfirm(false)}
                      className="rounded-lg border border-slate-300 dark:border-slate-600 px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={clearingAll}
                      onClick={() => void handleConfirmClearAll()}
                      className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {clearingAll ? 'جارٍ الحذف...' : 'حذف'}
                    </button>
                  </div>
                </div>
              )}

              {visibleRequests.length === 0 ? (
                <div className="py-12 text-center text-sm theme-muted-text">
                  {requests.length === 0
                    ? 'لا توجد طلبات تعديل'
                    : 'لا توجد طلبات تعديل ضمن هذا التصنيف حالياً.'}
                </div>
              ) : (
            visibleRequests.map((req) => {
              const pd = req.proposedData;
              const liveTarget = req.targetContactId
                ? contactById.get(req.targetContactId)
                : undefined;

              const oldSnapshot: ChangeRequestProposedData | undefined =
                req.status === 'pending' && liveTarget
                  ? contactToCompareShape(liveTarget)
                  : req.previousData || (liveTarget ? contactToCompareShape(liveTarget) : undefined);

              const isMissingTarget =
                req.status === 'pending' &&
                (req.requestType === 'update' || req.requestType === 'delete') &&
                contacts.length > 0 &&
                !liveTarget;

              const isStaleVersion =
                req.status === 'pending' &&
                (req.requestType === 'update' || req.requestType === 'delete') &&
                Boolean(
                  liveTarget &&
                    typeof req.targetVersion === 'number' &&
                    req.targetVersion >= 1 &&
                    liveTarget.version !== req.targetVersion
                );

              const approveBlocked = isMissingTarget || isStaleVersion;

              return (
                <div
                  key={req.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold ${
                          req.requestType === 'delete'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : req.requestType === 'update'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-teal-50 text-[#004D46] border border-teal-200'
                        }`}
                      >
                        {req.requestType === 'delete' && <Icon name="trash" className="h-3 w-3" />}
                        <span>
                          {req.requestType === 'create'
                            ? 'طلب إضافة جديدة'
                            : req.requestType === 'update'
                            ? 'طلب تعديل سجل'
                            : 'طلب حذف سجل'}
                        </span>
                      </span>
                      <span className="font-bold text-sm">{pd.name}</span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      {req.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-amber-800">
                          <Icon name="clock" className="h-3.5 w-3.5" />
                          <span>قيد المراجعة</span>
                        </span>
                      )}
                      {req.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[#009B72]">
                          <Icon name="check-circle" className="h-3.5 w-3.5" />
                          <span>تمت الموافقة</span>
                        </span>
                      )}
                      {req.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2.5 py-0.5 text-red-700">
                          <Icon name="x-circle" className="h-3.5 w-3.5" />
                          <span>مرفوض</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-xs theme-muted-text space-y-1">
                    <div>
                      صاحب الطلب: <strong>{req.requesterName}</strong>
                      {req.requesterUid !== 'visitor' && ` (${req.requesterEmail})`} ·{' '}
                      <span className="tabular-nums">
                        {new Date(req.createdAt).toLocaleString('ar-YE-u-nu-latn')}
                      </span>
                    </div>
                    {req.reason && (
                      <div>
                        سبب الطلب: <span className="font-medium">{req.reason}</span>
                      </div>
                    )}
                  </div>

                  {/* Old vs New Comparison for Update, Full Preview for Delete / Create */}
                  {req.requestType === 'update' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {oldSnapshot ? (
                        <DataSnapshotBox
                          title="البيانات الحالية (قبل التعديل)"
                          data={oldSnapshot}
                          compareWith={pd}
                          tone="neutral"
                        />
                      ) : (
                        <div className="rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 text-xs space-y-1">
                          <div className="font-bold">البيانات السابقة</div>
                          <div className="theme-muted-text">
                            {req.previousSummary || 'غير متوفرة'}
                          </div>
                        </div>
                      )}
                      <DataSnapshotBox
                        title="البيانات المقترحة (بعد التعديل)"
                        data={pd}
                        compareWith={oldSnapshot}
                        tone="proposed"
                      />
                    </div>
                  )}

                  {req.requestType === 'delete' && (
                    <div className="space-y-2">
                      <DataSnapshotBox
                        title="معاينة السجل المطلوب حذفه"
                        data={oldSnapshot || pd}
                        tone="danger"
                      />
                      {req.status === 'pending' && (
                        <div className="text-[11px] text-red-700 dark:text-red-400">
                          لا يُحذف السجل ولا يُنقل إلى سلة المحذوفات إلا بعد موافقة المشرف.
                        </div>
                      )}
                    </div>
                  )}

                  {req.requestType === 'create' && (
                    <DataSnapshotBox
                      title="بيانات جهة الاتصال الجديدة المقترحة"
                      data={pd}
                      tone="proposed"
                    />
                  )}

                  {/* Stale / Missing Target Warning */}
                  {(isMissingTarget || isStaleVersion) && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                      <Icon name="alert-triangle" className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        {isMissingTarget
                          ? 'جهة الاتصال المستهدفة لم تعد موجودة في الدليل (ربما حُذفت مسبقاً). يمكنك رفض هذا الطلب لإغلاقه.'
                          : 'تغيّرت بيانات جهة الاتصال في الدليل بعد تقديم هذا الطلب. يمنع النظام اعتماد الطلبات المتقادمة دون إعادة مراجعة البيانات الحالية؛ يمكنك رفضه.'}
                      </div>
                    </div>
                  )}

                  {/* Decision Audit Metadata */}
                  {req.status !== 'pending' && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs space-y-0.5">
                      <div>
                        المشرف المراجع: <strong>{req.reviewedByName || 'مشرف'}</strong>
                        {req.reviewedAt && (
                          <>
                            {' · '}
                            <span className="tabular-nums">
                              {new Date(req.reviewedAt).toLocaleString('ar-YE-u-nu-latn')}
                            </span>
                          </>
                        )}
                      </div>
                      {req.reviewNote && (
                        <div className="theme-muted-text">ملاحظة المراجعة: {req.reviewNote}</div>
                      )}
                    </div>
                  )}

                  {isAdmin && req.status === 'pending' && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700">
                      <ScrollableFadeRow ariaLabel="إجراءات مراجعة الطلب">
                        <input
                          type="text"
                          value={reviewNotes[req.id] || ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          maxLength={500}
                          placeholder="ملاحظة المراجعة (اختياري)"
                          className="flex-1 min-w-[180px] shrink-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === req.id || approveBlocked}
                          onClick={() => void handleDecision(req, 'approved')}
                          className={`shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45 ${
                            req.requestType === 'delete' ? 'bg-red-600' : 'bg-[#009B72]'
                          }`}
                        >
                          {busyId === req.id
                            ? 'جارٍ التنفيذ...'
                            : req.requestType === 'delete'
                            ? 'الموافقة ونقل إلى السلة'
                            : 'الموافقة والاعتماد'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleDecision(req, 'rejected')}
                          className="shrink-0 whitespace-nowrap rounded-lg border border-red-300 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          رفض
                        </button>
                      </ScrollableFadeRow>
                    </div>
                  )}
                </div>
              );
            })
              )}
            </>
          )}
        </div>
      </div>

      {!dockedInGear && showClearConfirm && isSuperAdmin && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/60 p-4"
          dir="rtl"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="clear-requests-title"
        >
          <div className="w-full max-w-md rounded-2xl border theme-border theme-surface p-6 shadow-2xl space-y-4">
            <h3 id="clear-requests-title" className="text-base font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
              <Icon name="alert-triangle" className="h-5 w-5 shrink-0" />
              <span>تأكيد مسح الطلبات السابقة</span>
            </h3>
            <p className="text-sm leading-relaxed">
              سيتم حذف جميع طلبات التعديل السابقة نهائيًا، ولا يمكن التراجع.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setShowClearConfirm(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => void handleConfirmClearAll()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {clearingAll ? 'جارٍ الحذف...' : 'حذف'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
