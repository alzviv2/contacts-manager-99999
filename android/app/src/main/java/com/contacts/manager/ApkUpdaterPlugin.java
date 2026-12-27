package com.contacts.manager;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.CookieHandler;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final String EVENT_PROGRESS = "apkUpdateProgress";
    private static final Pattern SHA256_PATTERN = Pattern.compile("^[a-fA-F0-9]{64}$");
    private static final Pattern INPUT_HIDDEN_PATTERN = Pattern.compile(
        "<input[^>]*name=[\"']([^\"']+)[\"'][^>]*value=[\"']([^\"']*)[\"']",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern FORM_ACTION_PATTERN = Pattern.compile(
        "<form[^>]*action=[\"']([^\"']+)[\"']",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern CONFIRM_LINK_PATTERN = Pattern.compile(
        "confirm=([a-zA-Z0-9_\\-]+)",
        Pattern.CASE_INSENSITIVE
    );

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean activeCancelled = new AtomicBoolean(false);
    private volatile HttpURLConnection activeConnection = null;
    private volatile File pendingApkFile = null;
    private volatile boolean pendingTestMode = false;

    @PluginMethod
    public void downloadVerifyAndInstall(PluginCall call) {
        String url = call.getString("url", "");
        String expectedSha256 = call.getString("expectedSha256", "");
        boolean testMode = Boolean.TRUE.equals(call.getBoolean("testMode", false));
        int versionCode = call.getInt("versionCode", 1);

        if (url == null || !url.trim().toLowerCase(Locale.US).startsWith("https://") || url.contains(" ")) {
            call.reject("رابط التحديث غير صالح؛ يجب أن يبدأ ببروتوكول https:// الآمن.");
            return;
        }
        if (expectedSha256 == null || !SHA256_PATTERN.matcher(expectedSha256.trim()).matches()) {
            call.reject("بصمة SHA-256 غير صالحة (يجب أن تكون 64 محرفاً سداسي عشري).");
            return;
        }

        final String cleanUrl = url.trim();
        final String cleanExpectedSha = expectedSha256.trim().toLowerCase(Locale.US);

        activeCancelled.set(false);
        disconnectActiveConnection();
        cleanupUpdatesCacheDir();

        executor.execute(() -> {
            File updatesDir = new File(getContext().getCacheDir(), "apk_updates");
            if (!updatesDir.exists()) {
                updatesDir.mkdirs();
            }

            String fileName = testMode ? "test_update.apk" : ("update_v" + Math.max(1, versionCode) + ".apk");
            File tempApk = new File(updatesDir, fileName + ".tmp");
            File finalApk = new File(updatesDir, fileName);
            deleteQuietly(tempApk);
            deleteQuietly(finalApk);

            try {
                emitProgress("downloading", 0, 0L, -1L);
                downloadApkToFile(cleanUrl, tempApk);

                if (activeCancelled.get()) {
                    deleteQuietly(tempApk);
                    call.reject("تم إلغاء تجربة التحديث وتنظيف الملف المؤقت.");
                    return;
                }

                emitProgress("verifying", 100, tempApk.length(), tempApk.length());
                String actualSha256 = computeFileSha256Hex(tempApk);
                if (!actualSha256.equalsIgnoreCase(cleanExpectedSha)) {
                    deleteQuietly(tempApk);
                    call.reject("فشل التحقق الأمني: بصمة SHA-256 للملف المنزَّل لا تطابق القيمة المدخلة.");
                    return;
                }

                if (!tempApk.renameTo(finalApk)) {
                    deleteQuietly(tempApk);
                    call.reject("تعذر تجهيز ملف التحديث للتثبيت.");
                    return;
                }

                pendingApkFile = finalApk;
                pendingTestMode = testMode;

                mainHandler.post(() -> launchInstallerOrRequestPermission(call, finalApk, testMode));
            } catch (Exception ex) {
                deleteQuietly(tempApk);
                deleteQuietly(finalApk);
                if (activeCancelled.get()) {
                    call.reject("تم إلغاء عملية التنزيل وتنظيف التخزين المؤقت.");
                } else {
                    String msg = ex.getMessage() != null && !ex.getMessage().isEmpty()
                        ? ex.getMessage()
                        : "تعذر تنزيل أو فحص ملف APK.";
                    call.reject(msg);
                }
            }
        });
    }

    @PluginMethod
    public void cancelAndCleanup(PluginCall call) {
        activeCancelled.set(true);
        disconnectActiveConnection();
        pendingApkFile = null;
        pendingTestMode = false;
        cleanupUpdatesCacheDir();

        JSObject res = new JSObject();
        res.put("cleaned", true);
        call.resolve(res);
    }

    private void launchInstallerOrRequestPermission(PluginCall call, File apkFile, boolean testMode) {
        if (activeCancelled.get() || !apkFile.exists()) {
            cleanupUpdatesCacheDir();
            call.reject("تم إلغاء التجربة وحذف ملف التحديث.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                emitProgress("permission", 100, apkFile.length(), apkFile.length());
                Intent settingsIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                startActivityForResult(call, settingsIntent, "onInstallPermissionResult");
            } catch (Exception ex) {
                if (testMode) cleanupUpdatesCacheDir();
                call.reject("يرجى السماح للتطبيق بتثبيت الحزم من إعدادات الجهاز ثم إعادة المحاولة.");
            }
            return;
        }

        launchAndroidPackageInstaller(call, apkFile, testMode);
    }

    @ActivityCallback
    private void onInstallPermissionResult(PluginCall call, ActivityResult result) {
        File apkFile = pendingApkFile;
        boolean testMode = pendingTestMode;
        if (call == null) return;

        if (activeCancelled.get() || apkFile == null || !apkFile.exists()) {
            cleanupUpdatesCacheDir();
            call.reject("تم إلغاء العملية وتنظيف الملف المؤقت.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            if (testMode) {
                pendingApkFile = null;
                pendingTestMode = false;
                cleanupUpdatesCacheDir();
            }
            call.reject("لم يتم منح إذن تثبيت الحزم؛ تم إلغاء التثبيت وحذف الملف المؤقت.");
            return;
        }

        launchAndroidPackageInstaller(call, apkFile, testMode);
    }

    private void launchAndroidPackageInstaller(PluginCall call, File apkFile, boolean testMode) {
        try {
            emitProgress("installing", 100, apkFile.length(), apkFile.length());
            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.putExtra(Intent.EXTRA_RETURN_RESULT, true);
            startActivityForResult(call, installIntent, "onInstallerResult");
        } catch (Exception ex) {
            if (testMode) {
                pendingApkFile = null;
                pendingTestMode = false;
                cleanupUpdatesCacheDir();
            }
            call.reject("تعذر فتح مثبّت أندرويد: " + ex.getMessage());
        }
    }

    @ActivityCallback
    private void onInstallerResult(PluginCall call, ActivityResult result) {
        boolean testMode = pendingTestMode;
        if (testMode) {
            pendingApkFile = null;
            pendingTestMode = false;
            cleanupUpdatesCacheDir();
            emitProgress("cleaned", 100, 0L, 0L);
        }
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("status", "completed");
        ret.put("sha256Verified", true);
        ret.put("cleanedUp", testMode);
        ret.put("resultCode", result != null ? result.getResultCode() : 0);
        call.resolve(ret);
    }

    private void downloadApkToFile(String initialUrl, File targetFile) throws Exception {
        CookieManager cookieManager = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
        CookieHandler prevHandler = CookieHandler.getDefault();
        CookieHandler.setDefault(cookieManager);

        try {
            String currentUrl = initialUrl;
            HttpURLConnection conn = null;

            for (int redirect = 0; redirect < 6; redirect++) {
                if (activeCancelled.get()) {
                    throw new IllegalStateException("cancelled");
                }
                HttpURLConnection candidate = (HttpURLConnection) new URL(currentUrl).openConnection();
                candidate.setConnectTimeout(20000);
                candidate.setReadTimeout(60000);
                candidate.setInstanceFollowRedirects(false);
                candidate.setRequestProperty("User-Agent", "ContactsManagerUpdater/1.0");
                activeConnection = candidate;
                candidate.connect();

                int code = candidate.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                    String location = candidate.getHeaderField("Location");
                    candidate.disconnect();
                    if (location == null || location.trim().isEmpty()) {
                        throw new IllegalStateException("تم حظر تحويل غير آمن خارج بروتوكول HTTPS.");
                    }
                    String resolvedLocation = new URL(new URL(currentUrl), location.trim()).toString();
                    if (!resolvedLocation.toLowerCase(Locale.US).startsWith("https://")) {
                        throw new IllegalStateException("تم حظر تحويل غير آمن خارج بروتوكول HTTPS.");
                    }
                    currentUrl = resolvedLocation;
                    continue;
                }

                // Handle Google Drive virus scan HTML confirmation page if encountered
                String contentType = candidate.getContentType() != null ? candidate.getContentType().toLowerCase(Locale.US) : "";
                if (code >= 200 && code < 300 && contentType.contains("text/html") && currentUrl.contains("drive.")) {
                    String html = readSmallStream(candidate.getInputStream(), 256 * 1024);
                    candidate.disconnect();
                    String nextDriveUrl = extractGoogleDriveDirectDownloadUrl(html, currentUrl);
                    if (nextDriveUrl != null && nextDriveUrl.toLowerCase(Locale.US).startsWith("https://")) {
                        currentUrl = nextDriveUrl;
                        continue;
                    }
                    throw new IllegalStateException("أعاد رابط Google Drive صفحة ويب بدلاً من ملف APK؛ تأكد من مشاركة الملف للجميع كرابط عام.");
                }

                conn = candidate;
                break;
            }

            if (conn == null) {
                throw new IllegalStateException("تجاوز رابط التنزيل حد التحويلات المسموح.");
            }

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                conn.disconnect();
                throw new IllegalStateException("تعذر تنزيل ملف التحديث (HTTP " + status + ").");
            }

            String finalType = conn.getContentType() != null ? conn.getContentType().toLowerCase(Locale.US) : "";
            if (finalType.contains("text/html")) {
                conn.disconnect();
                throw new IllegalStateException("الرابط أعاد صفحة HTML بدلاً من ملف APK مباشر.");
            }

            long totalBytes = -1L;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                totalBytes = conn.getContentLengthLong();
            } else {
                totalBytes = conn.getContentLength();
            }

            long downloaded = 0L;
            int lastPercent = -1;
            long lastEmitTime = 0L;

            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(targetFile)) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (activeCancelled.get()) {
                        throw new IllegalStateException("cancelled");
                    }
                    out.write(buffer, 0, read);
                    downloaded += read;

                    int percent = totalBytes > 0
                        ? (int) Math.min(99L, Math.max(0L, (downloaded * 100L) / totalBytes))
                        : 0;
                    long now = System.currentTimeMillis();
                    if (percent != lastPercent || now - lastEmitTime >= 200L) {
                        lastPercent = percent;
                        lastEmitTime = now;
                        emitProgress("downloading", percent, downloaded, totalBytes);
                    }
                }
            } finally {
                conn.disconnect();
                activeConnection = null;
            }

            if (downloaded < 1024L) {
                throw new IllegalStateException("ملف APK المنزَّل غير مكتمل أو فارغ.");
            }
        } finally {
            activeConnection = null;
            CookieHandler.setDefault(prevHandler);
        }
    }

    private static String readSmallStream(InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int total = 0;
        int n;
        while (total < maxBytes && (n = in.read(buf, 0, Math.min(buf.length, maxBytes - total))) != -1) {
            bos.write(buf, 0, n);
            total += n;
        }
        return bos.toString(StandardCharsets.UTF_8.name());
    }

    private static String extractGoogleDriveDirectDownloadUrl(String html, String fallbackUrl) {
        if (html == null || html.isEmpty()) return null;
        Matcher formMatcher = FORM_ACTION_PATTERN.matcher(html);
        if (formMatcher.find()) {
            String actionUrl = formMatcher.group(1).replace("&amp;", "&");
            StringBuilder query = new StringBuilder();
            Matcher inputMatcher = INPUT_HIDDEN_PATTERN.matcher(html);
            while (inputMatcher.find()) {
                String k = inputMatcher.group(1);
                String v = inputMatcher.group(2);
                try {
                    if (query.length() > 0) query.append('&');
                    query.append(URLEncoder.encode(k, "UTF-8")).append('=').append(URLEncoder.encode(v, "UTF-8"));
                } catch (Exception ignored) {
                }
            }
            if (query.length() > 0) {
                return actionUrl + (actionUrl.contains("?") ? "&" : "?") + query;
            }
            return actionUrl;
        }

        Matcher confirmMatcher = CONFIRM_LINK_PATTERN.matcher(html);
        if (confirmMatcher.find()) {
            String token = confirmMatcher.group(1);
            if (!fallbackUrl.contains("confirm=")) {
                return fallbackUrl + (fallbackUrl.contains("?") ? "&" : "?") + "confirm=" + token;
            }
        }
        return null;
    }

    private static String computeFileSha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[16 * 1024];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read;
            while ((read = fis.read(buf)) != -1) {
                digest.update(buf, 0, read);
            }
        }
        byte[] hash = digest.digest();
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private void emitProgress(String phase, int progress, long downloadedBytes, long totalBytes) {
        JSObject data = new JSObject();
        data.put("phase", phase);
        data.put("progress", progress);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        mainHandler.post(() -> notifyListeners(EVENT_PROGRESS, data));
    }

    private void disconnectActiveConnection() {
        HttpURLConnection conn = activeConnection;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
            }
            activeConnection = null;
        }
    }

    private void cleanupUpdatesCacheDir() {
        if (getContext() == null) return;
        File updatesDir = new File(getContext().getCacheDir(), "apk_updates");
        deleteRecursive(updatesDir);
    }

    private static void deleteQuietly(File file) {
        if (file != null && file.exists()) {
            file.delete();
        }
    }

    private static void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        file.delete();
    }

    @Override
    protected void handleOnDestroy() {
        activeCancelled.set(true);
        disconnectActiveConnection();
        if (pendingTestMode) {
            cleanupUpdatesCacheDir();
        }
        super.handleOnDestroy();
    }
}
