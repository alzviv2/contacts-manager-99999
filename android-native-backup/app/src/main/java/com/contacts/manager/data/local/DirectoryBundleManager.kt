package com.contacts.manager.data.local

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

sealed class BundleSwapResult {
    data class Success(val contactCount: Int) : BundleSwapResult()
    data class RolledBack(val reason: String) : BundleSwapResult()
    data class Rejected(val reason: String) : BundleSwapResult()
}

object DirectoryBundleManager {
    private const val TAG = "DirectoryBundleMgr"
    private const val LEGACY_DB_NAME = "yemen_contacts_room.db"
    private const val PREFS_NAME = "directory_bundle_prefs"
    private const val KEY_LEGACY_MIGRATED = "legacy_split_migrated_v1"
    private val SQLITE_MAGIC = "SQLite format 3\u0000".toByteArray(Charsets.US_ASCII)

    /**
     * One-time safe migration from legacy single DB (yemen_contacts_room.db) into split:
     * - directory_bundle.db (contacts, districts, geo_locations)
     * - user_state.db (user_session, pending_mutations, change_requests)
     * Never clears user session or pending offline operations.
     */
    suspend fun ensureLegacyMigrated(context: Context) = withContext(Dispatchers.IO) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_LEGACY_MIGRATED, false)) return@withContext

        val legacyFile = context.getDatabasePath(LEGACY_DB_NAME)
        if (!legacyFile.exists()) {
            prefs.edit().putBoolean(KEY_LEGACY_MIGRATED, true).apply()
            return@withContext
        }

        val bundleDao = DirectoryBundleDatabase.getInstance(context).directoryDao()
        val userDao = UserStateDatabase.getInstance(context).userStateDao()
        val conv = Converters()

        try {
            SQLiteDatabase.openDatabase(legacyFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { legacy ->
                // 1. Migrate contacts if directory_bundle.db is empty
                if (bundleDao.getContactCount() == 0 && tableExists(legacy, "contacts")) {
                    val migratedContacts = mutableListOf<ContactEntity>()
                    legacy.rawQuery("SELECT * FROM contacts", null).use { c ->
                        val idIdx = c.getColumnIndex("id")
                        val nameIdx = c.getColumnIndex("name")
                        val batchIdx = c.getColumnIndex("batchNumber")
                        val countryIdx = c.getColumnIndex("country")
                        val govIdx = c.getColumnIndex("governorate")
                        val distIdx = c.getColumnIndex("district")
                        val subDistIdx = c.getColumnIndex("subDistrict")
                        val vilIdx = c.getColumnIndex("village")
                        val strIdx = c.getColumnIndex("street")
                        val blkIdx = c.getColumnIndex("block")
                        val emailIdx = c.getColumnIndex("email")
                        val waIdx = c.getColumnIndex("whatsapp")
                        val fbIdx = c.getColumnIndex("facebook")
                        val igIdx = c.getColumnIndex("instagram")
                        val phonesIdx = c.getColumnIndex("phones")
                        val normIdx = c.getColumnIndex("normalizedPhones")
                        val cfIdx = c.getColumnIndex("customFieldsJson")
                        val verIdx = c.getColumnIndex("version")
                        val cByIdx = c.getColumnIndex("createdBy")
                        val uByIdx = c.getColumnIndex("updatedBy")
                        val cAtIdx = c.getColumnIndex("createdAt")
                        val uAtIdx = c.getColumnIndex("updatedAt")
                        while (c.moveToNext()) {
                            if (idIdx < 0 || nameIdx < 0) continue
                            migratedContacts.add(
                                ContactEntity(
                                    id = c.getString(idIdx),
                                    name = c.getString(nameIdx),
                                    batchNumber = if (batchIdx >= 0) c.getString(batchIdx) ?: "" else "",
                                    country = if (countryIdx >= 0) c.getString(countryIdx) ?: "" else "",
                                    governorate = if (govIdx >= 0) c.getString(govIdx) ?: "" else "",
                                    district = if (distIdx >= 0) c.getString(distIdx) ?: "" else "",
                                    subDistrict = if (subDistIdx >= 0) c.getString(subDistIdx) ?: "" else "",
                                    village = if (vilIdx >= 0) c.getString(vilIdx) ?: "" else "",
                                    street = if (strIdx >= 0) c.getString(strIdx) ?: "" else "",
                                    block = if (blkIdx >= 0) c.getString(blkIdx) ?: "" else "",
                                    email = if (emailIdx >= 0) c.getString(emailIdx) ?: "" else "",
                                    whatsapp = if (waIdx >= 0) c.getString(waIdx) ?: "" else "",
                                    facebook = if (fbIdx >= 0) c.getString(fbIdx) ?: "" else "",
                                    instagram = if (igIdx >= 0) c.getString(igIdx) ?: "" else "",
                                    phones = if (phonesIdx >= 0) conv.toStringList(c.getString(phonesIdx) ?: "") else emptyList(),
                                    normalizedPhones = if (normIdx >= 0) conv.toStringList(c.getString(normIdx) ?: "") else emptyList(),
                                    customFieldsJson = if (cfIdx >= 0) c.getString(cfIdx) ?: "[]" else "[]",
                                    version = if (verIdx >= 0) c.getInt(verIdx) else 1,
                                    createdBy = if (cByIdx >= 0) c.getString(cByIdx) ?: "" else "",
                                    updatedBy = if (uByIdx >= 0) c.getString(uByIdx) ?: "" else "",
                                    createdAt = if (cAtIdx >= 0) c.getLong(cAtIdx) else System.currentTimeMillis(),
                                    updatedAt = if (uAtIdx >= 0) c.getLong(uAtIdx) else System.currentTimeMillis()
                                )
                            )
                        }
                    }
                    if (migratedContacts.isNotEmpty()) {
                        bundleDao.upsertContacts(migratedContacts)
                    }
                }

                // 2. Migrate districts
                if (bundleDao.getAllDistrictsOnce().isEmpty() && tableExists(legacy, "districts")) {
                    val migratedDists = mutableListOf<DistrictEntity>()
                    legacy.rawQuery("SELECT * FROM districts", null).use { c ->
                        while (c.moveToNext()) {
                            migratedDists.add(
                                DistrictEntity(
                                    id = c.getString(c.getColumnIndexOrThrow("id")),
                                    country = c.getColumnIndex("country").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    governorate = c.getString(c.getColumnIndexOrThrow("governorate")),
                                    name = c.getString(c.getColumnIndexOrThrow("name")),
                                    entryType = c.getColumnIndex("entryType").takeIf { it >= 0 }?.let { c.getString(it) } ?: "district",
                                    createdBy = c.getString(c.getColumnIndexOrThrow("createdBy")),
                                    createdAt = c.getLong(c.getColumnIndexOrThrow("createdAt")),
                                    updatedAt = c.getLong(c.getColumnIndexOrThrow("updatedAt"))
                                )
                            )
                        }
                    }
                    if (migratedDists.isNotEmpty()) {
                        bundleDao.upsertDistricts(migratedDists)
                    }
                }

                // 3. Migrate geo_locations
                if (bundleDao.getAllGeoLocationsOnce().isEmpty() && tableExists(legacy, "geo_locations")) {
                    val migratedGeo = mutableListOf<GeoLocationEntity>()
                    legacy.rawQuery("SELECT * FROM geo_locations", null).use { c ->
                        while (c.moveToNext()) {
                            migratedGeo.add(
                                GeoLocationEntity(
                                    id = c.getString(c.getColumnIndexOrThrow("id")),
                                    level = c.getString(c.getColumnIndexOrThrow("level")),
                                    name = c.getString(c.getColumnIndexOrThrow("name")),
                                    normalizedName = c.getString(c.getColumnIndexOrThrow("normalizedName")),
                                    parentId = c.getString(c.getColumnIndexOrThrow("parentId")),
                                    country = c.getColumnIndex("country").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    governorateName = c.getString(c.getColumnIndexOrThrow("governorateName")),
                                    districtName = c.getColumnIndex("districtName").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    subDistrictName = c.getColumnIndex("subDistrictName").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    villageName = c.getColumnIndex("villageName").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    streetName = c.getColumnIndex("streetName").takeIf { it >= 0 }?.let { c.getString(it) } ?: "",
                                    createdBy = c.getString(c.getColumnIndexOrThrow("createdBy")),
                                    createdAt = c.getLong(c.getColumnIndexOrThrow("createdAt")),
                                    updatedAt = c.getLong(c.getColumnIndexOrThrow("updatedAt"))
                                )
                            )
                        }
                    }
                    if (migratedGeo.isNotEmpty()) {
                        bundleDao.upsertGeoLocations(migratedGeo)
                    }
                }

                // 4. Migrate user_session into user_state.db
                if (userDao.getSession() == null && tableExists(legacy, "user_session")) {
                    legacy.rawQuery("SELECT * FROM user_session WHERE key = 'current_user' LIMIT 1", null).use { c ->
                        if (c.moveToFirst()) {
                            userDao.saveSession(
                                UserSessionEntity(
                                    key = "current_user",
                                    uid = c.getString(c.getColumnIndexOrThrow("uid")),
                                    email = c.getString(c.getColumnIndexOrThrow("email")),
                                    displayName = c.getString(c.getColumnIndexOrThrow("displayName")),
                                    role = c.getString(c.getColumnIndexOrThrow("role")),
                                    active = c.getInt(c.getColumnIndexOrThrow("active")) == 1,
                                    cachedAt = c.getLong(c.getColumnIndexOrThrow("cachedAt"))
                                )
                            )
                        }
                    }
                }

                // 5. Migrate pending_mutations into user_state.db (never lose offline writes)
                if (userDao.getPendingMutations().isEmpty() && tableExists(legacy, "pending_mutations")) {
                    val migratedMuts = mutableListOf<PendingMutationEntity>()
                    legacy.rawQuery("SELECT * FROM pending_mutations", null).use { c ->
                        while (c.moveToNext()) {
                            migratedMuts.add(
                                PendingMutationEntity(
                                    id = c.getString(c.getColumnIndexOrThrow("id")),
                                    type = c.getString(c.getColumnIndexOrThrow("type")),
                                    targetId = c.getString(c.getColumnIndexOrThrow("targetId")),
                                    payloadJson = c.getString(c.getColumnIndexOrThrow("payloadJson")),
                                    baseVersion = c.getInt(c.getColumnIndexOrThrow("baseVersion")),
                                    createdAt = c.getLong(c.getColumnIndexOrThrow("createdAt")),
                                    retryCount = c.getInt(c.getColumnIndexOrThrow("retryCount"))
                                )
                            )
                        }
                    }
                    if (migratedMuts.isNotEmpty()) {
                        userDao.upsertMutations(migratedMuts)
                    }
                }

                // 6. Migrate change_requests into user_state.db
                if (tableExists(legacy, "change_requests")) {
                    val migratedReqs = mutableListOf<ChangeRequestEntity>()
                    legacy.rawQuery("SELECT * FROM change_requests", null).use { c ->
                        while (c.moveToNext()) {
                            migratedReqs.add(
                                ChangeRequestEntity(
                                    id = c.getString(c.getColumnIndexOrThrow("id")),
                                    requestType = c.getString(c.getColumnIndexOrThrow("requestType")),
                                    targetContactId = c.getString(c.getColumnIndexOrThrow("targetContactId")),
                                    proposedJson = c.getString(c.getColumnIndexOrThrow("proposedJson")),
                                    previousSummary = c.getString(c.getColumnIndexOrThrow("previousSummary")),
                                    requesterUid = c.getString(c.getColumnIndexOrThrow("requesterUid")),
                                    requesterName = c.getString(c.getColumnIndexOrThrow("requesterName")),
                                    requesterEmail = c.getString(c.getColumnIndexOrThrow("requesterEmail")),
                                    status = c.getString(c.getColumnIndexOrThrow("status")),
                                    reviewNote = c.getString(c.getColumnIndexOrThrow("reviewNote")),
                                    reviewedByName = c.getString(c.getColumnIndexOrThrow("reviewedByName")),
                                    createdAt = c.getLong(c.getColumnIndexOrThrow("createdAt")),
                                    updatedAt = c.getLong(c.getColumnIndexOrThrow("updatedAt"))
                                )
                            )
                        }
                    }
                    if (migratedReqs.isNotEmpty()) {
                        userDao.upsertChangeRequests(migratedReqs)
                    }
                }
            }
            prefs.edit().putBoolean(KEY_LEGACY_MIGRATED, true).apply()
        } catch (e: Exception) {
            Log.d(TAG, "Legacy migration notice: ${e.message}")
        }
    }

    private fun tableExists(db: SQLiteDatabase, tableName: String): Boolean {
        db.rawQuery(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
            arrayOf(tableName)
        ).use { c ->
            return c.moveToFirst()
        }
    }

    fun computeSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { fis ->
            val buf = ByteArray(8192)
            var read = fis.read(buf)
            while (read > 0) {
                digest.update(buf, 0, read)
                read = fis.read(buf)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /**
     * Strictly verifies a staged SQLite bundle file before touching active directory_bundle.db:
     * 1. Valid size + SQLite 3 magic header
     * 2. Optional SHA-256 match
     * 3. PRAGMA integrity_check == "ok"
     * 4. Required tables ("contacts", "districts", "geo_locations") present
     */
    fun verifyStagedBundle(stagedFile: File, expectedSha256: String? = null): Pair<Boolean, String?> {
        if (!stagedFile.exists() || stagedFile.length() < SQLITE_MAGIC.size) {
            return false to "ملف حزمة البيانات غير مكتمل أو مفقود."
        }
        val header = ByteArray(SQLITE_MAGIC.size)
        FileInputStream(stagedFile).use { fis ->
            val n = fis.read(header)
            if (n != SQLITE_MAGIC.size || !header.contentEquals(SQLITE_MAGIC)) {
                return false to "الملف ليس قاعدة بيانات SQLite صالحة."
            }
        }
        if (!expectedSha256.isNullOrBlank()) {
            val actual = computeSha256(stagedFile)
            if (!actual.equals(expectedSha256.trim(), ignoreCase = true)) {
                return false to "فشل التحقق من بصمة SHA-256 لحزمة البيانات."
            }
        }
        return try {
            SQLiteDatabase.openDatabase(stagedFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { sqlite ->
                sqlite.rawQuery("PRAGMA integrity_check", null).use { c ->
                    val status = if (c.moveToFirst()) c.getString(0) else ""
                    if (!status.equals("ok", ignoreCase = true)) {
                        return false to "ملف قاعدة البيانات تالف (integrity_check: $status)."
                    }
                }
                val required = listOf("contacts", "districts", "geo_locations")
                for (tbl in required) {
                    if (!tableExists(sqlite, tbl)) {
                        return false to "حزمة البيانات تفتقد الجدول الأساسي: $tbl"
                    }
                }
            }
            true to null
        } catch (e: Exception) {
            false to "تعذر فتح حزمة البيانات والتحقق منها: ${e.message}"
        }
    }

    /**
     * Atomically swaps directory_bundle.db while maintaining a .bak backup and automatic rollback.
     * NEVER touches user_state.db (session & pending_mutations remain intact).
     */
    suspend fun atomicSwapDirectoryBundle(
        context: Context,
        stagedFile: File,
        expectedSha256: String? = null
    ): BundleSwapResult = withContext(Dispatchers.IO) {
        val (valid, err) = verifyStagedBundle(stagedFile, expectedSha256)
        if (!valid) {
            stagedFile.delete()
            return@withContext BundleSwapResult.Rejected(err ?: "حزمة بيانات غير صالحة")
        }

        val dbFile = context.getDatabasePath(DirectoryBundleDatabase.DB_NAME)
        val backupFile = File(dbFile.parentFile, "${DirectoryBundleDatabase.DB_NAME}.bak")
        dbFile.parentFile?.mkdirs()

        synchronized(DirectoryBundleDatabase.swapLock) {
            DirectoryBundleDatabase.closeInstance()
            deleteAuxiliarySqliteFiles(dbFile)

            var hadBackup = false
            if (dbFile.exists()) {
                if (backupFile.exists()) backupFile.delete()
                copyFile(dbFile, backupFile)
                hadBackup = backupFile.exists()
            }

            try {
                copyFile(stagedFile, dbFile)
                deleteAuxiliarySqliteFiles(dbFile)
                // Reopen Room and validate live query + integrity
                val reopened = DirectoryBundleDatabase.getInstance(context)
                val writable = reopened.openHelper.writableDatabase
                writable.query("PRAGMA integrity_check").use { c ->
                    val ok = c.moveToFirst() && c.getString(0).equals("ok", ignoreCase = true)
                    check(ok) { "فشل فحص سلامة القاعدة بعد التبديل" }
                }
                val count = kotlinx.coroutines.runBlocking { reopened.directoryDao().getContactCount() }
                stagedFile.delete()
                backupFile.delete()
                DirectoryBundleDatabase.notifyBundleReloaded()
                BundleSwapResult.Success(count)
            } catch (e: Exception) {
                Log.e(TAG, "Bundle swap failed; rolling back from .bak", e)
                DirectoryBundleDatabase.closeInstance()
                deleteAuxiliarySqliteFiles(dbFile)
                if (hadBackup && backupFile.exists()) {
                    runCatching { copyFile(backupFile, dbFile) }
                    backupFile.delete()
                }
                stagedFile.delete()
                DirectoryBundleDatabase.getInstance(context)
                DirectoryBundleDatabase.notifyBundleReloaded()
                BundleSwapResult.RolledBack(e.message ?: "تعذر تطبيق تحديث قاعدة البيانات؛ تمت استعادة النسخة السابقة.")
            }
        }
    }

    suspend fun downloadAndSwapBundleIfNeeded(
        context: Context,
        bundleUrl: String,
        bundleSha256: String,
        bundleVersion: Int
    ): BundleSwapResult? = withContext(Dispatchers.IO) {
        if (bundleUrl.isBlank() || bundleVersion <= 0) return@withContext null
        if (!bundleUrl.startsWith("https://", ignoreCase = true)) {
            return@withContext BundleSwapResult.Rejected("رابط حزمة البيانات يجب أن يكون HTTPS.")
        }
        val userDao = UserStateDatabase.getInstance(context).userStateDao()
        val currentState = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
        if (currentState.appliedBundleVersion >= bundleVersion) return@withContext null

        val updatesDir = File(context.filesDir, "updates").apply { mkdirs() }
        val stagedFile = File(updatesDir, "directory_bundle_v$bundleVersion.db.tmp")
        try {
            val conn = (URL(bundleUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 45000
                instanceFollowRedirects = true
            }
            conn.connect()
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext BundleSwapResult.Rejected("فشل تنزيل حزمة البيانات (HTTP ${conn.responseCode}).")
            }
            conn.inputStream.use { input ->
                FileOutputStream(stagedFile).use { output ->
                    input.copyTo(output, bufferSize = 8192)
                }
            }
            conn.disconnect()

            val result = atomicSwapDirectoryBundle(context, stagedFile, bundleSha256.ifBlank { null })
            if (result is BundleSwapResult.Success) {
                userDao.saveAppUpdateState(
                    currentState.copy(
                        appliedBundleVersion = bundleVersion,
                        bundleUpdatedAt = System.currentTimeMillis()
                    )
                )
            }
            result
        } catch (e: Exception) {
            stagedFile.delete()
            BundleSwapResult.Rejected("تعذر تنزيل حزمة البيانات: ${e.message}")
        }
    }

    private fun deleteAuxiliarySqliteFiles(dbFile: File) {
        File("${dbFile.absolutePath}-wal").delete()
        File("${dbFile.absolutePath}-shm").delete()
        File("${dbFile.absolutePath}-journal").delete()
    }

    private fun copyFile(src: File, dst: File) {
        FileInputStream(src).use { input ->
            FileOutputStream(dst).use { output ->
                input.copyTo(output, bufferSize = 8192)
                output.fd.sync()
            }
        }
    }
}
