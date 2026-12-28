package com.contacts.manager.sync

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.contacts.manager.BuildConfig
import com.contacts.manager.data.YemenData
import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.CustomFieldsHelper
import com.contacts.manager.data.local.DirectoryBundleDatabase
import com.contacts.manager.data.local.DirectoryBundleManager
import com.contacts.manager.data.local.DistrictEntity
import com.contacts.manager.data.local.GeoLocationEntity
import com.contacts.manager.data.local.UserStateDatabase
import com.contacts.manager.update.AppUpdateConfig
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class SilentSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    companion object {
        private const val TAG = "ContactsSyncWorker"
        private const val WORK_NAME = "silent_contacts_sync"
        private const val PERIODIC_WORK_NAME = "periodic_contacts_sync"
        private const val SUPER_ADMIN_EMAIL = "ww713330880@gmail.com"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<SilentSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun enqueuePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val periodic = PeriodicWorkRequestBuilder<SilentSyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                periodic
            )
        }
    }

    private fun mapDocToContact(doc: DocumentSnapshot): ContactEntity {
        val phones = (doc.get("phones") as? List<*>)
            ?.map { it.toString().trim() }
            ?.filter { it.isNotEmpty() } ?: emptyList()
        val normPhones = (doc.get("normalizedPhones") as? List<*>)
            ?.map { it.toString().trim() }
            ?.filter { it.isNotEmpty() }
            ?: phones.map { YemenData.normalizePhone(it).ifEmpty { it } }
        val social = doc.get("social") as? Map<*, *>
        val customFields = CustomFieldsHelper.fromFirestoreList(doc.get("customFields"))
        return ContactEntity(
            id = doc.id,
            name = doc.getString("name") ?: "",
            batchNumber = doc.getString("batchNumber") ?: "",
            country = doc.getString("country") ?: "",
            governorate = doc.getString("governorate") ?: "",
            district = doc.getString("district") ?: "",
            subDistrict = doc.getString("subDistrict") ?: "",
            village = doc.getString("village") ?: "",
            street = doc.getString("street") ?: "",
            block = doc.getString("block") ?: "",
            email = social?.get("email")?.toString()?.trim() ?: "",
            whatsapp = social?.get("whatsapp")?.toString()?.trim() ?: "",
            facebook = social?.get("facebook")?.toString()?.trim() ?: "",
            instagram = social?.get("instagram")?.toString()?.trim() ?: "",
            phones = phones,
            normalizedPhones = normPhones,
            customFieldsJson = CustomFieldsHelper.toJsonString(customFields),
            version = (doc.getLong("version") ?: 1L).toInt(),
            createdBy = doc.getString("createdBy") ?: "",
            updatedBy = doc.getString("updatedBy") ?: "",
            createdAt = doc.getTimestamp("createdAt")?.toDate()?.time ?: System.currentTimeMillis(),
            updatedAt = doc.getTimestamp("updatedAt")?.toDate()?.time ?: System.currentTimeMillis()
        )
    }

    override suspend fun doWork(): Result {
        DirectoryBundleManager.ensureLegacyMigrated(applicationContext)

        val userDao = UserStateDatabase.getInstance(applicationContext).userStateDao()
        val bundleDao = DirectoryBundleDatabase.getInstance(applicationContext).directoryDao()

        if (FirebaseApp.getApps(applicationContext).isEmpty()) {
            return Result.retry()
        }

        val db = FirebaseFirestore.getInstance(
            FirebaseApp.getInstance(),
            BuildConfig.FIRESTORE_DATABASE_ID
        )

        // 1. Always check centralized public app update notice safely
        runCatching {
            val updateDoc = db.collection("public_config").document("app_update").get().await()
            val cfg = AppUpdateConfig.fromFirestoreDoc(updateDoc)
            if (cfg != null) {
                val prev = userDao.getAppUpdateState() ?: com.contacts.manager.data.local.AppUpdateStateEntity()
                userDao.saveAppUpdateState(
                    prev.copy(
                        lastCheckedAt = System.currentTimeMillis(),
                        cachedConfigJson = cfg.toJsonString()
                    )
                )
                if (cfg.isActive && cfg.dataBundleUrl.isNotBlank() && cfg.dataBundleVersion > prev.appliedBundleVersion) {
                    DirectoryBundleManager.downloadAndSwapBundleIfNeeded(
                        applicationContext,
                        cfg.dataBundleUrl,
                        cfg.dataBundleSha256,
                        cfg.dataBundleVersion
                    )
                }
            }
        }

        val user = FirebaseAuth.getInstance().currentUser ?: return Result.success()

        return try {
            val isBootstrap = user.email?.lowercase() == SUPER_ADMIN_EMAIL.lowercase()
            var role = "super_admin"
            var active = isBootstrap
            if (!isBootstrap) {
                val userSnap = db.collection("users").document(user.uid).get().await()
                role = userSnap.getString("role") ?: "user"
                active = userSnap.exists() && userSnap.getBoolean("active") == true
            }
            if (!active) {
                return Result.success()
            }

            // 2. Flush pending local mutations if admin/super_admin
            val pending = userDao.getPendingMutations()
            var hasFailure = false
            if (role != "user" && pending.isNotEmpty()) {
                for (mutation in pending) {
                    try {
                        val payload = JSONObject(mutation.payloadJson)

                        if (mutation.type == "district_create") {
                            val country = payload.optString("country").trim().take(100)
                            val gov = payload.optString("governorate").trim().take(100)
                            val distName = payload.optString("name").trim().take(120)
                            val entryType = if (payload.optString("entryType") == "governorate") "governorate" else "district"
                            if (gov.isNotEmpty() && distName.isNotEmpty()) {
                                val distRef = db.collection("districts").document(mutation.targetId)
                                if (!distRef.get().await().exists()) {
                                    val distData = hashMapOf<String, Any>(
                                        "id" to mutation.targetId,
                                        "governorate" to gov,
                                        "name" to distName,
                                        "entryType" to entryType,
                                        "createdBy" to user.uid,
                                        "createdAt" to FieldValue.serverTimestamp(),
                                        "updatedAt" to FieldValue.serverTimestamp()
                                    )
                                    if (country.isNotEmpty()) distData["country"] = country
                                    distRef.set(distData).await()
                                }
                            }
                            userDao.deleteMutation(mutation.id)
                            continue
                        }

                        if (mutation.type == "geo_upsert") {
                            val level = payload.optString("level").trim()
                            val geoName = payload.optString("name").trim().take(120)
                            val normalizedName = payload.optString("normalizedName").trim().take(120)
                            val parentId = if (level == "governorate") "" else payload.optString("parentId").trim().take(128)
                            val govName = payload.optString("governorateName").trim().take(100)
                            val countryName = payload.optString("country").trim().take(100)
                            val districtName = payload.optString("districtName").trim().take(120)
                            val subDistrictName = payload.optString("subDistrictName").trim().take(120)
                            val villageName = payload.optString("villageName").trim().take(120)
                            val streetName = payload.optString("streetName").trim().take(240)

                            if (geoName.isNotEmpty() && normalizedName.isNotEmpty() && govName.isNotEmpty()) {
                                val geoRef = db.collection("geo_locations").document(mutation.targetId)
                                if (!geoRef.get().await().exists()) {
                                    val geoData = hashMapOf<String, Any>(
                                        "id" to mutation.targetId,
                                        "level" to level,
                                        "name" to geoName,
                                        "normalizedName" to normalizedName,
                                        "parentId" to parentId,
                                        "governorateName" to govName,
                                        "createdBy" to user.uid,
                                        "createdAt" to FieldValue.serverTimestamp(),
                                        "updatedAt" to FieldValue.serverTimestamp()
                                    )
                                    if (countryName.isNotEmpty()) geoData["country"] = countryName
                                    if (districtName.isNotEmpty()) geoData["districtName"] = districtName
                                    if (subDistrictName.isNotEmpty()) geoData["subDistrictName"] = subDistrictName
                                    if (villageName.isNotEmpty()) geoData["villageName"] = villageName
                                    if (streetName.isNotEmpty()) geoData["streetName"] = streetName
                                    geoRef.set(geoData).await()
                                }
                            }
                            userDao.deleteMutation(mutation.id)
                            continue
                        }

                        val name = payload.optString("name").trim().take(200)
                        if (name.isEmpty()) {
                            userDao.deleteMutation(mutation.id)
                            continue
                        }

                        val batchNumber = payload.optString("batchNumber").trim().take(64)
                        val country = payload.optString("country").trim().take(100)
                        val governorate = payload.optString("governorate").trim().take(100)
                        val isAmanat = YemenData.isAmanatCapital(governorate)
                        val district = payload.optString("district").trim().take(120)
                        val subDistrict = if (isAmanat) "" else payload.optString("subDistrict").trim().take(120)
                        val village = payload.optString("village").trim().take(120)
                        val street = if (isAmanat) payload.optString("street").trim().take(240) else ""
                        val block = ""

                        val socialMap = hashMapOf<String, String>()
                        payload.optJSONObject("social")?.let { soc ->
                            soc.optString("email").trim().take(254).takeIf { it.isNotEmpty() }?.let { socialMap["email"] = it }
                            soc.optString("whatsapp").trim().take(120).takeIf { it.isNotEmpty() }?.let { socialMap["whatsapp"] = it }
                            soc.optString("facebook").trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["facebook"] = it }
                            soc.optString("instagram").trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["instagram"] = it }
                        }

                        val phonesArr = payload.optJSONArray("phones") ?: JSONArray()
                        val normArr = payload.optJSONArray("normalizedPhones") ?: JSONArray()
                        val phones = List(phonesArr.length()) { i -> phonesArr.optString(i).trim().take(40) }
                            .filter { it.isNotEmpty() }
                            .take(20)
                        val normPhones = List(normArr.length()) { i -> normArr.optString(i).trim().take(40) }
                            .filter { it.isNotEmpty() }
                            .take(20)
                        val customFields = CustomFieldsHelper.parseJson(payload.optJSONArray("customFields")?.toString())
                        val customFieldsFirestore = CustomFieldsHelper.toFirestoreList(customFields)

                        val ref = db.collection("contacts").document(mutation.targetId)
                        val serverSnap = ref.get().await()

                        if (mutation.type == "create" && !serverSnap.exists()) {
                            val docData = hashMapOf<String, Any>(
                                "id" to mutation.targetId,
                                "name" to name,
                                "batchNumber" to batchNumber,
                                "country" to country,
                                "governorate" to governorate,
                                "district" to district,
                                "subDistrict" to subDistrict,
                                "village" to village,
                                "street" to street,
                                "block" to block,
                                "phones" to phones,
                                "normalizedPhones" to normPhones,
                                "version" to 1,
                                "createdBy" to user.uid,
                                "updatedBy" to user.uid,
                                "createdAt" to FieldValue.serverTimestamp(),
                                "updatedAt" to FieldValue.serverTimestamp()
                            )
                            if (socialMap.isNotEmpty()) docData["social"] = socialMap
                            if (customFieldsFirestore.isNotEmpty()) docData["customFields"] = customFieldsFirestore
                            ref.set(docData).await()
                        } else if (serverSnap.exists()) {
                            val serverVer = (serverSnap.getLong("version") ?: 1L).toInt()
                            val serverPhones = (serverSnap.get("phones") as? List<*>)
                                ?.map { it.toString().trim().take(40) }
                                ?.filter { it.isNotEmpty() } ?: emptyList()
                            val serverNorms = (serverSnap.get("normalizedPhones") as? List<*>)
                                ?.map { it.toString().trim().take(40) }
                                ?.filter { it.isNotEmpty() } ?: emptyList()

                            val finalPhones = if (serverVer > mutation.baseVersion) {
                                (serverPhones + phones).distinct().take(20)
                            } else phones
                            val finalNorms = if (serverVer > mutation.baseVersion) {
                                (serverNorms + normPhones).distinct().take(20)
                            } else normPhones

                            val preservedCountry = country.ifEmpty { serverSnap.getString("country") ?: "" }

                            ref.update(
                                mapOf(
                                    "name" to name,
                                    "batchNumber" to batchNumber,
                                    "country" to preservedCountry,
                                    "governorate" to governorate,
                                    "district" to district,
                                    "subDistrict" to subDistrict,
                                    "village" to village,
                                    "street" to street,
                                    "block" to block,
                                    "social" to socialMap,
                                    "customFields" to customFieldsFirestore,
                                    "phones" to finalPhones,
                                    "normalizedPhones" to finalNorms,
                                    "updatedBy" to user.uid,
                                    "updatedAt" to FieldValue.serverTimestamp(),
                                    "version" to serverVer + 1
                                )
                            ).await()
                        } else {
                            userDao.deleteMutation(mutation.id)
                            continue
                        }

                        userDao.deleteMutation(mutation.id)
                    } catch (e: Exception) {
                        Log.d(TAG, "Silent sync retry scheduled for ${mutation.id}: ${e.message}")
                        userDao.incrementRetry(mutation.id)
                        hasFailure = true
                    }
                }
            }

            // 3. Pull latest contacts, districts, and geo_locations into directory_bundle.db while preserving pending/newer local writes
            runCatching {
                val contactsSnap = db.collection("contacts").get().await()
                val remoteContacts = contactsSnap.documents.map { mapDocToContact(it) }
                val remainingPending = userDao.getPendingMutations()
                val pendingContactIds = remainingPending
                    .filter { it.type == "create" || it.type == "update" }
                    .map { it.targetId }
                    .toSet()
                val localMap = bundleDao.getAllContactsOnce().associateBy { it.id }
                val merged = remoteContacts.map { remote ->
                    val local = localMap[remote.id]
                    when {
                        local != null && remote.id in pendingContactIds -> local
                        local != null && (local.version > remote.version || (local.version == remote.version && local.updatedAt > remote.updatedAt)) -> local
                        else -> remote
                    }
                }.toMutableList()
                val remoteIds = remoteContacts.map { it.id }.toSet()
                pendingContactIds.forEach { pid ->
                    if (pid !in remoteIds) {
                        localMap[pid]?.let { merged.add(it) }
                    }
                }
                bundleDao.replaceAllContacts(merged)

                val districtsSnap = db.collection("districts").limit(5000).get().await()
                val remoteDistricts = districtsSnap.documents.map { doc ->
                    DistrictEntity(
                        id = doc.id,
                        country = doc.getString("country") ?: "",
                        governorate = doc.getString("governorate") ?: "",
                        name = doc.getString("name") ?: "",
                        entryType = if (doc.getString("entryType") == "governorate") "governorate" else "district",
                        createdBy = doc.getString("createdBy") ?: "",
                        createdAt = doc.getTimestamp("createdAt")?.toDate()?.time ?: System.currentTimeMillis(),
                        updatedAt = doc.getTimestamp("updatedAt")?.toDate()?.time ?: System.currentTimeMillis()
                    )
                }
                val pendingDistIds = remainingPending.filter { it.type == "district_create" }.map { it.targetId }.toSet()
                val localDistMap = bundleDao.getAllDistrictsOnce().associateBy { it.id }
                val mergedDistricts = remoteDistricts.map { r ->
                    val l = localDistMap[r.id]
                    if (l != null && (r.id in pendingDistIds || l.updatedAt > r.updatedAt)) l else r
                }.toMutableList()
                val remoteDistIds = remoteDistricts.map { it.id }.toSet()
                pendingDistIds.forEach { pid ->
                    if (pid !in remoteDistIds) localDistMap[pid]?.let { mergedDistricts.add(it) }
                }
                bundleDao.replaceAllDistricts(mergedDistricts)

                val geoSnap = db.collection("geo_locations").get().await()
                val remoteGeo = geoSnap.documents.map { doc ->
                    GeoLocationEntity(
                        id = doc.id,
                        level = doc.getString("level") ?: "governorate",
                        name = doc.getString("name") ?: "",
                        normalizedName = doc.getString("normalizedName") ?: "",
                        parentId = doc.getString("parentId") ?: "",
                        country = doc.getString("country") ?: "",
                        governorateName = doc.getString("governorateName") ?: "",
                        districtName = doc.getString("districtName") ?: "",
                        subDistrictName = doc.getString("subDistrictName") ?: "",
                        villageName = doc.getString("villageName") ?: "",
                        streetName = doc.getString("streetName") ?: "",
                        createdBy = doc.getString("createdBy") ?: "",
                        createdAt = doc.getTimestamp("createdAt")?.toDate()?.time ?: System.currentTimeMillis(),
                        updatedAt = doc.getTimestamp("updatedAt")?.toDate()?.time ?: System.currentTimeMillis()
                    )
                }
                val pendingGeoIds = remainingPending.filter { it.type == "geo_upsert" }.map { it.targetId }.toSet()
                val localGeoMap = bundleDao.getAllGeoLocationsOnce().associateBy { it.id }
                val mergedGeo = remoteGeo.map { r ->
                    val l = localGeoMap[r.id]
                    if (l != null && (r.id in pendingGeoIds || l.updatedAt > r.updatedAt)) l else r
                }.toMutableList()
                val remoteGeoIds = remoteGeo.map { it.id }.toSet()
                pendingGeoIds.forEach { pid ->
                    if (pid !in remoteGeoIds) localGeoMap[pid]?.let { mergedGeo.add(it) }
                }
                bundleDao.replaceAllGeoLocations(mergedGeo)
            }

            if (hasFailure) Result.retry() else Result.success()
        } catch (e: Exception) {
            Log.d(TAG, "Silent sync worker deferred: ${e.message}")
            Result.retry()
        }
    }
}
