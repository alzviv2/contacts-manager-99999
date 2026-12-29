import {
  FIRESTORE_QUOTA_ERROR_AR,
  formatFirestoreErrorMessage,
  isFirestoreQuotaError,
} from '../firebase';

const INVISIBLE_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;

export function normalizeAuthEmail(raw: string): string {
  return String(raw || '')
    .replace(INVISIBLE_BIDI_RE, '')
    .trim()
    .toLowerCase();
}

const USERNAME_REGEX = /^[A-Za-z0-9]+$/;

function normalizeUsername(raw: string): string {
  return String(raw || '').replace(INVISIBLE_BIDI_RE, '').trim();
}

export function validateUsernameFormat(raw: string): {
  valid: boolean;
  username: string;
  key: string;
  error?: string;
} {
  const cleaned = normalizeUsername(raw);
  if (!cleaned) {
    return {
      valid: false,
      username: '',
      key: '',
      error: 'يرجى إدخال اسم المستخدم.',
    };
  }
  if (!USERNAME_REGEX.test(cleaned)) {
    return {
      valid: false,
      username: cleaned,
      key: cleaned.toLowerCase(),
      error: 'اسم المستخدم يجب أن يحتوي على أحرف إنجليزية وأرقام فقط، بدون أحرف عربية أو مسافات أو رموز.',
    };
  }
  if (cleaned.length < 2 || cleaned.length > 30) {
    return {
      valid: false,
      username: cleaned,
      key: cleaned.toLowerCase(),
      error: 'اسم المستخدم يجب أن يكون بين 2 و30 خانة.',
    };
  }
  return {
    valid: true,
    username: cleaned,
    key: cleaned.toLowerCase(),
  };
}

export function validatePasswordInput(password: string): string | null {
  if (!password || password.length < 6) {
    return 'كلمة المرور يجب أن تتكون من 6 خانات على الأقل.';
  }
  return null;
}

export function validatePasswordResetConfirmation(
  newPassword: string,
  confirmPassword: string
): string | null {
  const passwordErr = validatePasswordInput(newPassword);
  if (passwordErr) return passwordErr;
  if (newPassword !== confirmPassword) {
    return 'كلمتا المرور غير متطابقتين';
  }
  return null;
}

interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
  percent: number;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: '',
      barClass: 'bg-slate-300 dark:bg-slate-700',
      textClass: 'text-slate-500 dark:text-slate-400',
      percent: 0,
    };
  }
  if (password.length < 6) {
    return {
      score: 1,
      label: 'ضعيفة (أقل من 6 خانات)',
      barClass: 'bg-red-500',
      textClass: 'text-red-600 dark:text-red-400',
      percent: 25,
    };
  }
  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/[0-9]/.test(password)) classes += 1;
  if (/[^A-Za-z0-9]/.test(password)) classes += 1;

  if ((password.length >= 10 && classes >= 3) || (password.length >= 8 && classes >= 4)) {
    return {
      score: 4,
      label: 'قوية جداً',
      barClass: 'bg-emerald-600',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      percent: 100,
    };
  }
  if ((password.length >= 8 && classes >= 2) || classes >= 3) {
    return {
      score: 3,
      label: 'جيدة',
      barClass: 'bg-teal-500',
      textClass: 'text-teal-700 dark:text-teal-400',
      percent: 75,
    };
  }
  return {
    score: 2,
    label: 'مقبولة',
    barClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
    percent: 50,
  };
}

export function isExpiredOrInvalidActionCodeError(err: unknown): boolean {
  const code = extractFirebaseAuthCode(err);
  return code === 'auth/expired-action-code' || code === 'auth/invalid-action-code';
}

export type ClassifiedAuthActionErrorKind =
  | 'expired_link'
  | 'used_or_invalid_link'
  | 'weak_password'
  | 'error';

export function classifyAuthActionError(
  err: unknown,
  mode: string
): { kind: ClassifiedAuthActionErrorKind; message: string } {
  const code = extractFirebaseAuthCode(err);
  if (code === 'auth/expired-action-code') {
    return {
      kind: 'expired_link',
      message:
        mode === 'resetPassword'
          ? 'انتهت صلاحية رابط إعادة تعيين كلمة المرور لأن المدة الزمنية المحددة للرمز انتهت. يرجى طلب رابط جديد.'
          : 'انتهت صلاحية رابط توثيق البريد الإلكتروني لأن المدة الزمنية المحددة للرمز انتهت. يرجى طلب رابط جديد.',
    };
  }
  if (code === 'auth/invalid-action-code') {
    return {
      kind: 'used_or_invalid_link',
      message:
        mode === 'resetPassword'
          ? 'هذا الرابط مستخدم مسبقاً أو غير صالح (قد تكون كلمة المرور قد غُيّرت بالفعل أو أُنشئ رابط أحدث). يمكنك تسجيل الدخول أو طلب رابط جديد.'
          : 'رابط التوثيق مستخدم مسبقاً أو غير صالح (قد يكون البريد قد وُثّق بالفعل أو أُنشئ رابط أحدث).',
    };
  }
  if (code === 'auth/weak-password') {
    return {
      kind: 'weak_password',
      message: mapFirebaseAuthError(err),
    };
  }
  return {
    kind: 'error',
    message: mapFirebaseAuthError(err),
  };
}

export interface ParsedAuthActionLocation {
  isAuthActionPath: boolean;
  mode: string;
  oobCode: string;
  apiKey: string;
  continueUrl: string;
  lang: string;
  passwordResetCompleted: boolean;
  appOpenFailed: boolean;
  apiKeyMismatch: boolean;
  missingMode: boolean;
  missingOobCode: boolean;
}

function readParamsNormalized(rawQuery: string): URLSearchParams {
  const normalized = new URLSearchParams();
  if (!rawQuery) return normalized;
  const cleaned = rawQuery.replace(/^\?/, '').replace(/&amp;/gi, '&');
  const rawParams = new URLSearchParams(cleaned);
  rawParams.forEach((value, key) => {
    const cleanKey = key.replace(/^amp;/i, '').trim();
    if (cleanKey && !normalized.has(cleanKey)) {
      normalized.set(cleanKey, value);
    }
  });
  return normalized;
}

function extractNestedSearchFromUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl, 'https://contacts-manager-70389.web.app');
    return parsed.search || '';
  } catch {
    return '';
  }
}

export function parseAuthActionLocation(
  pathname: string,
  search: string,
  hash = '',
  expectedApiKey = ''
): ParsedAuthActionLocation {
  const cleanPath = (pathname || '').replace(/\/+$/, '');
  const hashRoute = hash.startsWith('#/') ? hash.slice(1) : '';
  const hashPath = hashRoute.split('?')[0]?.replace(/\/+$/, '') || '';
  const isAuthActionPath = cleanPath === '/auth-action' || hashPath === '/auth-action';

  const sp = readParamsNormalized(search);
  const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const hashParams = readParamsNormalized(hashQuery);

  const pickParam = (name: string): string => {
    const direct = (sp.get(name) || hashParams.get(name) || '').trim();
    if (direct) return direct;
    const nestedSources = [
      sp.get('link') || '',
      sp.get('deep_link_id') || '',
      sp.get('continueUrl') || '',
    ];
    for (const src of nestedSources) {
      if (!src) continue;
      const nestedSp = readParamsNormalized(extractNestedSearchFromUrl(src));
      const nestedVal = (nestedSp.get(name) || '').trim();
      if (nestedVal) return nestedVal;
    }
    return '';
  };

  const mode = pickParam('mode');
  const oobCode = pickParam('oobCode');
  const apiKey = pickParam('apiKey');
  const continueUrl = pickParam('continueUrl');
  const lang = pickParam('lang');
  const passwordResetCompleted = sp.get('passwordReset') === '1' || hashParams.get('passwordReset') === '1';
  const appOpenFailed = sp.get('appOpenFailed') === '1' || hashParams.get('appOpenFailed') === '1';
  const apiKeyMismatch = Boolean(apiKey && expectedApiKey && apiKey !== expectedApiKey.trim());

  return {
    isAuthActionPath,
    mode,
    oobCode,
    apiKey,
    continueUrl,
    lang,
    passwordResetCompleted,
    appOpenFailed,
    apiKeyMismatch,
    missingMode: Boolean(oobCode && !mode),
    missingOobCode: Boolean(mode && !oobCode),
  };
}

export const ANDROID_APP_PACKAGE_ID = 'com.contacts.manager';

export function isAndroidUserAgent(userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /android/i.test(userAgent || '');
}

export function buildAndroidAppLinkIntentUrl(
  officialUrl: string,
  fallbackUrl: string,
  packageId = ANDROID_APP_PACKAGE_ID
): string {
  const cleanOfficial = (officialUrl || 'https://contacts-manager-70389.web.app').trim();
  const parsed = new URL(cleanOfficial);
  const hostAndPath = `${parsed.host}${parsed.pathname === '/' ? '/' : parsed.pathname}`;
  const cleanFallback = (fallbackUrl || `${parsed.origin}/auth-action?passwordReset=1&appOpenFailed=1`).trim();
  return `intent://${hostAndPath}#Intent;scheme=${parsed.protocol.replace(':', '')};package=${packageId};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(cleanFallback)};end`;
}

export function isValidAuthEmailFormat(email: string): boolean {
  const clean = normalizeAuthEmail(email);
  if (!clean || clean.includes(' ')) return false;
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return false;
  const domain = clean.slice(atIdx + 1);
  return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.');
}

function extractFirebaseAuthCode(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  if ('code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code.trim();
  }
  return '';
}

export function isCredentialRejectionError(err: unknown): boolean {
  const code = extractFirebaseAuthCode(err);
  return (
    code === 'auth/invalid-credential' ||
    code === 'auth/invalid-login-credentials' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  );
}

export function mapFirebaseAuthError(err: unknown): string {
  if (isFirestoreQuotaError(err)) {
    return FIRESTORE_QUOTA_ERROR_AR;
  }

  const code = extractFirebaseAuthCode(err);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'تعذر تسجيل الدخول بهذه البيانات: تأكد من صحة البريد وكلمة المرور. إذا كان حسابك مسجلاً عبر Google أو مهيأً بدعوة مسبقة ولم تُعيّن له كلمة مرور بعد، استخدم «المتابعة عبر حساب جوجل» أو اضغط «نسيت كلمة المرور؟» لتعيين كلمة مرور.';
    case 'auth/wrong-password':
      return 'كلمة المرور غير صحيحة لهذا البريد الإلكتروني. يمكنك المحاولة مجدداً أو استخدام «نسيت كلمة المرور؟».';
    case 'auth/user-not-found':
      return 'لا يوجد حساب مسجل بهذا البريد الإلكتروني في نظام المصادقة. يمكنك إنشاء حساب جديد أو المتابعة عبر حساب Google.';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'صيغة البريد الإلكتروني غير صالحة.';
    case 'auth/missing-password':
      return 'يرجى إدخال كلمة المرور.';
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول أو استعادة كلمة المرور أو المتابعة عبر حساب جوجل.';
    case 'auth/account-exists-with-different-credential':
    case 'auth/credential-already-in-use':
      return 'هذا البريد مرتبط بطريقة تسجيل دخول أخرى (مثل حساب Google)؛ يرجى استخدام طريقة الدخول الأصلية.';
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول بالبريد الإلكتروني وكلمة المرور غير مفعّل حالياً في إعدادات Firebase Authentication؛ يمكنك استخدام «المتابعة عبر حساب جوجل» أو تفعيل مزود Email/Password في وحدة تحكم Firebase.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة جداً؛ يرجى اختيار 6 أحرف على الأقل.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب في نظام المصادقة.';
    case 'auth/too-many-requests':
      return 'تم تجاوز عدد المحاولات المسموح به، يرجى الانتظار قليلاً ثم المحاولة.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
    case 'auth/popup-blocked':
      return 'منع المتصفح فتح نافذة تسجيل الدخول المنبثقة؛ يرجى السماح بالنوافذ المنبثقة ثم المحاولة مجدداً.';
    case 'auth/unauthorized-domain':
      return 'النطاق الحالي غير مضاف ضمن النطاقات المصرح بها في إعدادات Firebase Authentication.';
    case 'auth/missing-continue-uri':
    case 'auth/invalid-continue-uri':
    case 'auth/unauthorized-continue-uri':
      return 'تعذر إرسال رابط إعادة تعيين كلمة المرور بسبب إعدادات رابط العودة في Firebase.';
    case 'auth/expired-action-code':
      return 'انتهت صلاحية هذا الرابط. يرجى طلب رابط جديد.';
    case 'auth/invalid-action-code':
      return 'هذا الرابط غير صالح أو تم استخدامه مسبقاً. يرجى طلب رابط جديد.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بالشبكة، تحقق من اتصالك بالإنترنت.';
    default: {
      if (err instanceof Error && err.message.trim().startsWith('{')) {
        return formatFirestoreErrorMessage(
          err,
          'تمت المصادقة ولكن تعذر التحقق من بيانات الحساب في قاعدة البيانات السحابية. يرجى إعادة المحاولة.'
        );
      }
      return formatFirestoreErrorMessage(
        err,
        'تعذر إتمام عملية المصادقة، يرجى المحاولة مجدداً.'
      );
    }
  }
}

export function formatProfileLoadError(err: unknown): string {
  if (isFirestoreQuotaError(err)) {
    return FIRESTORE_QUOTA_ERROR_AR;
  }
  const detail = formatFirestoreErrorMessage(
    err,
    'تعذر الوصول إلى قاعدة البيانات السحابية'
  );
  return `تم التحقق من هويتك بنجاح، لكن تعذر تحميل بيانات الحساب من قاعدة البيانات السحابية (${detail}). يرجى إعادة المحاولة.`;
}
