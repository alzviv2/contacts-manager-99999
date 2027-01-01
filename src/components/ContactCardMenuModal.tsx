import React, { useEffect, useRef, useState } from 'react';
import {
  buildContactTextSummary,
  buildWhatsAppAppUrl,
} from '../services/exportEngine';
import { fetchContactAuditLogs } from '../services/firestoreService';
import { getDisplayCountryName } from '../data/yemenData';
import type { AuditLog, Contact, UserAccount, UserRole } from '../types/contact';
import { ACTION_LABELS } from './AuditLogsModal';
import { Icon } from './Icon';
import { SmsIcon } from './SmsIcon';
import { WhatsAppIcon } from './WhatsAppIcon';
import { copyTextToClipboard } from '../utils/browserHelpers';

interface ContactCardMenuModalProps {
  contact: Contact;
  account?: UserAccount | null;
  userRole: UserRole;
  canAdminActions: boolean;
  isFavorite?: boolean;
  onEdit: (contact: Contact) => void;
  onRequestEdit?: (contact: Contact) => void;
  onDelete: (contact: Contact) => Promise<void>;
  onRequestDelete?: (contact: Contact, reason: string) => Promise<void>;
  onToggleFavorite?: (contact: Contact) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

type ActionKey = 'trash' | 'edit' | 'star' | 'history' | 'copy' | 'mail';

export const ContactCardMenuModal: React.FC<ContactCardMenuModalProps> = ({
  contact,
  account = null,
  userRole,
  canAdminActions,
  isFavorite = false,
  onEdit,
  onRequestEdit,
  onDelete,
  onRequestDelete,
  onToggleFavorite,
  onToast,
  onClose,
}) => {
  const isSignedInUser = Boolean(account && account.active);
  const isSuperAdmin = Boolean(isSignedInUser && account?.role === 'super_admin');
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRequestDelete, setConfirmRequestDelete] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [submittingDelete, setSubmittingDelete] = useState(false);

  const [hoveredAction, setHoveredAction] = useState<ActionKey | null>(null);
  const [pressedAction, setPressedAction] = useState<ActionKey | null>(null);
  const tooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyLogs, setHistoryLogs] = useState<AuditLog[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    return () => {
      if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showHistoryModal || !isSuperAdmin) return;
    let mounted = true;
    const loadHistory = async () => {
      setLoadingHistory(true);
      try {
        const res = await fetchContactAuditLogs(contact.id, account);
        if (mounted) setHistoryLogs(res);
      } finally {
        if (mounted) setLoadingHistory(false);
      }
    };
    void loadHistory();
    return () => {
      mounted = false;
    };
  }, [showHistoryModal, contact.id, isSuperAdmin, account]);

  const triggerActionTooltip = (key: ActionKey) => {
    setPressedAction(key);
    if (tooltipTimerRef.current) clearTimeout(tooltipTimerRef.current);
    tooltipTimerRef.current = setTimeout(() => {
      setPressedAction(null);
    }, 2000);
  };

  const addressSummary = [
    getDisplayCountryName(contact.country, contact.governorate),
    contact.governorate,
    contact.district,
    contact.subDistrict,
    contact.village,
    contact.street,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' - ');

  const handleCopyPhone = async (phone: string) => {
    const copied = await copyTextToClipboard(phone);
    if (copied) {
      onToast('تم نسخه إلى الحافظة');
    }
  };

  const handleCopyFullData = async () => {
    triggerActionTooltip('copy');
    const baseSummary = buildContactTextSummary([contact]);
    const customLines = (contact.customFields || [])
      .filter((f) => f.label.trim())
      .map((f) => `${f.label.trim()}: ${f.value.trim() || '—'}`);
    const fullText = [baseSummary, ...customLines].filter(Boolean).join('\n');
    const copied = await copyTextToClipboard(fullText);
    if (copied) {
      setCopiedSummary(true);
      onToast('تم نسخه إلى الحافظة');
      setTimeout(() => setCopiedSummary(false), 1600);
    }
  };

  const handleTrashClick = () => {
    triggerActionTooltip('trash');
    if (canAdminActions) {
      setConfirmDelete((v) => !v);
      return;
    }
    if (userRole === 'user' && onRequestDelete) {
      setConfirmRequestDelete((v) => !v);
      return;
    }
    onToast('سجّل الدخول أو الحذف مخصص للمشرفين والمدير الرئيسي فقط.');
  };

  const handleAdminDelete = async () => {
    setSubmittingDelete(true);
    try {
      await onDelete(contact);
      onClose();
    } finally {
      setSubmittingDelete(false);
    }
  };

  const handleUserRequestDelete = async () => {
    if (!onRequestDelete) return;
    setSubmittingDelete(true);
    try {
      await onRequestDelete(contact, deleteReason);
      onClose();
    } finally {
      setSubmittingDelete(false);
    }
  };

  const allActionItems: Array<{
    key: ActionKey;
    label: string;
    icon: React.ReactNode;
    className: string;
    href?: string;
    onClick: () => void;
  }> = [
    {
      key: 'trash',
      label:
        userRole === 'user' && onRequestDelete
          ? 'طلب حذف'
          : 'حذف',
      icon: <Icon name="trash" />,
      className:
        'border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50',
      onClick: handleTrashClick,
    },
    {
      key: 'edit',
      label: 'تعديل جهة الاتصال',
      icon: <Icon name="user-edit" />,
      className:
        'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[#004D46] dark:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-700',
      onClick: () => {
        triggerActionTooltip('edit');
        onClose();
        onEdit(contact);
      },
    },
    {
      key: 'star',
      label: isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة',
      icon: <Icon name="star" className="text-amber-500" />,
      className: isFavorite
        ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300'
        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30',
      onClick: () => {
        triggerActionTooltip('star');
        onToggleFavorite?.(contact);
        onClose();
      },
    },
    {
      key: 'history',
      label: 'سجل النشاط',
      icon: <Icon name="history" />,
      className:
        'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)]',
      onClick: () => {
        triggerActionTooltip('history');
        setShowHistoryModal(true);
      },
    },
    {
      key: 'copy',
      label: 'نسخ بيانات جهة الاتصال',
      icon: copiedSummary ? (
        <Icon name="check" className="text-[#009B72]" />
      ) : (
        <Icon name="copy" />
      ),
      className:
        'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[#004D46] dark:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-700',
      onClick: () => {
        void handleCopyFullData();
      },
    },
    {
      key: 'mail',
      label: 'إرسال طلب تعديل',
      icon: (
        <svg
          viewBox="0 0 24 24"
          width={20}
          height={20}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0"
          aria-hidden="true"
        >
          <path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8"></path>
          <path d="m3.5 7.5 7.4 5a2 2 0 0 0 2.2 0l7.4-5"></path>
          <path d="m16 19 2 2 4-4"></path>
        </svg>
      ),
      className:
        'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[#004D46] dark:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-700',
      onClick: () => {
        triggerActionTooltip('mail');
        onClose();
        if (onRequestEdit) {
          onRequestEdit(contact);
        } else {
          onEdit(contact);
        }
      },
    },
  ];

  const actionItems = allActionItems.filter((item) => {
    if (item.key === 'edit') return canAdminActions;
    if (item.key === 'trash') {
      return canAdminActions || Boolean(isSignedInUser && userRole === 'user' && onRequestDelete);
    }
    if (item.key === 'history') return isSuperAdmin;
    if (item.key === 'mail') return !canAdminActions;
    return true;
  });

  return (
    <div
      className="modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 p-2 sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        data-anchor-max-width="440"
        className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700 px-4 py-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              data-avatar="true"
              className="avatar inline-flex h-[2.5em] w-[2.5em] shrink-0 items-center justify-center rounded-full bg-[#004D46]/10 text-[#004D46] dark:bg-teal-900/40 dark:text-teal-200"
            >
              <Icon name="user" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">{contact.name}</h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] theme-muted-text mt-0.5">
                {contact.batchNumber.trim() && (
                  <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold theme-surface tabular-nums">
                    <Icon name="layers" size={20} className="shrink-0" />
                    <span>الدفعة {contact.batchNumber.trim()}</span>
                  </span>
                )}
                {addressSummary && (
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <Icon name="map-pin" size={20} className="text-[#20B2A6] shrink-0" />
                    <span className="truncate">{addressSummary}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-tooltip="إغلاق"
            aria-label="إغلاق نافذة التفاصيل"
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all shrink-0"
          >
            <Icon name="x" />
          </button>
        </div>

        {/* Body: Contact Data & Phones */}
        <div className="p-4 overflow-y-auto space-y-3 flex-1">
          {contact.phones.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold theme-muted-text">
                أرقام الهاتف ({contact.phones.length})
              </div>
              {contact.phones.map((phone, idx) => {
                const waUrl = buildWhatsAppAppUrl(
                  phone,
                  contact.country,
                  contact.governorate,
                  contact.district
                );
                return (
                  <div
                    key={`${contact.id}_menu_p_${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-2.5 py-1.5"
                  >
                    <span
                      dir="ltr"
                      data-phone-text="true"
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={() => void handleCopyPhone(phone)}
                      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
                      className="font-mono-tabular text-sm font-semibold select-none cursor-pointer truncate min-w-0 flex-1 text-right"
                    >
                      {phone}
                    </span>

                    <div className="phone-actions-group flex items-center gap-[0.25em] shrink-0 m-0 p-0">
                      <a
                        href={`tel:${phone}`}
                        data-tooltip="اتصال"
                        aria-label={`اتصال بـ ${phone}`}
                        className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-teal-50 dark:hover:bg-teal-950/40 active:scale-90 transition-all"
                      >
                        <Icon name="phone" size={20} className="text-[#20B2A6]" />
                      </a>
                      {waUrl && (
                        <a
                          href={waUrl}
                          data-whatsapp-preserved="true"
                          data-tooltip="محادثة واتساب"
                          aria-label={`محادثة واتساب مع ${phone}`}
                          className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 active:scale-90 transition-all"
                        >
                          <WhatsAppIcon className="text-[#25D366]" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          window.location.href = `sms:${phone}`;
                        }}
                        data-tooltip="رسالة SMS"
                        aria-label={`رسالة نصية إلى ${phone}`}
                        className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-teal-50 dark:hover:bg-teal-950/40 active:scale-90 transition-all"
                      >
                        <SmsIcon className="text-[#0891b2]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs theme-muted-text">لا توجد أرقام هاتف مسجلة.</p>
          )}

          {canAdminActions && confirmDelete && (
            <div className="rounded-xl border border-red-300 dark:border-red-800/60 bg-red-50 dark:bg-red-950/30 p-3 space-y-2">
              <div className="text-xs font-bold text-red-800 dark:text-red-200">
                تأكيد نقل «{contact.name}» إلى سلة المحذوفات؟
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={submittingDelete}
                  onClick={() => void handleAdminDelete()}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {submittingDelete ? 'جارٍ النقل...' : 'تأكيد'}
                </button>
              </div>
            </div>
          )}

          {userRole === 'user' && onRequestDelete && confirmRequestDelete && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="سبب طلب الحذف (اختياري)"
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRequestDelete(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={submittingDelete}
                  onClick={() => void handleUserRequestDelete()}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {submittingDelete ? 'جارٍ الإرسال...' : 'إرسال الطلب'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Single Horizontal Row of Equal Icon-Only Buttons */}
        <div className="border-t border-slate-200 dark:border-slate-700 px-4 py-3 shrink-0 overflow-visible">
          <div className="icon-actions-row flex items-center gap-1.5 sm:gap-2">
            {actionItems.map((item, idx) => {
              const showTooltip = pressedAction === item.key || hoveredAction === item.key;
              const isFirst = idx === 0;
              const isLast = idx === actionItems.length - 1;
              const tooltipPosClass = isFirst
                ? 'right-0'
                : isLast
                ? 'left-0'
                : 'left-1/2 -translate-x-1/2';
              const arrowPosClass = isFirst
                ? 'right-4'
                : isLast
                ? 'left-4'
                : 'left-1/2 -translate-x-1/2';

              return (
                <div key={item.key} className="relative flex-1 min-w-0">
                  {showTooltip && (
                    <div
                      role="tooltip"
                      dir="rtl"
                      className={`pointer-events-none absolute bottom-full mb-2 z-50 whitespace-nowrap rounded-md border border-[var(--app-border)] bg-[var(--app-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--app-text)] shadow-lg ${tooltipPosClass}`}
                    >
                      {item.label}
                      <span
                        aria-hidden="true"
                        className={`absolute top-full -mt-1 h-2 w-2 rotate-45 border-b border-r border-[var(--app-border)] bg-[var(--app-elevated)] ${arrowPosClass}`}
                      />
                    </div>
                  )}

                  {item.href ? (
                    <a
                      href={item.href}
                      target="_top"
                      rel="noopener noreferrer"
                      data-own-tooltip="true"
                      aria-label={item.label}
                      onMouseEnter={() => setHoveredAction(item.key)}
                      onMouseLeave={() =>
                        setHoveredAction((curr) => (curr === item.key ? null : curr))
                      }
                      onFocus={() => setHoveredAction(item.key)}
                      onBlur={() =>
                        setHoveredAction((curr) => (curr === item.key ? null : curr))
                      }
                      onClick={item.onClick}
                      className={`w-full min-h-[48px] min-w-0 sm:min-w-[48px] inline-flex items-center justify-center rounded-xl border active:scale-95 transition-all duration-150 ${item.className}`}
                    >
                      {item.icon}
                    </a>
                  ) : (
                    <button
                      type="button"
                      data-own-tooltip="true"
                      aria-label={item.label}
                      onMouseEnter={() => setHoveredAction(item.key)}
                      onMouseLeave={() =>
                        setHoveredAction((curr) => (curr === item.key ? null : curr))
                      }
                      onFocus={() => setHoveredAction(item.key)}
                      onBlur={() =>
                        setHoveredAction((curr) => (curr === item.key ? null : curr))
                      }
                      onClick={item.onClick}
                      className={`w-full min-h-[48px] min-w-0 sm:min-w-[48px] inline-flex items-center justify-center rounded-xl border active:scale-95 transition-all duration-150 ${item.className}`}
                    >
                      {item.icon}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {showHistoryModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-2 sm:p-4"
          dir="rtl"
          onClick={(e) => {
            e.stopPropagation();
            setShowHistoryModal(false);
          }}
        >
          <div
            data-anchor-max-width="500"
            className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b theme-border px-4 sm:px-6 py-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon name="history" size={20} className="h-5 w-5 text-[var(--app-accent)] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">سجل النشاط</h3>
                  <p className="text-xs theme-muted-text truncate">{contact.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                aria-label="إغلاق سجل النشاط"
                data-tooltip="إغلاق"
                className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl border theme-border bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-accent-soft)] transition-colors shrink-0"
              >
                <Icon name="x" size={20} className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5">
              {loadingHistory ? (
                <div className="rounded-xl border border-dashed theme-border p-6 text-center text-sm theme-muted-text">
                  جارٍ تحميل سجل النشاط...
                </div>
              ) : historyLogs.length === 0 ? (
                <div className="rounded-xl border border-dashed theme-border p-6 text-center text-sm theme-muted-text">
                  لا توجد عمليات مسجلة لهذه الجهة حتى الآن
                </div>
              ) : (
                historyLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border theme-border theme-elevated p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-lg border theme-border theme-accent-soft px-2 py-0.5 text-xs font-bold">
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="text-[11px] theme-muted-text tabular-nums">
                        {new Date(log.timestamp).toLocaleString('ar')}
                      </span>
                    </div>
                    {log.details && (
                      <div className="text-xs sm:text-sm leading-relaxed break-words">
                        {log.details}
                      </div>
                    )}
                    {log.actorName && (
                      <div className="text-[11px] theme-muted-text">
                        بواسطة: {log.actorName}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
