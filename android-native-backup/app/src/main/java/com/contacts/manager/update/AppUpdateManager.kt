package com.contacts.manager.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.contacts.manager.BuildConfig
import com.contacts.manager.data.local.DirectoryBundleManager
import com.google.firebase.firestore.DocumentSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class AppUpdateConfig(
    val versionName: String,
    val versionCode: Int,
    val apkUrl: String,
    val sha256: String,
    val changelog: String,
    val releasedAt: Long,
    val updateType: String, // "optional" | "mandatory"
    val minSupportedVersionCode: Int,
    val isActive: Boolean,
    val dataBundleUrl: String = "",
    val dataBundleSha256: String = "",
    val dataBundleVersion: Int = 0,
    val updatedByName: String = "",
    val updatedAt: Long = 0L
) {
    fun toJsonString(): String = JSONObject().apply {
        put("versionName", versionName)
        put("versionCode", versionCode)
        put("apkUrl", apkUrl)
        put("sha256", sha256)
        put("changelog", changelog)
        put("releasedAt", releasedAt)
        put("updateType", updateType)
        put("minSupportedVersionCode", minSupportedVersionCode)
        put("isActive", isActive)
        put("dataBundleUrl", dataBundleUrl)
        put("dataBundleSha256", dataBundleSha256)
        put("dataBundleVersion", dataBundleVersion)
        put("updatedByName", updatedByName)
        put("updatedAt", updatedAt)
    }.toString()

    companion object {
        fun fromJsonString(raw: String): AppUpdateConfig? {
            if (raw.isBlank()) return null
            return try {
                val j = JSONObject(raw)
                AppUpdateConfig(
                    versionName = j.optString("versionName", "1.0.0"),
                    versionCode = j.optInt("versionCode", 1),
                    apkUrl = j.optString("apkUrl", ""),
                    sha256 = j.optString("sha256", "").lowercase(),
                    changelog = j.optString("changelog", ""),
                    releasedAt = j.optLong("releasedAt", 0L),
                    updateType = if (j.optString("updateType") == "mandatory") "mandatory" else "optional",
                    minSupportedVersionCode = j.optInt("minSupportedVersionCode", 1),
                    isActive = j.optBoolean("isActive", false),
                    dataBundleUrl = j.optString("dataBundleUrl", ""),
                    dataBundleSha256 = j.optString("dataBundleSha256", "").lowercase(),
                    dataBundleVersion = j.optInt("dataBundleVersion", 0),
                    updatedByName = j.optString("updatedByName", ""),
                    updatedAt = j.optLong("updatedAt", 0L)
                )
            } catch (_: Exception) {
                null
            }
        }

        fun fromFirestoreDoc(doc: DocumentSnapshot): AppUpdateConfig? {
            if (!doc.exists()) return null
            val vCode = (doc.getLong("versionCode") ?: 1L).toInt().coerceAtLeast(1)
            val minSup = (doc.getLong("minSupportedVersionCode") ?: 1L).toInt().coerceIn(1, vCode)
            val rawType = doc.getString("updateType") ?: "optional"
            return AppUpdateConfig(
                versionName = doc.getString("versionName") ?: "1.0.0",
                versionCode = vCode,
                apkUrl = doc.getString("apkUrl") ?: "",
                sha256 = (doc.getString("sha256") ?: "").trim().lowercase(),
                changelog = doc.getString("changelog") ?: "",
                releasedAt = doc.getTimestamp("releasedAt")?.toDate()?.time ?: System.currentTimeMillis(),
                updateType = if (rawType == "mandatory") "mandatory" else "optional",
                minSupportedVersionCode = minSup,
                isActive = doc.getBoolean("isActive") == true,
                dataBundleUrl = (doc.getString("dataBundleUrl") ?: "").trim(),
                dataBundleSha256 = (doc.getString("dataBundleSha256") ?: "").trim().lowercase(),
                dataBundleVersion = (doc.getLong("dataBundleVersion") ?: 0L).toInt().coerceAtLeast(0),
                updatedByName = doc.getString("updatedByName") ?: "",
                updatedAt = doc.getTimestamp("updatedAt")?.toDate()?.time ?: System.currentTimeMillis()
            )
        }
    }
}

data class UpdateEvaluation(
    val hasUpdate: Boolean,
    val isMandatory: Boolean,
    val isDismissed: Boolean,
    val shouldShowNotice: Boolean,
    val reason: String
)

sealed class ApkDownloadResult {
    data class VerifiedReady(val apkFile: File) : ApkDownloadResult()
    data class Rejected(val reason: String) : ApkDownloadResult()
}

sealed class InstallLaunchResult {
    data object Launched : InstallLaunchResult()
    data class NeedsUnknownSourcesPermission(val settingsIntent: Intent) : InstallLaunchResult()
    data class Failed(val reason: String) : InstallLaunchResult()
}

object AppUpdateManager {
    private val SHA256_REGEX = Regex("^[a-fA-F0-9]{64}$")

    fun evaluateUpdate(
        config: AppUpdateConfig?,
        installedVersionCode: Int,
        dismissedVersionCode: Int
    ): UpdateEvaluation {
        if (config == null || !config.isActive) {
            return UpdateEvaluation(
                hasUpdate = false,
                isMandatory = false,
                isDismissed = false,
                shouldShowNotice = false,
                reason = ""
            )
        }
        val belowMin = installedVersionCode < config.minSupportedVersionCode
        val hasNewer = config.versionCode > installedVersionCode
        if (!hasNewer && !belowMin) {
            return UpdateEvaluation(
                hasUpdate = false,
                isMandatory = false,
                isDismissed = false,
                shouldShowNotice = false,
                reason = ""
            )
        }
        val isMandatory = config.updateType == "mandatory" || belowMin
        val isDismissed = !isMandatory && dismissedVersionCode == config.versionCode
        val reason = when {
            belowMin -> "إصدار التطبيق الحالي ($installedVersionCode) أقدم من الحد الأدنى المدعوم (${config.minSupportedVersionCode}). يرجى التحديث إلى ${config.versionName} للمتابعة."
            isMandatory -> "يتوفر تحديث إلزامي إلى الإصدار ${config.versionName} (بناء ${config.versionCode})."
            else -> "يتوفر إصدار جديد ${config.versionName} (بناء ${config.versionCode})."
        }
        return UpdateEvaluation(
            hasUpdate = true,
            isMandatory = isMandatory,
            isDismissed = isDismissed,
            shouldShowNotice = !isDismissed,
            reason = reason
        )
    }

    fun isValidHttpsUrl(url: String): Boolean =
        url.trim().startsWith("https://", ignoreCase = true) && !url.contains(' ') && url.length <= 1000

    fun isValidSha256Hex(sha256: String): Boolean = SHA256_REGEX.matches(sha256.trim())

    private fun signatureSha256Hex(sig: Signature): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(sig.toByteArray())
        return digest.joinToString("") { "%02x".format(it) }
    }

    @Suppress("DEPRECATION")
    fun extractSigningDigests(packageInfo: PackageInfo): Set<String> {
        val result = mutableSetOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = packageInfo.signingInfo
            if (signingInfo != null) {
                signingInfo.apkContentsSigners?.forEach { result.add(signatureSha256Hex(it)) }
                signingInfo.signingCertificateHistory?.forEach { result.add(signatureSha256Hex(it)) }
            }
        } else {
            packageInfo.signatures?.forEach { result.add(signatureSha256Hex(it)) }
        }
        return result
    }

    @Suppress("DEPRECATION")
    fun getInstalledSigningDigests(context: Context): Set<String> {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            PackageManager.GET_SIGNATURES
        }
        val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
        } else {
            pm.getPackageInfo(context.packageName, flags)
        }
        return extractSigningDigests(pkgInfo)
    }

    @Suppress("DEPRECATION")
    fun verifyApkIntegrityAndSignature(
        context: Context,
        apkFile: File,
        expectedSha256: String
    ): Pair<Boolean, String?> {
        if (!apkFile.exists() || apkFile.length() < 1024) {
            return false to "ملف التحديث غير مكتمل أو تالف."
        }

        // 1. Strict SHA-256 verification
        val actualSha256 = DirectoryBundleManager.computeSha256(apkFile)
        if (!actualSha256.equals(expectedSha256.trim(), ignoreCase = true)) {
            return false to "فشل التحقق الأمني: بصمة SHA-256 للملف لا تطابق الإصدار المنشور."
        }

        // 2. Archive parse + package name + signing certificate match
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            PackageManager.GET_SIGNATURES
        }
        val archiveInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.PackageInfoFlags.of(flags.toLong()))
        } else {
            pm.getPackageArchiveInfo(apkFile.absolutePath, flags)
        } ?: return false to "ملف APK تالف ولا يمكن قراءة حزمته."

        if (archiveInfo.packageName != context.packageName) {
            return false to "هوية الحزمة (${archiveInfo.packageName}) لا تطابق التطبيق الحالي."
        }

        val installedDigests = getInstalledSigningDigests(context)
        val apkDigests = extractSigningDigests(archiveInfo)
        if (installedDigests.isEmpty() || apkDigests.isEmpty() || installedDigests.intersect(apkDigests).isEmpty()) {
            return false to "توقيع ملف APK لا يطابق شهادة المطور المثبتة؛ تم رفض التثبيت لحمايتك."
        }

        return true to null
    }

    suspend fun downloadAndVerifyApk(
        context: Context,
        config: AppUpdateConfig,
        onProgress: (Int) -> Unit
    ): ApkDownloadResult = withContext(Dispatchers.IO) {
        if (!isValidHttpsUrl(config.apkUrl)) {
            return@withContext ApkDownloadResult.Rejected("رابط التنزيل غير آمن؛ يجب استخدام HTTPS.")
        }
        if (!isValidSha256Hex(config.sha256)) {
            return@withContext ApkDownloadResult.Rejected("بصمة SHA-256 المعلنة غير صالحة.")
        }

        val updatesDir = File(context.filesDir, "updates").apply { mkdirs() }
        // Clean old update files
        updatesDir.listFiles()?.forEach { f ->
            if (f.name != "update_v${config.versionCode}.apk") f.delete()
        }

        val finalApk = File(updatesDir, "update_v${config.versionCode}.apk")
        if (finalApk.exists()) {
            val (alreadyValid, _) = verifyApkIntegrityAndSignature(context, finalApk, config.sha256)
            if (alreadyValid) {
                onProgress(100)
                return@withContext ApkDownloadResult.VerifiedReady(finalApk)
            }
            finalApk.delete()
        }

        val tempApk = File(updatesDir, "update_v${config.versionCode}.apk.tmp")
        if (tempApk.exists()) tempApk.delete()

        try {
            var currentUrl = config.apkUrl.trim()
            var conn: HttpURLConnection? = null
            var redirects = 0
            while (redirects < 5) {
                val c = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 20000
                    readTimeout = 60000
                    instanceFollowRedirects = false
                }
                c.connect()
                val code = c.responseCode
                if (code in listOf(301, 302, 303, 307, 308)) {
                    val loc = c.getHeaderField("Location").orEmpty()
                    c.disconnect()
                    if (!loc.startsWith("https://", ignoreCase = true)) {
                        return@withContext ApkDownloadResult.Rejected("تم حظر تحويل غير آمن خارج بروتوكول HTTPS.")
                    }
                    currentUrl = loc
                    redirects++
                    continue
                }
                conn = c
                break
            }
            val activeConn = conn ?: return@withContext ApkDownloadResult.Rejected("تجاوز رابط التنزيل حد التحويلات المسموح.")
            if (activeConn.responseCode !in 200..299) {
                val code = activeConn.responseCode
                activeConn.disconnect()
                return@withContext ApkDownloadResult.Rejected("تعذر تنزيل ملف التحديث (HTTP $code).")
            }

            val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                activeConn.contentLengthLong
            } else {
                activeConn.getHeaderField("Content-Length")?.toLongOrNull() ?: activeConn.contentLength.toLong()
            }.coerceAtLeast(-1L)
            var downloaded = 0L
            activeConn.inputStream.use { input ->
                FileOutputStream(tempApk).use { output ->
                    val buf = ByteArray(16 * 1024)
                    var read = input.read(buf)
                    while (read > 0) {
                        output.write(buf, 0, read)
                        downloaded += read
                        if (totalBytes > 0) {
                            onProgress(((downloaded * 100) / totalBytes).toInt().coerceIn(0, 99))
                        }
                        read = input.read(buf)
                    }
                }
            }
            activeConn.disconnect()

            val (valid, reason) = verifyApkIntegrityAndSignature(context, tempApk, config.sha256)
            if (!valid) {
                tempApk.delete()
                return@withContext ApkDownloadResult.Rejected(reason ?: "فشل التحقق من ملف APK.")
            }

            if (!tempApk.renameTo(finalApk)) {
                tempApk.copyTo(finalApk, overwrite = true)
                tempApk.delete()
            }
            onProgress(100)
            ApkDownloadResult.VerifiedReady(finalApk)
        } catch (e: Exception) {
            tempApk.delete()
            ApkDownloadResult.Rejected("حدث خطأ أثناء تنزيل التحديث: ${e.message}")
        }
    }

    fun launchApkInstall(context: Context, apkFile: File): InstallLaunchResult {
        if (!apkFile.exists()) {
            return InstallLaunchResult.Failed("ملف التحديث غير موجود.")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return InstallLaunchResult.NeedsUnknownSourcesPermission(settingsIntent)
        }
        return try {
            val contentUri = FileProvider.getUriForFile(
                context,
                "${BuildConfig.APPLICATION_ID}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(installIntent)
            InstallLaunchResult.Launched
        } catch (e: Exception) {
            InstallLaunchResult.Failed("تعذر فتح مثبت الحزم: ${e.message}")
        }
    }
}
