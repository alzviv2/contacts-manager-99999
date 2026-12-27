import { APP_VERSION } from '../config/appInfo';
import type {
  AppUpdateConfig,
  AppUpdateEvaluation,
  AppUpdateSource,
  UserRole,
} from '../types/contact';

export const WEB_APP_VERSION_NAME: string = APP_VERSION || '1.0.0';
export const WEB_APP_VERSION_CODE = 1;

const DISMISSED_VERSION_STORAGE_KEY = 'contacts_dismissed_app_update_version_v1';
const LAST_CHECKED_AT_STORAGE_KEY = 'contacts_last_app_update_check_v1';
const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;

export function canManageAppUpdates(
  role: UserRole | null | undefined,
  active = true
): boolean {
  return active === true && role === 'super_admin';
}

export function isValidHttpsApkUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (trimmed.length < 10 || trimmed.length > 1000) return false;
  if (!/^https:\/\//i.test(trimmed)) return false;
  if (/\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isValidSha256Hex(sha256: string): boolean {
  return SHA256_REGEX.test(String(sha256 || '').trim());
}

interface ParsedApkUrlResult {
  success: boolean;
  source?: AppUpdateSource;
  normalizedUrl?: string;
  error?: string;
}

export function parseAndNormalizeApkUrl(rawUrl: string): ParsedApkUrlResult {
  const trimmed = String(rawUrl || '').trim();
  if (!isValidHttpsApkUrl(trimmed)) {
    return {
      success: false,
      error: 'يجب أن يبدأ رابط التحديث ببروتوكول https:// الآمن وبدون مسافات.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      success: false,
      error: 'رابط التحديث غير صالح.',
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Google Drive file links -> direct uc download URL
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    if (parsed.pathname.includes('/drive/folders/')) {
      return {
        success: false,
        error: 'يرجى إدخال رابط ملف APK مباشر من Google Drive وليس رابط مجلد.',
      };
    }

    let fileId = '';
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch && fileMatch[1]) {
      fileId = fileMatch[1];
    } else if (
      (parsed.pathname === '/open' || parsed.pathname === '/uc' || parsed.pathname.startsWith('/uc/')) &&
      parsed.searchParams.get('id')
    ) {
      fileId = parsed.searchParams.get('id') || '';
    }

    if (!fileId || !/^[a-zA-Z0-9_-]{8,}$/.test(fileId)) {
      return {
        success: false,
        error: 'تعذر استخراج معرّف ملف Google Drive من الرابط المدخل.',
      };
    }

    return {
      success: true,
      source: 'google_drive',
      normalizedUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
    };
  }

  // GitHub releases / raw / blob links
  if (
    host === 'github.com' ||
    host === 'objects.githubusercontent.com' ||
    host === 'raw.githubusercontent.com' ||
    host.endsWith('.github.io')
  ) {
    return {
      success: true,
      source: 'github',
      normalizedUrl: trimmed,
    };
  }

  return {
    success: false,
    error: 'يُسمح فقط بروابط التحديث المباشرة من Google Drive أو GitHub.',
  };
}

export function evaluateAppUpdate(
  config: AppUpdateConfig | null | undefined,
  installedVersionCode: number = WEB_APP_VERSION_CODE,
  dismissedVersionCode: number | null = null
): AppUpdateEvaluation {
  if (!config || !config.isActive) {
    return {
      hasUpdate: false,
      isMandatory: false,
      isDismissed: false,
      shouldShowNotice: false,
      reason: '',
    };
  }

  const belowMin = installedVersionCode < config.minSupportedVersionCode;
  const hasNewer = config.versionCode > installedVersionCode;

  if (!hasNewer && !belowMin) {
    return {
      hasUpdate: false,
      isMandatory: false,
      isDismissed: false,
      shouldShowNotice: false,
      reason: '',
    };
  }

  const isMandatory = config.updateType === 'mandatory' || belowMin;
  const isDismissed = !isMandatory && dismissedVersionCode === config.versionCode;

  let reason = '';
  if (belowMin) {
    reason = `الإصدار الحالي (${installedVersionCode}) أقدم من الحد الأدنى المدعوم (${config.minSupportedVersionCode}). يرجى التحديث إلى ${config.versionName} للمتابعة.`;
  } else if (isMandatory) {
    reason = `يتوفر تحديث إلزامي إلى الإصدار ${config.versionName} (بناء ${config.versionCode}).`;
  } else {
    reason = `يتوفر إصدار جديد ${config.versionName} (بناء ${config.versionCode}).`;
  }

  return {
    hasUpdate: true,
    isMandatory,
    isDismissed,
    shouldShowNotice: !isDismissed,
    reason,
  };
}

export function getDismissedUpdateVersionCode(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DISMISSED_VERSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveDismissedUpdateVersionCode(versionCode: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DISMISSED_VERSION_STORAGE_KEY, String(versionCode));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDismissedUpdateVersionCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DISMISSED_VERSION_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function recordLastAppUpdateCheckAt(ts: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_CHECKED_AT_STORAGE_KEY, String(ts));
  } catch {
    // Ignore storage quota errors
  }
}

export async function computeFileSha256Hex(file: File): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    throw new Error('المتصفح الحالي لا يدعم حساب بصمة SHA-256 عبر crypto.subtle.');
  }
  const buffer = await file.arrayBuffer();
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
