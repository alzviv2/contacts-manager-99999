import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type ApkUpdateProgressPhase =
  | 'downloading'
  | 'verifying'
  | 'permission'
  | 'installing'
  | 'cleaned';

export interface ApkUpdateProgressEvent {
  phase: ApkUpdateProgressPhase;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

interface ApkUpdaterNativePlugin {
  downloadVerifyAndInstall(options: {
    url: string;
    expectedSha256: string;
    testMode?: boolean;
    versionCode?: number;
  }): Promise<{
    status: string;
    sha256Verified: boolean;
    cleanedUp: boolean;
    resultCode?: number;
  }>;
  cancelAndCleanup(): Promise<{ cleaned: boolean }>;
  addListener(
    eventName: 'apkUpdateProgress',
    listenerFunc: (event: ApkUpdateProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterNativePlugin>('ApkUpdater');

let activeWebAbortController: AbortController | null = null;

export function isNativeAndroidApkUpdater(): boolean {
  try {
    return (
      typeof Capacitor?.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

async function computeBufferSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    throw new Error('المتصفح الحالي لا يدعم التحقق من SHA-256 عبر crypto.subtle.');
  }
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function runApkDownloadVerifyAndInstall(params: {
  url: string;
  expectedSha256: string;
  testMode: boolean;
  versionCode: number;
  onProgress: (event: ApkUpdateProgressEvent) => void;
}): Promise<{ sha256Verified: boolean; launchedInstaller: boolean; cleanedUp: boolean }> {
  const cleanUrl = params.url.trim();
  const cleanExpectedSha = params.expectedSha256.trim().toLowerCase();

  if (isNativeAndroidApkUpdater()) {
    let handle: PluginListenerHandle | null = null;
    try {
      handle = await ApkUpdater.addListener('apkUpdateProgress', (ev) => {
        params.onProgress(ev);
      });
      const res = await ApkUpdater.downloadVerifyAndInstall({
        url: cleanUrl,
        expectedSha256: cleanExpectedSha,
        testMode: params.testMode,
        versionCode: params.versionCode,
      });
      return {
        sha256Verified: Boolean(res?.sha256Verified),
        launchedInstaller: true,
        cleanedUp: Boolean(res?.cleanedUp),
      };
    } finally {
      if (handle) {
        await handle.remove().catch(() => {});
      }
    }
  }

  // Web preview fallback: perform real HTTPS stream download, track progress %, and verify SHA-256 in memory only
  if (activeWebAbortController) {
    activeWebAbortController.abort();
  }
  const controller = new AbortController();
  activeWebAbortController = controller;

  try {
    params.onProgress({
      phase: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: -1,
    });

    let response: Response;
    try {
      response = await fetch(cleanUrl, {
        method: 'GET',
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (controller.signal.aborted) {
        throw new Error('تم إلغاء تجربة التحديث.');
      }
      throw new Error(
        `تعذر تنزيل الملف مباشرة من المتصفح (قد يحظر خادم الاستضافة CORS للويب، بينما يعمل التنزيل والتثبيت الفعلي مباشرة داخل تطبيق أندرويد). ${
          fetchErr instanceof Error ? fetchErr.message : ''
        }`.trim()
      );
    }

    if (!response.ok) {
      throw new Error(`فشل تنزيل الملف (HTTP ${response.status}).`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) || -1 : -1;
    let buffer: ArrayBuffer;

    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let downloaded = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (controller.signal.aborted) {
          throw new Error('تم إلغاء تجربة التحديث.');
        }
        if (value) {
          chunks.push(value);
          downloaded += value.byteLength;
          const pct =
            totalBytes > 0
              ? Math.min(99, Math.max(0, Math.round((downloaded * 100) / totalBytes)))
              : 0;
          params.onProgress({
            phase: 'downloading',
            progress: pct,
            downloadedBytes: downloaded,
            totalBytes,
          });
        }
      }

      const merged = new Uint8Array(downloaded);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      buffer = merged.buffer;
    } else {
      buffer = await response.arrayBuffer();
      params.onProgress({
        phase: 'downloading',
        progress: 99,
        downloadedBytes: buffer.byteLength,
        totalBytes: buffer.byteLength,
      });
    }

    params.onProgress({
      phase: 'verifying',
      progress: 100,
      downloadedBytes: buffer.byteLength,
      totalBytes: buffer.byteLength,
    });

    const actualSha = await computeBufferSha256Hex(buffer);
    // Immediately discard buffer reference so nothing persists in memory/cache
    if (actualSha !== cleanExpectedSha) {
      throw new Error(
        'فشل التحقق الأمني: بصمة SHA-256 للملف المنزَّل لا تطابق القيمة المدخلة.'
      );
    }

    params.onProgress({
      phase: 'cleaned',
      progress: 100,
      downloadedBytes: 0,
      totalBytes: 0,
    });

    return {
      sha256Verified: true,
      launchedInstaller: false,
      cleanedUp: true,
    };
  } finally {
    if (activeWebAbortController === controller) {
      activeWebAbortController = null;
    }
  }
}

export async function cancelAndCleanupApkUpdate(): Promise<void> {
  if (activeWebAbortController) {
    activeWebAbortController.abort();
    activeWebAbortController = null;
  }
  if (isNativeAndroidApkUpdater()) {
    try {
      await ApkUpdater.cancelAndCleanup();
    } catch {
      // Ignore cleanup errors when plugin is unavailable
    }
  }
}
