import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

interface ForgotPasswordModalProps {
  initialEmail?: string;
  cooldown: number;
  sending: boolean;
  error: string;
  success: string;
  onSubmit: (email: string) => void | Promise<void>;
  onClose: () => void;
}

export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  initialEmail = '',
  cooldown,
  sending,
  error,
  success,
  onSubmit,
  onClose,
}) => {
  const [email, setEmail] = useState(initialEmail);

  useEffect(() => {
    setEmail(initialEmail);
  }, [initialEmail]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onSubmit(email);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/65 p-4 overflow-hidden overscroll-none backdrop-blur-[2px]"
      dir="rtl"
      onClick={onClose}
    >
      <div
        data-anchor-max-width="400"
        className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-2xl text-right flex flex-col max-h-[90dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4 sm:px-7 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-[#E2ECE9] dark:bg-teal-950/60 flex items-center justify-center shrink-0">
              <Icon name="users" className="h-5 w-5 text-[#004D46] dark:text-teal-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold">دليل الدفعة 40 و41</h2>
              <p className="text-xs theme-muted-text flex items-center gap-1.5 mt-0.5">
                <Icon name="key-round" className="h-3.5 w-3.5 shrink-0" />
                <span>إعادة تعيين كلمة المرور</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 theme-muted-text hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-7 space-y-5">
          <p className="text-xs sm:text-sm theme-muted-text leading-relaxed">
            أدخل بريدك الإلكتروني وسنرسل لك رابطاً لإعادة تعيين كلمة المرور.
          </p>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-700 dark:text-red-300 leading-relaxed"
            >
              {error}
            </div>
          )}

          {success && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5 leading-relaxed"
            >
              <Icon name="check-circle" className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label className="block text-xs sm:text-sm font-semibold mb-1.5">
                البريد الإلكتروني
              </label>
              <div className="relative">
                <Icon name="mail" className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute right-3.5 top-3.5" />
                <input
                  type="email"
                  autoComplete="email"
                  autoFocus
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-slate-900 dark:text-slate-100 pr-10 pl-3.5 py-2.5 text-sm text-left focus:border-[#004D46] dark:focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sending || cooldown > 0}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition-all"
            >
              {sending ? (
                <>
                  <Icon name="refresh-cw" className="h-4 w-4 animate-spin shrink-0" />
                  <span>جارٍ الإرسال...</span>
                </>
              ) : cooldown > 0 ? (
                <span>إعادة الإرسال بعد {cooldown} ثانية</span>
              ) : (
                <span>إرسال رابط إعادة التعيين</span>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              العودة إلى تسجيل الدخول
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
