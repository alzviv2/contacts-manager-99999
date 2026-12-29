import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { PublicSavedAccount } from '../services/savedAccounts';

interface SavedAccountAvatarProps {
  account: PublicSavedAccount;
  sizeClass?: string;
  textClass?: string;
}

const SavedAccountAvatar: React.FC<SavedAccountAvatarProps> = ({
  account,
  sizeClass = 'h-14 w-14',
  textClass = 'text-xl',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [account.photoURL]);

  if (account.photoURL && !imgFailed) {
    return (
      <img
        src={account.photoURL}
        alt={account.displayName}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-[#E2ECE9] dark:bg-teal-950/70 border border-teal-200/80 dark:border-teal-800 flex items-center justify-center font-bold text-[#004D46] dark:text-teal-200 shrink-0 ${textClass}`}
    >
      {account.initial}
    </div>
  );
};

interface SavedAccountsGridProps {
  savedAccounts: PublicSavedAccount[];
  signingInUid: string | null;
  onSelectAccount: (acc: PublicSavedAccount) => void;
  onRemoveAccount: (uid: string) => Promise<void> | void;
  onUseAnotherAccount: () => void;
}

const LONG_PRESS_DURATION_MS = 550;
const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

export const SavedAccountsGrid: React.FC<SavedAccountsGridProps> = ({
  savedAccounts,
  signingInUid,
  onSelectAccount,
  onRemoveAccount,
  onUseAnotherAccount,
}) => {
  const [menuUid, setMenuUid] = useState<string | null>(null);
  const [confirmRemoveAccount, setConfirmRemoveAccount] =
    useState<PublicSavedAccount | null>(null);
  const [removing, setRemoving] = useState(false);

  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredUidRef = useRef<string | null>(null);

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  useEffect(() => clearPressTimer, []);

  // Close menus if savedAccounts list changes
  useEffect(() => {
    if (menuUid && !savedAccounts.some((a) => a.uid === menuUid)) {
      setMenuUid(null);
    }
    if (
      confirmRemoveAccount &&
      !savedAccounts.some((a) => a.uid === confirmRemoveAccount.uid)
    ) {
      setConfirmRemoveAccount(null);
    }
  }, [confirmRemoveAccount, menuUid, savedAccounts]);

  const handleConfirmRemoval = async () => {
    if (!confirmRemoveAccount || removing) return;
    setRemoving(true);
    try {
      await onRemoveAccount(confirmRemoveAccount.uid);
      setConfirmRemoveAccount(null);
      setMenuUid(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          الحسابات المحفوظة
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          اضغط على الحساب للمتابعة بتسجيل الدخول، أو اضغط مطوّلاً لإزالة الحساب من هذا الجهاز.
        </p>
      </div>

      {confirmRemoveAccount && (
        <div
          role="alertdialog"
          aria-label="تأكيد إزالة الحساب"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <Icon
              name="alert-triangle"
              size={20}
              className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
            />
            <div className="text-xs text-amber-950 dark:text-amber-100 leading-relaxed space-y-0.5">
              <div className="font-bold">
                هل تريد إزالة حساب «{confirmRemoveAccount.displayName}» من هذا الجهاز؟
              </div>
              <div className="text-amber-800 dark:text-amber-200/90">
                سيتم مسح بيانات الدخول المخزّنة له على هذا الجهاز فقط، دون حذف الحساب من النظام أو أي بيانات.
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={removing}
              onClick={() => setConfirmRemoveAccount(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={removing}
              onClick={() => void handleConfirmRemoval()}
              className="rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              {removing ? 'جارٍ الإزالة...' : 'إزالة الحساب'}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {savedAccounts.map((acc) => {
          const isBusy = signingInUid === acc.uid;
          const isMenuOpen = menuUid === acc.uid;
          const disabled = Boolean(signingInUid) || removing;

          return (
            <div
              key={acc.uid}
              className={`relative rounded-2xl border transition-all flex flex-col ${
                isMenuOpen
                  ? 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 hover:border-[#004D46] dark:hover:border-teal-500'
              }`}
            >
              <button
                type="button"
                disabled={disabled}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  longPressTriggeredUidRef.current = null;
                  clearPressTimer();
                  pressOriginRef.current = { x: e.clientX, y: e.clientY };
                  pressTimerRef.current = setTimeout(() => {
                    longPressTriggeredUidRef.current = acc.uid;
                    setMenuUid(acc.uid);
                    setConfirmRemoveAccount(null);
                  }, LONG_PRESS_DURATION_MS);
                }}
                onPointerMove={(e) => {
                  if (!pressOriginRef.current) return;
                  const dx = Math.abs(e.clientX - pressOriginRef.current.x);
                  const dy = Math.abs(e.clientY - pressOriginRef.current.y);
                  if (dx > LONG_PRESS_MOVE_THRESHOLD_PX || dy > LONG_PRESS_MOVE_THRESHOLD_PX) {
                    clearPressTimer();
                  }
                }}
                onPointerUp={clearPressTimer}
                onPointerCancel={clearPressTimer}
                onPointerLeave={clearPressTimer}
                onContextMenu={(e) => {
                  e.preventDefault();
                  clearPressTimer();
                  longPressTriggeredUidRef.current = acc.uid;
                  setMenuUid(acc.uid);
                  setConfirmRemoveAccount(null);
                }}
                onClick={() => {
                  if (longPressTriggeredUidRef.current === acc.uid) {
                    longPressTriggeredUidRef.current = null;
                    return;
                  }
                  if (isMenuOpen) {
                    setMenuUid(null);
                    return;
                  }
                  onSelectAccount(acc);
                }}
                className="w-full p-3.5 flex-1 flex flex-col items-center justify-center text-center gap-2 select-none rounded-2xl disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#004D46]"
              >
                <SavedAccountAvatar account={acc} />

                <div className="w-full min-w-0 space-y-0.5">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {acc.displayName}
                  </div>
                  <div
                    dir="ltr"
                    className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
                  >
                    {acc.email}
                  </div>
                </div>

                {isBusy ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 text-[11px] font-semibold text-[#004D46] dark:text-teal-200">
                    <Icon name="refresh-cw" size={14} className="h-3 w-3 animate-spin" />
                    <span>جارٍ الدخول...</span>
                  </span>
                ) : acc.sessionExpired ? (
                  <span className="rounded-lg border border-amber-300/80 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                    {acc.providerId === 'google.com' ? 'متابعة عبر Google' : 'يتطلب كلمة المرور'}
                  </span>
                ) : null}
              </button>

              {isMenuOpen && (
                <div className="border-t border-red-200/80 dark:border-red-900/60 p-2 flex items-center gap-1.5 bg-white/80 dark:bg-slate-900/70 rounded-b-2xl">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setConfirmRemoveAccount(acc);
                      setMenuUid(null);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-red-600 hover:bg-red-700 px-2 py-1.5 text-[11px] font-bold text-white transition-colors"
                  >
                    <Icon name="trash" size={14} className="h-3.5 w-3.5 shrink-0" />
                    <span>إزالة الحساب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuUid(null)}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="إلغاء"
                  >
                    <Icon name="x" size={14} className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={Boolean(signingInUid) || removing}
        onClick={onUseAnotherAccount}
        className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors"
      >
        <Icon name="user-plus" size={18} className="h-4.5 w-4.5 text-[#004D46] dark:text-teal-300" />
        <span>تسجيل الدخول بحساب آخر</span>
      </button>
    </div>
  );
};

interface SavedAccountPasswordPromptProps {
  savedAccount: PublicSavedAccount;
  password: string;
  showPassword: boolean;
  rememberMe: boolean;
  signingIn: boolean;
  onPasswordChange: (val: string) => void;
  onToggleShowPassword: () => void;
  onRememberMeChange: (val: boolean) => void;
  onForgotPassword: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onGoogleFallback?: () => void;
  onBack: () => void;
}

export const SavedAccountPasswordPrompt: React.FC<SavedAccountPasswordPromptProps> = ({
  savedAccount,
  password,
  showPassword,
  rememberMe,
  signingIn,
  onPasswordChange,
  onToggleShowPassword,
  onRememberMeChange,
  onForgotPassword,
  onSubmit,
  onGoogleFallback,
  onBack,
}) => {
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#004D46] dark:text-teal-300 hover:underline"
      >
        <Icon name="arrow-right" size={16} className="h-4 w-4" />
        <span>العودة إلى الحسابات المحفوظة</span>
      </button>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex items-center gap-3.5">
        <SavedAccountAvatar account={savedAccount} sizeClass="h-12 w-12" textClass="text-lg" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {savedAccount.displayName}
          </div>
          <div dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {savedAccount.email}
          </div>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              كلمة المرور
            </label>
            <button
              type="button"
              onClick={onForgotPassword}
              className="text-[11px] font-medium text-[#004D46] dark:text-teal-300 hover:underline"
            >
              نسيت كلمة المرور؟
            </button>
          </div>
          <div className="relative">
            <Icon
              name="lock"
              size={20}
              className="text-slate-400 dark:text-slate-500 absolute right-3 top-3"
            />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              dir="ltr"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-10 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
            />
            <button
              type="button"
              onClick={onToggleShowPassword}
              className="absolute left-2.5 top-2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            >
              {showPassword ? (
                <Icon name="eye-off" size={20} className="h-4 w-4" />
              ) : (
                <Icon name="eye" size={20} className="h-4 w-4" />
              )}
            </button>
          </div>

          <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => onRememberMeChange(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#004D46]"
            />
            <span>تذكّرني</span>
          </label>
        </div>

        <button
          type="submit"
          disabled={signingIn}
          className="w-full rounded-xl bg-[#004D46] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition-opacity"
        >
          {signingIn ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}
        </button>
      </form>

      {savedAccount.providerId === 'google.com' && onGoogleFallback && (
        <div className="pt-1">
          <button
            type="button"
            disabled={signingIn}
            onClick={onGoogleFallback}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors"
          >
            <Icon name="google" size={16} className="h-4 w-4 text-[#004D46] dark:text-teal-300" />
            <span>أو المتابعة عبر حساب جوجل</span>
          </button>
        </div>
      )}
    </div>
  );
};
