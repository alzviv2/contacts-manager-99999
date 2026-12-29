import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { Icon } from './Icon';
import { auth, OFFICIAL_APP_URL } from '../firebase';
import {
  ANDROID_APP_PACKAGE_ID,
  buildAndroidAppLinkIntentUrl,
  classifyAuthActionError,
  evaluatePasswordStrength,
  isAndroidUserAgent,
  mapFirebaseAuthError,
  validatePasswordResetConfirmation,
} from '../services/authHelpers';

type ActionMode = 'resetPassword' | 'verifyEmail' | 'recoverEmail' | '';

type PageStatus =
  | 'loading'
  | 'reset_form'
  | 'reset_success'
  | 'no_action_params'
  | 'verify_success'
  | 'incomplete_link'
  | 'expired_link'
  | 'used_or_invalid_link'
  | 'error';

interface AuthActionPageProps {
  mode: string;
  oobCode: string;
  apiKey?: string;
  continueUrl?: string;
  apiKeyMismatch?: boolean;
  passwordResetCompleted?: boolean;
  appOpenFailed?: boolean;
  isSignedIn: boolean;
  onGoHome: () => void;
  onGoToLogin: (prefillEmail?: string) => void;
  onRequestNewResetLink: (prefillEmail?: string) => void;
  onRequestNewVerificationLink: () => Promise<void> | void;
  onEmailVerifiedSuccess: () => Promise<void> | void;
  onAfterPasswordReset?: (resetEmail: string) => Promise<void> | void;
}

export const AuthActionPage: React.FC<AuthActionPageProps> = ({
  mode,
  oobCode,
  apiKey = '',
  continueUrl = '',
  apiKeyMismatch = false,
  passwordResetCompleted = false,
  appOpenFailed = false,
  isSignedIn,
  onGoHome,
  onGoToLogin,
  onRequestNewResetLink,
  onRequestNewVerificationLink,
  onEmailVerifiedSuccess,
  onAfterPasswordReset,
}) => {
  const normalizedMode = (mode || '').trim() as ActionMode;
  const cleanOobCode = (oobCode || '').trim();
  const cleanApiKey = (apiKey || '').trim();

  const [status, setStatus] = useState<PageStatus>('loading');
  const [targetEmail, setTargetEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [requestingResend, setRequestingResend] = useState(false);
  const [verifiedSignedIn, setVerifiedSignedIn] = useState<boolean>(isSignedIn);
  const [appFallbackNotice, setAppFallbackNotice] = useState<boolean>(appOpenFailed);

  const processedActionRef = useRef<string>('');
  const resetCompletedRef = useRef<boolean>(false);
  const autoRedirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const androidOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onGoHomeRef = useRef(onGoHome);
  const onEmailVerifiedSuccessRef = useRef(onEmailVerifiedSuccess);
  const onAfterPasswordResetRef = useRef(onAfterPasswordReset);

  useEffect(() => {
    onGoHomeRef.current = onGoHome;
  }, [onGoHome]);

  useEffect(() => {
    onEmailVerifiedSuccessRef.current = onEmailVerifiedSuccess;
  }, [onEmailVerifiedSuccess]);

  useEffect(() => {
    onAfterPasswordResetRef.current = onAfterPasswordReset;
  }, [onAfterPasswordReset]);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const passwordsMatch =
    confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordTooShort = newPassword.length > 0 && newPassword.length < 6;

  useEffect(() => {
    if (appOpenFailed) {
      setAppFallbackNotice(true);
    }
  }, [appOpenFailed]);

  useEffect(() => {
    return () => {
      if (autoRedirectTimerRef.current) {
        clearTimeout(autoRedirectTimerRef.current);
      }
      if (androidOpenTimerRef.current) {
        clearTimeout(androidOpenTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (resetCompletedRef.current) {
      setStatus('reset_success');
      setErrorMsg('');
      return;
    }

    if (passwordResetCompleted && !cleanOobCode && !normalizedMode) {
      resetCompletedRef.current = true;
      setStatus('reset_success');
      setErrorMsg('');
      return;
    }

    if (!cleanOobCode && !normalizedMode) {
      setStatus('no_action_params');
      setErrorMsg('');
      return;
    }

    if (!cleanOobCode || !normalizedMode) {
      setStatus('incomplete_link');
      setErrorMsg(
        !cleanOobCode
          ? 'الرابط غير مكتمل أو يفتقد رمز التحقق المطلوب.'
          : 'الرابط غير مكتمل أو يفتقد نوع الإجراء المطلوب.'
      );
      return;
    }

    if (apiKeyMismatch) {
      setStatus('used_or_invalid_link');
      setErrorMsg('معامل التحقق الخاص بالمشروع (apiKey) في هذا الرابط لا يطابق التطبيق الحالي.');
      return;
    }

    if (
      normalizedMode !== 'resetPassword' &&
      normalizedMode !== 'verifyEmail'
    ) {
      setStatus('error');
      setErrorMsg('نوع الإجراء المطلوب غير مدعوم في هذه الصفحة.');
      return;
    }

    const actionKey = `${normalizedMode}:${cleanOobCode}:${cleanApiKey}`;
    if (processedActionRef.current === actionKey) {
      return;
    }
    processedActionRef.current = actionKey;

    let active = true;
    setStatus('loading');
    setErrorMsg('');

    const runAction = async () => {
      try {
        if (normalizedMode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, cleanOobCode);
          if (!active || resetCompletedRef.current) return;
          setTargetEmail(email || '');
          setStatus('reset_form');
          return;
        }

        if (normalizedMode === 'verifyEmail') {
          await applyActionCode(auth, cleanOobCode);
          if (!active) return;
          if (typeof auth.authStateReady === 'function') {
            await auth.authStateReady().catch(() => {});
          }
          if (!active) return;
          const hasActiveSession = Boolean(auth.currentUser);
          setVerifiedSignedIn(hasActiveSession);
          if (hasActiveSession) {
            await onEmailVerifiedSuccessRef.current();
            if (!active) return;
          }
          setStatus('verify_success');
          if (hasActiveSession) {
            autoRedirectTimerRef.current = setTimeout(() => {
              onGoHomeRef.current();
            }, 1200);
          }
        }
      } catch (err) {
        if (!active || resetCompletedRef.current) return;
        const classified = classifyAuthActionError(err, normalizedMode);
        if (classified.kind === 'expired_link') {
          setStatus('expired_link');
          setErrorMsg(classified.message);
        } else if (classified.kind === 'used_or_invalid_link') {
          setStatus('used_or_invalid_link');
          setErrorMsg(classified.message);
        } else {
          setStatus('error');
          setErrorMsg(classified.message);
        }
      }
    };

    void runAction();

    return () => {
      active = false;
    };
  }, [normalizedMode, cleanOobCode, cleanApiKey, apiKeyMismatch, passwordResetCompleted]);

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || resetCompletedRef.current) return;
    setErrorMsg('');

    const validationError = validatePasswordResetConfirmation(newPassword, confirmPassword);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, cleanOobCode, newPassword);
      // Mark consumed immediately so no subsequent effect/navigation can re-verify or overwrite success
      resetCompletedRef.current = true;
      setNewPassword('');
      setConfirmPassword('');
      setErrorMsg('');
      setStatus('reset_success');
      if (onAfterPasswordResetRef.current) {
        await Promise.resolve(onAfterPasswordResetRef.current(targetEmail)).catch(() => {});
      }
      if (typeof window !== 'undefined') {
        try {
          window.history.replaceState({}, '', '/auth-action?passwordReset=1');
        } catch {
          // Non-fatal: password reset has already succeeded
        }
      }
    } catch (err) {
      if (resetCompletedRef.current) {
        setErrorMsg('');
        setStatus('reset_success');
        return;
      }
      const classified = classifyAuthActionError(err, 'resetPassword');
      if (classified.kind === 'expired_link') {
        setStatus('expired_link');
        setErrorMsg(classified.message);
      } else if (classified.kind === 'used_or_invalid_link') {
        setStatus('used_or_invalid_link');
        setErrorMsg(classified.message);
      } else if (classified.kind === 'weak_password') {
        setErrorMsg(classified.message);
      } else {
        setErrorMsg(mapFirebaseAuthError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestNewLink = async () => {
    if (normalizedMode === 'resetPassword') {
      onRequestNewResetLink(targetEmail);
      return;
    }
    if (normalizedMode === 'verifyEmail') {
      setRequestingResend(true);
      try {
        await onRequestNewVerificationLink();
      } finally {
        setRequestingResend(false);
      }
      return;
    }
    onGoToLogin(targetEmail);
  };

  const handleOpenAndroidApp = () => {
    if (androidOpenTimerRef.current) {
      clearTimeout(androidOpenTimerRef.current);
      androidOpenTimerRef.current = null;
    }

    if (typeof window === 'undefined' || !isAndroidUserAgent()) {
      setAppFallbackNotice(true);
      return;
    }

    const activeOrigin =
      /^https?:\/\//i.test(window.location.origin) ? window.location.origin : OFFICIAL_APP_URL;
    const fallbackUrl = `${activeOrigin}/auth-action?passwordReset=1&appOpenFailed=1`;
    const intentUrl = buildAndroidAppLinkIntentUrl(
      OFFICIAL_APP_URL,
      fallbackUrl,
      ANDROID_APP_PACKAGE_ID
    );

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && androidOpenTimerRef.current) {
        clearTimeout(androidOpenTimerRef.current);
        androidOpenTimerRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange, { once: true });

    androidOpenTimerRef.current = setTimeout(() => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (document.visibilityState !== 'hidden') {
        setAppFallbackNotice(true);
      }
    }, 1200);

    try {
      window.location.href = intentUrl;
    } catch {
      setAppFallbackNotice(true);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 transition-colors"
      style={{
        backgroundColor: 'var(--app-bg)',
        backgroundImage: 'var(--app-bg-gradient)',
        backgroundAttachment: 'fixed',
        color: 'var(--app-text)',
      }}
      dir="rtl"
    >
      <div className="w-full max-w-md rounded-2xl border theme-surface shadow-2xl p-6 sm:p-8 text-right space-y-6">
        <div className="flex flex-col items-center text-center gap-3">
          <div className="h-14 w-14 rounded-2xl bg-[#E2ECE9] dark:bg-teal-950/60 flex items-center justify-center shadow-xs">
            <Icon name="users" className="h-7 w-7 text-[#004D46] dark:text-teal-300" />
          </div>
          <div>
            <h1 className="simplified-arabic-title text-xl sm:text-2xl font-bold">
              دليل الدفعة 40 و41
            </h1>
            <p className="text-xs sm:text-sm theme-muted-text mt-1">
              {normalizedMode === 'verifyEmail'
                ? 'توثيق البريد الإلكتروني'
                : normalizedMode === 'resetPassword' || status === 'reset_success'
                ? 'إعادة تعيين كلمة المرور'
                : status === 'no_action_params'
                ? 'إدارة الحساب'
                : 'معالجة رابط الحساب'}
            </p>
          </div>
        </div>

        {status === 'loading' && (
          <div className="rounded-2xl border border-teal-200 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 p-6 flex flex-col items-center justify-center text-center gap-3">
            <Icon name="refresh-cw" className="h-8 w-8 text-[#004D46] dark:text-teal-300 animate-spin" />
            <div className="text-sm font-bold">
              {normalizedMode === 'verifyEmail'
                ? 'جارٍ توثيق بريدك الإلكتروني...'
                : 'جارٍ التحقق من صلاحية الرابط...'}
            </div>
            <p className="text-xs theme-muted-text">يرجى الانتظار لحظة</p>
          </div>
        )}

        {status === 'reset_form' && (
          <form onSubmit={handleConfirmReset} noValidate className="space-y-4">
            {targetEmail && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 px-4 py-2.5 text-xs sm:text-sm flex items-center justify-between gap-2">
                <span className="theme-muted-text font-medium">الحساب:</span>
                <strong dir="ltr" className="truncate">
                  {targetEmail}
                </strong>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-700 dark:text-red-300 leading-relaxed"
              >
                {errorMsg}
              </div>
            )}

            <div>
              <label htmlFor="auth-new-password" className="block text-xs sm:text-sm font-semibold mb-1.5">
                كلمة المرور الجديدة
              </label>
              <div className="relative">
                <Icon name="lock" className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute right-3.5 top-3.5" />
                <input
                  id="auth-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoFocus
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-slate-900 dark:text-slate-100 pr-10 pl-11 py-2.5 text-sm text-left focus:border-[#004D46] dark:focus:border-teal-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute left-2.5 top-2 rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={showNewPassword ? 'إخفاء كلمة المرور الجديدة' : 'إظهار كلمة المرور الجديدة'}
                >
                  {showNewPassword ? <Icon name="eye-off" className="h-4 w-4" /> : <Icon name="eye" className="h-4 w-4" />}
                </button>
              </div>
              {newPassword.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${strength.barClass}`}
                      style={{ width: `${strength.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className={strength.textClass}>القوة: {strength.label}</span>
                    <span
                      className={
                        passwordTooShort
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }
                    >
                      {newPassword.length >= 6 ? '6 خانات على الأقل ✓' : 'يجب 6 خانات على الأقل'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="auth-confirm-password" className="block text-xs sm:text-sm font-semibold mb-1.5">
                تأكيد كلمة المرور الجديدة
              </label>
              <div className="relative">
                <Icon name="lock" className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute right-3.5 top-3.5" />
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-slate-900 dark:text-slate-100 pr-10 pl-11 py-2.5 text-sm text-left focus:border-[#004D46] dark:focus:border-teal-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute left-2.5 top-2 rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={showConfirmPassword ? 'إخفاء تأكيد كلمة المرور الجديدة' : 'إظهار تأكيد كلمة المرور الجديدة'}
                >
                  {showConfirmPassword ? <Icon name="eye-off" className="h-4 w-4" /> : <Icon name="eye" className="h-4 w-4" />}
                </button>
              </div>
              {confirmPassword.length > 0 && (
                <p
                  className={`mt-1 text-[11px] font-medium ${
                    passwordsMatch
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {passwordsMatch ? 'كلمتا المرور متطابقتان ✓' : 'كلمتا المرور غير متطابقتين'}
                </p>
              )}
            </div>

            <p className="text-[11px] theme-muted-text leading-relaxed">
              لأمان حسابك، يُنصح باختيار كلمة مرور جديدة وقوية لم تستخدمها مسبقاً.
            </p>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 disabled:opacity-60 transition-all"
            >
              {submitting ? (
                <>
                  <Icon name="refresh-cw" className="h-4 w-4 animate-spin shrink-0" />
                  <span>جارٍ حفظ كلمة المرور...</span>
                </>
              ) : (
                <>
                  <Icon name="key-round" className="h-4 w-4 shrink-0" />
                  <span>حفظ كلمة المرور الجديدة</span>
                </>
              )}
            </button>
          </form>
        )}

        {status === 'reset_success' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 p-5 text-center space-y-2.5">
              <Icon name="check-circle" className="h-10 w-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                تم تعديل كلمة المرور بنجاح
              </div>
              <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 leading-relaxed">
                يمكنك الآن فتح التطبيق وتسجيل الدخول يدوياً باستخدام كلمة المرور الجديدة.
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenAndroidApp}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 transition-all"
            >
              <Icon name="external-link" className="h-4 w-4 shrink-0" />
              <span>فتح تطبيق دليل الدفعة 40 و41</span>
            </button>

            <div
              className={`rounded-xl border p-4 text-center space-y-2 ${
                appFallbackNotice
                  ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/30'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/40'
              }`}
            >
              <p className="text-xs sm:text-sm font-medium leading-relaxed">
                {appFallbackNotice
                  ? 'تعذر فتح تطبيق Android (قد لا يكون مثبتاً على هذا الجهاز). يمكنك الدخول عبر الموقع الرسمي:'
                  : 'أو تصفّح الموقع الرسمي لـ «دليل الدفعة 40 و41» مباشرة:'}
              </p>
              <a
                href={OFFICIAL_APP_URL}
                dir="ltr"
                className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-[#004D46] dark:text-teal-300 underline break-all"
              >
                {OFFICIAL_APP_URL}
              </a>
            </div>

            <button
              type="button"
              onClick={() => onGoToLogin(targetEmail)}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <span>تسجيل الدخول يدوياً من المتصفح</span>
              <Icon name="arrow-right" className="h-4 w-4 rotate-180 shrink-0" />
            </button>
          </div>
        )}

        {status === 'verify_success' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 p-5 text-center space-y-2.5">
              <Icon name="mail-check" className="h-11 w-11 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-base sm:text-lg font-bold text-emerald-900 dark:text-emerald-200">
                تم توثيق بريدك الإلكتروني بنجاح
              </div>
              <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 leading-relaxed">
                {verifiedSignedIn
                  ? 'تم تحديث حالة حسابك الموثّق بنجاح مع الحفاظ على جلستك الحالية، وسيتم نقلك إلى الدليل تلقائياً الآن.'
                  : 'تم توثيق بريدك الإلكتروني بنجاح. لأن الرابط فُتح في متصفح أو جهاز غير مسجّل الدخول، يرجى تسجيل الدخول لمتابعة استخدام الدليل.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => (verifiedSignedIn ? onGoHome() : onGoToLogin())}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 transition-all"
            >
              <span>{verifiedSignedIn ? 'الدخول إلى الدليل الآن' : 'الذهاب لتسجيل الدخول'}</span>
              <Icon name="arrow-right" className="h-4 w-4 rotate-180 shrink-0" />
            </button>
          </div>
        )}

        {status === 'no_action_params' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-teal-200 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 p-5 text-center space-y-2.5">
              <Icon name="check-circle" className="h-10 w-10 text-[#004D46] dark:text-teal-300 mx-auto" />
              <div className="text-base font-bold">
                العودة من صفحة إدارة الحساب
              </div>
              <p className="text-xs sm:text-sm theme-muted-text leading-relaxed">
                {continueUrl
                  ? 'إذا كنت قد أتممت الإجراء المطلوب في حسابك، يمكنك المتابعة الآن لتسجيل الدخول أو طلب رابط جديد عند الحاجة.'
                  : 'إذا كنت قد أتممت تعديل كلمة المرور أو توثيق بريدك للتو، يمكنك تسجيل الدخول الآن بالبيانات المحدثة. أما إذا لم تكتمل العملية، فيمكنك طلب رابط جديد.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoToLogin(targetEmail)}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 transition-all"
            >
              <span>الذهاب لتسجيل الدخول</span>
              <Icon name="arrow-right" className="h-4 w-4 rotate-180 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onRequestNewResetLink(targetEmail)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              طلب رابط إعادة تعيين جديد
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-sm font-medium theme-muted-text hover:opacity-80 transition-opacity"
            >
              العودة إلى الدليل
            </button>
          </div>
        )}

        {(status === 'incomplete_link' ||
          status === 'expired_link' ||
          status === 'used_or_invalid_link' ||
          status === 'error') && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-5 text-center space-y-2.5">
              <Icon name="alert-triangle" className="h-10 w-10 text-red-600 dark:text-red-400 mx-auto" />
              <div className="text-base font-bold text-red-900 dark:text-red-200">
                {status === 'incomplete_link'
                  ? 'الرابط غير مكتمل أو يفتقد رمز التحقق المطلوب'
                  : status === 'expired_link'
                  ? 'انتهت صلاحية الرابط'
                  : status === 'used_or_invalid_link'
                  ? 'الرابط مستخدم مسبقاً أو غير صالح'
                  : 'تعذر إتمام الطلب'}
              </div>
              <p className="text-xs sm:text-sm text-red-800 dark:text-red-300 leading-relaxed">
                {errorMsg || 'هذا الرابط لم يعد صالحاً. يمكنك طلب رابط جديد والمتابعة.'}
              </p>
            </div>
            {(normalizedMode === 'resetPassword' ||
              normalizedMode === 'verifyEmail' ||
              status === 'incomplete_link') && (
              <button
                type="button"
                disabled={requestingResend}
                onClick={() =>
                  status === 'incomplete_link' && normalizedMode !== 'verifyEmail'
                    ? onRequestNewResetLink(targetEmail)
                    : void handleRequestNewLink()
                }
                className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#004D46] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 disabled:opacity-60 transition-all"
              >
                {requestingResend ? (
                  <>
                    <Icon name="refresh-cw" className="h-4 w-4 animate-spin shrink-0" />
                    <span>جارٍ المعالجة...</span>
                  </>
                ) : (
                  <span>
                    {normalizedMode === 'verifyEmail'
                      ? 'طلب رابط توثيق جديد'
                      : 'طلب رابط إعادة تعيين جديد'}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onGoToLogin(targetEmail)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-sm font-medium theme-muted-text hover:opacity-80 transition-opacity"
            >
              العودة إلى الدليل
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
