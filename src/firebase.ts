import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Apply persistence dynamically based on "Remember me" option (never stores passwords)
export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  try {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
  } catch {
    // Handled silently if restricted by storage mode
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIRESTORE_QUOTA_ERROR_AR =
  'تعذر تحميل البيانات من السحابة بسبب تجاوز الحصة اليومية لقاعدة البيانات (Quota limit exceeded). تم الاحتفاظ بالبيانات المخزنة محلياً ومتابعة عرضها.';

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  const msg = error instanceof Error ? error.message : String(error);
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('resource-exhausted') ||
    combined.includes('quota exceeded') ||
    combined.includes('quota limit exceeded') ||
    combined.includes('free daily read') ||
    combined.includes('daily read units') ||
    combined.includes('exceeded quota')
  );
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (isFirestoreQuotaError(error)) return false;
  const code =
    typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  const msg = error instanceof Error ? error.message : String(error);
  const combined = `${code} ${msg}`.toLowerCase();
  if (
    combined.includes('permission-denied') ||
    combined.includes('missing or insufficient permissions')
  ) {
    return false;
  }
  return (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    combined.includes('unavailable') ||
    combined.includes('client is offline') ||
    combined.includes('auth/network-request-failed') ||
    combined.includes('network-request-failed') ||
    combined.includes('failed to fetch') ||
    combined.includes('deadline-exceeded')
  );
}

function classifyFirestoreErrorReason(code: string, message: string): string | null {
  const combined = `${code} ${message}`.toLowerCase();
  if (isFirestoreQuotaError(combined)) {
    return FIRESTORE_QUOTA_ERROR_AR;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'لا يوجد اتصال بالإنترنت، يرجى التحقق من الشبكة والمحاولة مجدداً';
  }
  if (
    combined.includes('unavailable') ||
    combined.includes('client is offline') ||
    combined.includes('deadline-exceeded') ||
    combined.includes('failed to fetch') ||
    combined.includes('network')
  ) {
    return 'تعذر الوصول إلى الخادم بسبب ضعف أو انقطاع الاتصال بالإنترنت';
  }
  if (
    combined.includes('permission-denied') ||
    combined.includes('missing or insufficient permissions')
  ) {
    return 'لا توجد صلاحية لتنفيذ هذه العملية (permission-denied)';
  }
  if (
    combined.includes('invalid-argument') ||
    combined.includes('failed-precondition') ||
    combined.includes('invalid data') ||
    combined.includes('unsupported field value')
  ) {
    return 'البيانات المرسلة غير صالحة أو لا تطابق الشروط المطلوبة';
  }
  if (combined.includes('unauthenticated')) {
    return 'يتطلب التحقق من الحساب لإرسال الطلب';
  }
  if (combined.includes('not-found')) {
    return 'السجل المطلوب غير موجود في قاعدة البيانات';
  }
  return null;
}

export function formatFirestoreErrorMessage(error: unknown, fallbackMessage: string): string {
  const rawCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const trimmed = rawMsg.trim();

  if (trimmed.startsWith('{') && trimmed.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string };
      const classified = classifyFirestoreErrorReason(rawCode, String(parsed.error || ''));
      if (classified) {
        return classified;
      }
    } catch {
      // Ignore JSON parse error
    }
    return fallbackMessage;
  }

  const classified = classifyFirestoreErrorReason(rawCode, trimmed);
  if (classified) {
    return classified;
  }

  if (trimmed) {
    return trimmed;
  }
  return fallbackMessage;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const isProd = import.meta.env.PROD;
  const errCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const baseErrMsg = error instanceof Error ? error.message : String(error);
  const fullErrMsg =
    errCode && !baseErrMsg.toLowerCase().includes(errCode.toLowerCase())
      ? `[${errCode}] ${baseErrMsg}`
      : baseErrMsg;
  const errInfo: FirestoreErrorInfo = {
    error: fullErrMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: isProd ? undefined : auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: isProd
        ? []
        : auth.currentUser?.providerData?.map((provider) => ({
            providerId: provider.providerId,
            email: provider.email,
          })) || [],
    },
    operationType,
    path,
  };
  if (!isFirestoreOfflineError(error)) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  if (isFirestoreQuotaError(error)) {
    throw new Error(FIRESTORE_QUOTA_ERROR_AR);
  }
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return false;
    }
    // Permission denied on test/connection still confirms live connectivity
    return true;
  }
}

declare const __PRODUCTION_URL__: string | undefined;

function resolveCloudAppUrl(): string {
  const envUrl =
    import.meta.env?.VITE_PRODUCTION_URL ||
    import.meta.env?.VITE_CLOUD_APP_URL ||
    (typeof __PRODUCTION_URL__ !== 'undefined' ? __PRODUCTION_URL__ : '') ||
    '';
  if (envUrl.trim()) return envUrl.trim();
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = window.location.hostname || '';
    const isLocalOrDev =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('ais-dev-');
    if (!isLocalOrDev && /^https?:\/\//i.test(window.location.origin)) {
      return window.location.origin;
    }
  }
  return '';
}

export const CLOUD_APP_URL = resolveCloudAppUrl();
