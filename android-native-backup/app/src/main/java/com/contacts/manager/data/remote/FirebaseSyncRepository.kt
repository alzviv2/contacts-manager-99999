package com.contacts.manager.data.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import com.contacts.manager.BuildConfig
import com.contacts.manager.data.YemenData
import com.contacts.manager.data.local.AppUpdateStateEntity
import com.contacts.manager.data.local.ChangeRequestEntity
import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.CustomFieldItem
import com.contacts.manager.data.local.CustomFieldsHelper
import com.contacts.manager.data.local.DirectoryBundleDao
import com.contacts.manager.data.local.DirectoryBundleDatabase
import com.contacts.manager.data.local.DirectoryBundleManager
import com.contacts.manager.data.local.DistrictEntity
import com.contacts.manager.data.local.GeoLocationEntity
import com.contacts.manager.data.local.PendingMutationEntity
import com.contacts.manager.data.local.UserSessionEntity
import com.contacts.manager.data.local.UserStateDao
import com.contacts.manager.data.local.UserStateDatabase
import com.contacts.manager.sync.SilentSyncWorker
import com.contacts.manager.update.AppUpdateConfig
import com.contacts.manager.update.AppUpdateManager
import com.google.firebase.FirebaseApp
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject
import java.util.Date
import java.util.UUID

class FirebaseSyncRepository(private val context: Context) {
    private val bundleDao: DirectoryBundleDao
        get() = DirectoryBundleDatabase.getInstance(context).directoryDao()
    private val userDao: UserStateDao
        get() = UserStateDatabase.getInstance(context).userStateDao()

    private fun isFirebaseReady(): Boolean = FirebaseApp.getApps(context).isNotEmpty()

    private val auth: FirebaseAuth?
        get() = if (isFirebaseReady()) FirebaseAuth.getInstance() else null

    private val db: FirebaseFirestore?
        get() = if (isFirebaseReady()) {
            FirebaseFirestore.getInstance(FirebaseApp.getInstance(), BuildConfig.FIRESTORE_DATABASE_ID)
        } else null

    @Volatile
    private var lastSessionResolveError: String? = null

    fun consumeLastSessionResolveError(): String? {
        val msg = lastSessionResolveError
        lastSessionResolveError = null
        return msg
    }

    companion object {
        private const val TAG = "ContactsSyncRepo"
        private const val SUPER_ADMIN_EMAIL = "ww713330880@gmail.com"
    }

    fun isOnline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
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

    private fun mapDocToChangeRequest(doc: DocumentSnapshot): ChangeRequestEntity {
        val pd = doc.get("proposedData") as? Map<*, *>
        val proposedJson = JSONObject().apply {
            if (pd != null) {
                put("name", pd["name"]?.toString() ?: "")
                put("batchNumber", pd["batchNumber"]?.toString() ?: "")
                put("country", pd["country"]?.toString() ?: "")
                put("governorate", pd["governorate"]?.toString() ?: "")
                put("district", pd["district"]?.toString() ?: "")
                put("subDistrict", pd["subDistrict"]?.toString() ?: "")
                put("village", pd["village"]?.toString() ?: "")
                put("street", pd["street"]?.toString() ?: "")
                put("block", pd["block"]?.toString() ?: "")
                val pList = (pd["phones"] as? List<*>)?.map { it.toString() } ?: emptyList()
                put("phones", JSONArray(pList))
                val cfList = CustomFieldsHelper.fromFirestoreList(pd["customFields"])
                put("customFields", JSONArray(CustomFieldsHelper.toJsonString(cfList)))
                val soc = pd["social"] as? Map<*, *>
                if (soc != null) {
                    put("email", soc["email"]?.toString() ?: "")
                    put("whatsapp", soc["whatsapp"]?.toString() ?: "")
                    put("facebook", soc["facebook"]?.toString() ?: "")
                    put("instagram", soc["instagram"]?.toString() ?: "")
                }
            }
        }.toString()

        return ChangeRequestEntity(
            id = doc.id,
            requestType = if (doc.getString("requestType") == "update") "update" else "create",
            targetContactId = doc.getString("targetContactId") ?: "",
            proposedJson = proposedJson,
            previousSummary = doc.getString("previousSummary") ?: "",
            requesterUid = doc.getString("requesterUid") ?: "",
            requesterName = doc.getString("requesterName") ?: "",
            requesterEmail = doc.getString("requesterEmail") ?: "",
            status = doc.getString("status") ?: "pending",
            reviewNote = doc.getString("reviewNote") ?: "",
            reviewedByName = doc.getString("reviewedByName") ?: "",
            createdAt = doc.getTimestamp("createdAt")?.toDate()?.time ?: System.currentTimeMillis(),
            updatedAt = doc.getTimestamp("updatedAt")?.toDate()?.time ?: System.currentTimeMillis()
        )
    }

    suspend fun resolveCurrentSession(): UserSessionEntity? {
        lastSessionResolveError = null
        DirectoryBundleManager.ensureLegacyMigrated(context)
        val cached = userDao.getSession()
        val currentUser = auth?.currentUser
        if (currentUser == null) {
            if (cached?.role == "guest") {
                clearUserSessionOnly()
            }
            return null
        }
        val firestore = db ?: return cached?.takeIf { it.uid == currentUser.uid && it.active }

        if (!isOnline()) {
            return cached?.takeIf { it.uid == currentUser.uid && it.active }
        }

        return try {
            val uid = currentUser.uid
            val email = (currentUser.email ?: "").trim().lowercase()
            val safeName = (currentUser.displayName ?: "").trim()
                .ifEmpty { email.substringBefore("@").ifEmpty { "مستخدم" } }
                .take(120)
            val isBootstrap = email == SUPER_ADMIN_EMAIL.lowercase()

            val snap = firestore.collection("users").document(uid).get().await()
            val session = if (snap.exists()) {
                val role = if (isBootstrap) "super_admin" else (snap.getString("role") ?: "user")
                val active = if (isBootstrap) true else (snap.getBoolean("active") == true)
                UserSessionEntity(
                    uid = uid,
                    email = snap.getString("email") ?: email,
                    displayName = (snap.getString("displayName") ?: safeName).ifBlank { safeName },
                    role = role,
                    active = active,
                    cachedAt = System.currentTimeMillis()
                )
            } else {
                var invitedRole = if (isBootstrap) "super_admin" else "user"
                var invitedActive = isBootstrap
                var invitedName = safeName
                if (!isBootstrap && email.isNotEmpty() && currentUser.isEmailVerified) {
                    val inviteKey = email.replace(Regex("[^a-z0-9]"), "_")
                    try {
                        val inv = firestore.collection("account_invites").document(inviteKey).get().await()
                        if (inv.exists()) {
                            invitedRole = if (inv.getString("role") == "admin") "admin" else "user"
                            invitedActive = inv.getBoolean("active") == true
                            inv.getString("displayName")?.trim()?.takeIf { it.isNotEmpty() }?.let {
                                invitedName = it.take(120)
                            }
                        }
                    } catch (_: Exception) {
                    }
                }
                val newUser = hashMapOf(
                    "uid" to uid,
                    "email" to email,
                    "displayName" to invitedName,
                    "role" to invitedRole,
                    "active" to invitedActive,
                    "createdBy" to uid,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                firestore.collection("users").document(uid).set(newUser).await()
                UserSessionEntity(
                    uid = uid,
                    email = email,
                    displayName = invitedName,
                    role = invitedRole,
                    active = invitedActive,
                    cachedAt = System.currentTimeMillis()
                )
            }
            userDao.saveSession(session)
            session
        } catch (e: Exception) {
            Log.d(TAG, "Silent session resolve fallback: ${e.message}")
            val cachedMatch = cached?.takeIf { it.uid == currentUser.uid && it.active }
            if (cachedMatch == null) {
                val msg = (e.message ?: "").lowercase()
                val isQuota = (e is FirebaseFirestoreException && e.code == FirebaseFirestoreException.Code.RESOURCE_EXHAUSTED) ||
                    msg.contains("resource-exhausted") || msg.contains("quota") || msg.contains("free daily read")
                lastSessionResolveError = if (isQuota) {
                    "تم التحقق من هويتك بنجاح، لكن تعذر تحميل بيانات الحساب بسبب تجاوز الحصة اليومية لقاعدة البيانات السحابية (Quota limit exceeded)."
                } else {
                    "تم التحقق من هويتك بنجاح، لكن تعذر تحميل بيانات الحساب من قاعدة البيانات السحابية؛ يرجى إعادة المحاولة."
                }
            }
            cachedMatch
        }
    }

    fun startRealtimeListeners(session: UserSessionEntity, scope: CoroutineScope): List<ListenerRegistration> {
        val currentAuth = auth ?: return emptyList()
        val firestore = db ?: return emptyList()
        if (!session.active || currentAuth.currentUser == null) return emptyList()
        val regs = mutableListOf<ListenerRegistration>()

        val contactsReg = firestore.collection("contacts")
            .addSnapshotListener { snapshot, error ->
                if (error != null || snapshot == null) {
                    Log.d(TAG, "Silent contacts listener notice: ${error?.message}")
                    return@addSnapshotListener
                }
                val remoteEntities = snapshot.documents.map { mapDocToContact(it) }
                scope.launch(Dispatchers.IO) {
                    mergeContactsPreservePending(remoteEntities)
                }
            }
        regs.add(contactsReg)

        val districtsReg = firestore.collection("districts").limit(2000)
            .addSnapshotListener { snapshot, error ->
                if (error != null || snapshot == null) return@addSnapshotListener
                val remoteDistricts = snapshot.documents.map { doc ->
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
                scope.launch(Dispatchers.IO) {
                    mergeDistrictsPreservePending(remoteDistricts)
                }
            }
        regs.add(districtsReg)

        val geoLocationsReg = firestore.collection("geo_locations")
            .addSnapshotListener { snapshot, error ->
                if (error != null || snapshot == null) return@addSnapshotListener
                val remoteGeo = snapshot.documents.map { doc ->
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
                scope.launch(Dispatchers.IO) {
                    mergeGeoPreservePending(remoteGeo)
                }
            }
        regs.add(geoLocationsReg)

        val reqQuery = if (session.role == "user") {
            firestore.collection("change_requests")
                .whereEqualTo("requesterUid", session.uid)
                .limit(500)
        } else {
            firestore.collection("change_requests")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(500)
        }
        val reqReg = reqQuery.addSnapshotListener { snapshot, error ->
            if (error != null || snapshot == null) return@addSnapshotListener
            val list = snapshot.documents.map { mapDocToChangeRequest(it) }
                .sortedByDescending { it.createdAt }
            scope.launch(Dispatchers.IO) {
                userDao.replaceAllChangeRequests(list)
            }
        }
        regs.add(reqReg)

        return regs
    }

    private suspend fun mergeContactsPreservePending(remoteEntities: List<ContactEntity>) {
        val pendingIds = userDao.getPendingMutations()
            .filter { it.type == "create" || it.type == "update" }
            .map { it.targetId }
            .toSet()
        val localMap = bundleDao.getAllContactsOnce().associateBy { it.id }
        val merged = remoteEntities.map { remote ->
            val local = localMap[remote.id]
            when {
                local != null && remote.id in pendingIds -> local
                local != null && (local.version > remote.version || (local.version == remote.version && local.updatedAt > remote.updatedAt)) -> local
                else -> remote
            }
        }.toMutableList()
        val remoteIds = remoteEntities.map { it.id }.toSet()
        pendingIds.forEach { pid ->
            if (pid !in remoteIds) {
                localMap[pid]?.let { merged.add(it) }
            }
        }
        bundleDao.replaceAllContacts(merged)
    }

    private suspend fun mergeDistrictsPreservePending(remoteDistricts: List<DistrictEntity>) {
        val pendingIds = userDao.getPendingMutations()
            .filter { it.type == "district_create" }
            .map { it.targetId }
            .toSet()
        val localMap = bundleDao.getAllDistrictsOnce().associateBy { it.id }
        val merged = remoteDistricts.map { remote ->
            val local = localMap[remote.id]
            if (local != null && (remote.id in pendingIds || local.updatedAt > remote.updatedAt)) local else remote
        }.toMutableList()
        val remoteIds = remoteDistricts.map { it.id }.toSet()
        pendingIds.forEach { pid ->
            if (pid !in remoteIds) localMap[pid]?.let { merged.add(it) }
        }
        bundleDao.replaceAllDistricts(merged)
    }

    private suspend fun mergeGeoPreservePending(remoteGeo: List<GeoLocationEntity>) {
        val pendingIds = userDao.getPendingMutations()
            .filter { it.type == "geo_upsert" }
            .map { it.targetId }
            .toSet()
        val localMap = bundleDao.getAllGeoLocationsOnce().associateBy { it.id }
        val merged = remoteGeo.map { remote ->
            val local = localMap[remote.id]
            if (local != null && (remote.id in pendingIds || local.updatedAt > remote.updatedAt)) local else remote
        }.toMutableList()
        val remoteIds = remoteGeo.map { it.id }.toSet()
        pendingIds.forEach { pid ->
            if (pid !in remoteIds) localMap[pid]?.let { merged.add(it) }
        }
        bundleDao.replaceAllGeoLocations(merged)
    }

    suspend fun forceCloudRefresh(session: UserSessionEntity): Boolean {
        val firestore = db ?: return false
        if (!session.active || !isOnline() || auth?.currentUser == null) return false
        return try {
            val contactsSnap = firestore.collection("contacts").get().await()
            val contacts = contactsSnap.documents.map { mapDocToContact(it) }
            mergeContactsPreservePending(contacts)

            val districtsSnap = firestore.collection("districts").limit(5000).get().await()
            val districts = districtsSnap.documents.map { doc ->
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
            mergeDistrictsPreservePending(districts)

            val geoSnap = firestore.collection("geo_locations").get().await()
            val geoNodes = geoSnap.documents.map { doc ->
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
            mergeGeoPreservePending(geoNodes)

            val reqQuery = if (session.role == "user") {
                firestore.collection("change_requests").whereEqualTo("requesterUid", session.uid).limit(500)
            } else {
                firestore.collection("change_requests").orderBy("createdAt", Query.Direction.DESCENDING).limit(500)
            }
            val reqSnap = reqQuery.get().await()
            userDao.replaceAllChangeRequests(reqSnap.documents.map { mapDocToChangeRequest(it) }.sortedByDescending { it.createdAt })

            SilentSyncWorker.enqueue(context)
            true
        } catch (e: Exception) {
            Log.d(TAG, "Force refresh failed: ${e.message}")
            false
        }
    }

    suspend fun submitChangeRequest(
        session: UserSessionEntity,
        existing: ContactEntity?,
        name: String,
        batchNumber: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        street: String,
        email: String,
        whatsapp: String,
        facebook: String,
        instagram: String,
        phones: List<String>,
        customFields: List<CustomFieldItem> = emptyList()
    ): Boolean {
        val firestore = db ?: return false
        if (!session.active || !isOnline() || auth?.currentUser == null) return false

        val reqId = "req_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        val cleanPhones = phones.map { it.trim().take(40) }.filter { it.isNotEmpty() }.take(20)
        val normPhones = cleanPhones.map { YemenData.normalizePhone(it).ifEmpty { it }.take(40) }
        val cleanCustom = CustomFieldsHelper.sanitize(customFields)
        val customFirestore = CustomFieldsHelper.toFirestoreList(cleanCustom)
        val requestType = if (existing != null) "update" else "create"
        val cleanGov = governorate.trim().take(100)
        val isAmanat = YemenData.isAmanatCapital(cleanGov)
        val cleanSubDist = if (isAmanat) "" else subDistrict.trim().take(120)
        val cleanStreet = if (isAmanat) street.trim().take(240) else ""

        val socialMap = hashMapOf<String, String>()
        email.trim().take(254).takeIf { it.isNotEmpty() }?.let { socialMap["email"] = it }
        whatsapp.trim().take(120).takeIf { it.isNotEmpty() }?.let { socialMap["whatsapp"] = it }
        facebook.trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["facebook"] = it }
        instagram.trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["instagram"] = it }

        val proposedMap = hashMapOf<String, Any>(
            "name" to name.trim().take(200),
            "batchNumber" to batchNumber.trim().take(64),
            "country" to (existing?.country ?: ""),
            "governorate" to cleanGov,
            "district" to district.trim().take(120),
            "subDistrict" to cleanSubDist,
            "village" to village.trim().take(120),
            "street" to cleanStreet,
            "block" to "",
            "phones" to cleanPhones,
            "normalizedPhones" to normPhones
        )
        if (socialMap.isNotEmpty()) proposedMap["social"] = socialMap
        if (customFirestore.isNotEmpty()) proposedMap["customFields"] = customFirestore

        val prevSummary = existing?.let {
            "${it.name} — الدفعة ${it.batchNumber.ifBlank { "-" }} — ${it.phones.joinToString(" | ")}"
        } ?: ""

        val docData = hashMapOf<String, Any>(
            "id" to reqId,
            "requestType" to requestType,
            "targetContactId" to (existing?.id ?: ""),
            "proposedData" to proposedMap,
            "requesterUid" to session.uid,
            "requesterName" to session.displayName.ifBlank { session.email }.take(120),
            "requesterEmail" to session.email.take(254),
            "status" to "pending",
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (existing != null) {
            val prevAmanat = YemenData.isAmanatCapital(existing.governorate)
            val prevSocial = hashMapOf<String, String>()
            existing.email.trim().take(254).takeIf { it.isNotEmpty() }?.let { prevSocial["email"] = it }
            existing.whatsapp.trim().take(120).takeIf { it.isNotEmpty() }?.let { prevSocial["whatsapp"] = it }
            existing.facebook.trim().take(240).takeIf { it.isNotEmpty() }?.let { prevSocial["facebook"] = it }
            existing.instagram.trim().take(240).takeIf { it.isNotEmpty() }?.let { prevSocial["instagram"] = it }
            val prevCustomFirestore = CustomFieldsHelper.toFirestoreList(CustomFieldsHelper.parseJson(existing.customFieldsJson))
            val previousDataMap = hashMapOf<String, Any>(
                "name" to existing.name.trim().take(200),
                "batchNumber" to existing.batchNumber.trim().take(64),
                "country" to existing.country.trim().take(100),
                "governorate" to existing.governorate.trim().take(100),
                "district" to existing.district.trim().take(120),
                "subDistrict" to (if (prevAmanat) "" else existing.subDistrict.trim().take(120)),
                "village" to existing.village.trim().take(120),
                "street" to (if (prevAmanat) existing.street.trim().take(240) else ""),
                "block" to "",
                "phones" to existing.phones.take(20),
                "normalizedPhones" to existing.normalizedPhones.take(20)
            )
            if (prevSocial.isNotEmpty()) previousDataMap["social"] = prevSocial
            if (prevCustomFirestore.isNotEmpty()) previousDataMap["customFields"] = prevCustomFirestore
            docData["targetVersion"] = existing.version.coerceAtLeast(1)
            docData["previousData"] = previousDataMap
        }
        if (prevSummary.isNotEmpty()) docData["previousSummary"] = prevSummary.take(1000)

        return try {
            firestore.collection("change_requests").document(reqId).set(docData).await()
            val localJson = JSONObject().apply {
                put("name", name.trim())
                put("batchNumber", batchNumber.trim())
                put("governorate", cleanGov)
                put("district", district.trim())
                put("subDistrict", cleanSubDist)
                put("village", village.trim())
                put("street", cleanStreet)
                put("block", "")
                put("phones", JSONArray(cleanPhones))
                put("customFields", JSONArray(CustomFieldsHelper.toJsonString(cleanCustom)))
                put("email", email.trim())
                put("whatsapp", whatsapp.trim())
                put("facebook", facebook.trim())
                put("instagram", instagram.trim())
            }.toString()
            val now = System.currentTimeMillis()
            userDao.upsertChangeRequest(
                ChangeRequestEntity(
                    id = reqId,
                    requestType = requestType,
                    targetContactId = existing?.id ?: "",
                    proposedJson = localJson,
                    previousSummary = prevSummary,
                    requesterUid = session.uid,
                    requesterName = session.displayName,
                    requesterEmail = session.email,
                    status = "pending",
                    createdAt = now,
                    updatedAt = now
                )
            )
            true
        } catch (e: Exception) {
            Log.d(TAG, "Submit change request failed: ${e.message}")
            false
        }
    }

    suspend fun reviewChangeRequest(
        actor: UserSessionEntity,
        req: ChangeRequestEntity,
        decision: String,
        reviewNote: String = ""
    ): Boolean {
        val firestore = db ?: return false
        if (!actor.active || actor.role == "user" || !isOnline() || auth?.currentUser == null) return false

        return try {
            val proposed = JSONObject(req.proposedJson)
            val name = proposed.optString("name").trim().take(200)
            val batchNum = proposed.optString("batchNumber").trim().take(64)
            val country = proposed.optString("country").trim().take(100)
            val gov = proposed.optString("governorate").trim().take(100)
            val isAmanat = YemenData.isAmanatCapital(gov)
            val dist = proposed.optString("district").trim().take(120)
            val subDist = if (isAmanat) "" else proposed.optString("subDistrict").trim().take(120)
            val vil = proposed.optString("village").trim().take(120)
            val street = if (isAmanat) proposed.optString("street").trim().take(240) else ""
            val block = ""
            val pArr = proposed.optJSONArray("phones") ?: JSONArray()
            val cleanPhones = List(pArr.length()) { i -> pArr.optString(i).trim().take(40) }
                .filter { it.isNotEmpty() }.take(20)
            val normPhones = cleanPhones.map { YemenData.normalizePhone(it).ifEmpty { it }.take(40) }
            val customFields = CustomFieldsHelper.parseJson(proposed.optJSONArray("customFields")?.toString())
            val customFirestore = CustomFieldsHelper.toFirestoreList(customFields)

            val socialMap = hashMapOf<String, String>()
            proposed.optString("email").trim().take(254).takeIf { it.isNotEmpty() }?.let { socialMap["email"] = it }
            proposed.optString("whatsapp").trim().take(120).takeIf { it.isNotEmpty() }?.let { socialMap["whatsapp"] = it }
            proposed.optString("facebook").trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["facebook"] = it }
            proposed.optString("instagram").trim().take(240).takeIf { it.isNotEmpty() }?.let { socialMap["instagram"] = it }

            val batch = firestore.batch()
            var createdContactId: String? = null
            if (decision == "approved") {
                if (req.requestType == "create" || req.targetContactId.isBlank()) {
                    val contactId = "c_${UUID.randomUUID().toString().replace("-", "").take(16)}"
                    createdContactId = contactId
                    val newDoc = hashMapOf<String, Any>(
                        "id" to contactId,
                        "name" to name,
                        "batchNumber" to batchNum,
                        "country" to country,
                        "governorate" to gov,
                        "district" to dist,
                        "subDistrict" to subDist,
                        "village" to vil,
                        "street" to street,
                        "block" to block,
                        "phones" to cleanPhones,
                        "normalizedPhones" to normPhones,
                        "version" to 1,
                        "createdBy" to actor.uid,
                        "updatedBy" to actor.uid,
                        "createdAt" to FieldValue.serverTimestamp(),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    if (socialMap.isNotEmpty()) newDoc["social"] = socialMap
                    if (customFirestore.isNotEmpty()) newDoc["customFields"] = customFirestore
                    batch.set(firestore.collection("contacts").document(contactId), newDoc)
                } else {
                    val ref = firestore.collection("contacts").document(req.targetContactId)
                    val snap = ref.get().await()
                    if (!snap.exists()) return false
                    val curVer = (snap.getLong("version") ?: 1L).toInt()
                    val preservedCountry = country.ifEmpty { snap.getString("country") ?: "" }
                    batch.update(
                        ref,
                        mapOf(
                            "name" to name,
                            "batchNumber" to batchNum,
                            "country" to preservedCountry,
                            "governorate" to gov,
                            "district" to dist,
                            "subDistrict" to subDist,
                            "village" to vil,
                            "street" to street,
                            "block" to block,
                            "social" to socialMap,
                            "customFields" to customFirestore,
                            "phones" to cleanPhones,
                            "normalizedPhones" to normPhones,
                            "updatedBy" to actor.uid,
                            "updatedAt" to FieldValue.serverTimestamp(),
                            "version" to curVer + 1
                        )
                    )
                }
            }

            val reqRef = firestore.collection("change_requests").document(req.id)
            val reqUpdate = hashMapOf<String, Any>(
                "status" to decision,
                "reviewNote" to reviewNote.trim().take(500),
                "reviewedBy" to actor.uid,
                "reviewedByName" to actor.displayName.ifBlank { actor.email }.take(120),
                "reviewedAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (createdContactId != null) {
                reqUpdate["appliedContactId"] = createdContactId
            }
            batch.update(reqRef, reqUpdate)
            batch.commit().await()

            userDao.upsertChangeRequest(
                req.copy(
                    status = decision,
                    reviewNote = reviewNote.trim(),
                    reviewedByName = actor.displayName,
                    updatedAt = System.currentTimeMillis()
                )
            )

            writeAuditLogBestEffort(
                session = actor,
                action = if (decision == "approved") "approve" else "reject",
                targetId = createdContactId ?: req.targetContactId.ifBlank { req.id },
                targetName = name,
                details = if (decision == "approved") {
                    "اعتماد طلب ${if (req.requestType == "create") "إضافة" else "تعديل"} ($name) من التطبيق"
                } else {
                    "رفض طلب ${if (req.requestType == "create") "إضافة" else "تعديل"} ($name) من التطبيق"
                }
            )
            true
        } catch (e: Exception) {
            Log.d(TAG, "Review change request failed: ${e.message}")
            false
        }
    }

    suspend fun saveContactOfflineFirst(
        session: UserSessionEntity,
        existing: ContactEntity?,
        name: String,
        batchNumber: String,
        country: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        street: String,
        email: String,
        whatsapp: String,
        facebook: String,
        instagram: String,
        phones: List<String>,
        customFields: List<CustomFieldItem> = emptyList()
    ) {
        if (!session.active || session.role == "user") return
        val cleanName = name.trim().take(200)
        if (cleanName.isEmpty()) return

        val cleanCountry = country.trim().take(100)
        val cleanGov = governorate.trim().take(100)
        val isAmanat = YemenData.isAmanatCapital(cleanGov)
        val cleanDist = district.trim().take(120)
        val cleanSubDist = if (isAmanat) "" else subDistrict.trim().take(120)
        val cleanVillage = village.trim().take(120)
        val cleanStreet = if (isAmanat) street.trim().take(240) else ""
        val cleanBlock = ""
        val cleanEmail = email.trim().take(254)
        val cleanWa = whatsapp.trim().take(120)
        val cleanFb = facebook.trim().take(240)
        val cleanIg = instagram.trim().take(240)
        val cleanPhones = phones.map { it.trim().take(40) }.filter { it.isNotEmpty() }.take(20)
        val normPhones = cleanPhones.map { YemenData.normalizePhone(it).ifEmpty { it }.take(40) }
        val cleanCustomJson = CustomFieldsHelper.toJsonString(customFields)
        val contactId = existing?.id ?: "c_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        val now = System.currentTimeMillis()

        val local = ContactEntity(
            id = contactId,
            name = cleanName,
            batchNumber = batchNumber.trim().take(64),
            country = cleanCountry,
            governorate = cleanGov,
            district = cleanDist,
            subDistrict = cleanSubDist,
            village = cleanVillage,
            street = cleanStreet,
            block = cleanBlock,
            email = cleanEmail,
            whatsapp = cleanWa,
            facebook = cleanFb,
            instagram = cleanIg,
            phones = cleanPhones,
            normalizedPhones = normPhones,
            customFieldsJson = cleanCustomJson,
            version = (existing?.version ?: 0) + 1,
            createdBy = existing?.createdBy ?: session.uid,
            updatedBy = session.uid,
            createdAt = existing?.createdAt ?: now,
            updatedAt = now
        )
        bundleDao.upsertContact(local)

        if (cleanGov.isNotEmpty() && cleanDist.isNotEmpty()) {
            registerCustomDistrictIfMissing(session, cleanCountry, cleanGov, cleanDist)
        }
        if (cleanGov.isNotEmpty()) {
            val hierarchyNodes = YemenData.buildSingleHierarchyNodes(
                country = cleanCountry,
                governorate = cleanGov,
                district = cleanDist,
                subDistrict = cleanSubDist,
                village = cleanVillage,
                street = cleanStreet,
                block = "",
                creatorUid = session.uid
            )
            if (hierarchyNodes.isNotEmpty()) {
                bundleDao.upsertGeoLocations(hierarchyNodes)
                for (node in hierarchyNodes) {
                    val geoPayload = JSONObject().apply {
                        put("id", node.id)
                        put("level", node.level)
                        put("name", node.name)
                        put("normalizedName", node.normalizedName)
                        put("parentId", node.parentId)
                        put("country", node.country)
                        put("governorateName", node.governorateName)
                        if (node.districtName.isNotEmpty()) put("districtName", node.districtName)
                        if (node.subDistrictName.isNotEmpty()) put("subDistrictName", node.subDistrictName)
                        if (node.villageName.isNotEmpty()) put("villageName", node.villageName)
                        if (node.streetName.isNotEmpty()) put("streetName", node.streetName)
                    }
                    userDao.enqueueMutation(
                        PendingMutationEntity(
                            id = "mut_${UUID.randomUUID().toString().replace("-", "").take(16)}",
                            type = "geo_upsert",
                            targetId = node.id,
                            payloadJson = geoPayload.toString(),
                            baseVersion = 0,
                            createdAt = now,
                            retryCount = 0
                        )
                    )
                }
            }
        }

        val payload = JSONObject().apply {
            put("name", local.name)
            put("batchNumber", local.batchNumber)
            put("country", local.country)
            put("governorate", local.governorate)
            put("district", local.district)
            put("subDistrict", local.subDistrict)
            put("village", local.village)
            put("street", local.street)
            put("block", local.block)
            put(
                "social",
                JSONObject().apply {
                    if (local.email.isNotEmpty()) put("email", local.email)
                    if (local.whatsapp.isNotEmpty()) put("whatsapp", local.whatsapp)
                    if (local.facebook.isNotEmpty()) put("facebook", local.facebook)
                    if (local.instagram.isNotEmpty()) put("instagram", local.instagram)
                }
            )
            put("customFields", JSONArray(local.customFieldsJson))
            put("phones", JSONArray(local.phones))
            put("normalizedPhones", JSONArray(local.normalizedPhones))
        }

        userDao.enqueueMutation(
            PendingMutationEntity(
                id = "mut_${UUID.randomUUID().toString().replace("-", "").take(16)}",
                type = if (existing == null) "create" else "update",
                targetId = contactId,
                payloadJson = payload.toString(),
                baseVersion = existing?.version ?: 0,
                createdAt = now,
                retryCount = 0
            )
        )

        SilentSyncWorker.enqueue(context)
        writeAuditLogBestEffort(
            session = session,
            action = if (existing == null) "create" else "update",
            targetId = contactId,
            targetName = local.name,
            details = if (existing == null) "إضافة جهة اتصال من التطبيق: ${local.name}" else "تعديل جهة اتصال من التطبيق: ${local.name}"
        )
    }

    private suspend fun registerCustomDistrictIfMissing(
        session: UserSessionEntity,
        country: String,
        governorate: String,
        districtName: String
    ) {
        if (YemenData.EXCEPTION_GOVERNORATES.any { YemenData.normalizeArabic(it) == YemenData.normalizeArabic(governorate) }) {
            return
        }
        val staticDistricts = YemenData.DISTRICTS[governorate]
            ?: YemenData.SPECIAL_GOVERNORATE_DIVISIONS[governorate]
            ?: emptyList()
        val normTarget = YemenData.normalizeArabic(districtName)
        if (staticDistricts.any { YemenData.normalizeArabic(it) == normTarget }) return

        val districtId = "d_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        val now = System.currentTimeMillis()
        bundleDao.upsertDistricts(
            listOf(
                DistrictEntity(
                    id = districtId,
                    country = country,
                    governorate = governorate,
                    name = districtName,
                    entryType = "district",
                    createdBy = session.uid,
                    createdAt = now,
                    updatedAt = now
                )
            )
        )
        val payload = JSONObject().apply {
            if (country.isNotEmpty()) put("country", country)
            put("governorate", governorate)
            put("name", districtName)
            put("entryType", "district")
        }
        userDao.enqueueMutation(
            PendingMutationEntity(
                id = "mut_${UUID.randomUUID().toString().replace("-", "").take(16)}",
                type = "district_create",
                targetId = districtId,
                payloadJson = payload.toString(),
                baseVersion = 0,
                createdAt = now,
                retryCount = 0
            )
        )
    }

    suspend fun softDeleteContactsOnline(
        session: UserSessionEntity,
        targets: List<ContactEntity>
    ) {
        val firestore = db ?: return
        if (!session.active || session.role == "user" || !isOnline() || auth?.currentUser == null || targets.isEmpty()) return
        val batch = firestore.batch()
        for (c in targets) {
            val isAmanat = YemenData.isAmanatCapital(c.governorate)
            val socialMap = hashMapOf<String, String>()
            if (c.email.isNotBlank()) socialMap["email"] = c.email
            if (c.whatsapp.isNotBlank()) socialMap["whatsapp"] = c.whatsapp
            if (c.facebook.isNotBlank()) socialMap["facebook"] = c.facebook
            if (c.instagram.isNotBlank()) socialMap["instagram"] = c.instagram

            val trashMap = hashMapOf<String, Any>(
                "id" to c.id,
                "name" to c.name.take(200),
                "batchNumber" to c.batchNumber.take(64),
                "country" to c.country.take(100),
                "governorate" to c.governorate.take(100),
                "district" to c.district.take(120),
                "subDistrict" to (if (isAmanat) "" else c.subDistrict.take(120)),
                "village" to c.village.take(120),
                "street" to (if (isAmanat) c.street.take(240) else ""),
                "block" to "",
                "phones" to c.phones.take(20),
                "normalizedPhones" to c.normalizedPhones.take(20),
                "version" to c.version.coerceAtLeast(1),
                "createdBy" to c.createdBy.ifBlank { session.uid },
                "updatedBy" to c.updatedBy.ifBlank { session.uid },
                "createdAt" to Timestamp(java.util.Date(c.createdAt)),
                "updatedAt" to Timestamp(java.util.Date(c.updatedAt)),
                "deletedBy" to session.uid,
                "deletedByName" to session.displayName.ifBlank { "مشرف" }.take(120),
                "deletedAt" to FieldValue.serverTimestamp()
            )
            if (socialMap.isNotEmpty()) trashMap["social"] = socialMap
            val customFirestore = CustomFieldsHelper.toFirestoreList(CustomFieldsHelper.parseJson(c.customFieldsJson))
            if (customFirestore.isNotEmpty()) trashMap["customFields"] = customFirestore
            batch.set(firestore.collection("trash").document(c.id), trashMap)
            batch.delete(firestore.collection("contacts").document(c.id))
        }
        batch.commit().await()
        for (c in targets) {
            bundleDao.deleteContactById(c.id)
        }
        writeAuditLogBestEffort(
            session = session,
            action = "delete",
            targetId = if (targets.size == 1) targets.first().id else null,
            targetName = if (targets.size == 1) targets.first().name else "${targets.size} جهات اتصال",
            details = "نقل ${targets.size} جهة اتصال إلى سلة المحذوفات من التطبيق"
        )
    }

    suspend fun fetchAppUpdateConfig(): AppUpdateConfig? {
        val prev = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
        val firestore = db
        if (firestore == null || !isOnline()) {
            return AppUpdateConfig.fromJsonString(prev.cachedConfigJson)
        }
        return try {
            val doc = firestore.collection("public_config").document("app_update").get().await()
            val cfg = AppUpdateConfig.fromFirestoreDoc(doc)
            userDao.saveAppUpdateState(
                prev.copy(
                    lastCheckedAt = System.currentTimeMillis(),
                    cachedConfigJson = cfg?.toJsonString() ?: ""
                )
            )
            if (cfg != null && cfg.isActive && cfg.dataBundleUrl.isNotBlank() && cfg.dataBundleVersion > prev.appliedBundleVersion) {
                DirectoryBundleManager.downloadAndSwapBundleIfNeeded(
                    context,
                    cfg.dataBundleUrl,
                    cfg.dataBundleSha256,
                    cfg.dataBundleVersion
                )
            }
            cfg
        } catch (e: Exception) {
            Log.d(TAG, "App update check deferred: ${e.message}")
            AppUpdateConfig.fromJsonString(prev.cachedConfigJson)
        }
    }

    fun listenToAppUpdateConfig(scope: CoroutineScope, onUpdate: (AppUpdateConfig?) -> Unit): ListenerRegistration? {
        val firestore = db ?: return null
        return firestore.collection("public_config").document("app_update")
            .addSnapshotListener { snap, error ->
                if (error != null || snap == null) return@addSnapshotListener
                val cfg = AppUpdateConfig.fromFirestoreDoc(snap)
                scope.launch(Dispatchers.IO) {
                    val prev = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
                    userDao.saveAppUpdateState(
                        prev.copy(
                            lastCheckedAt = System.currentTimeMillis(),
                            cachedConfigJson = cfg?.toJsonString() ?: ""
                        )
                    )
                    if (cfg != null && cfg.isActive && cfg.dataBundleUrl.isNotBlank() && cfg.dataBundleVersion > prev.appliedBundleVersion) {
                        DirectoryBundleManager.downloadAndSwapBundleIfNeeded(
                            context,
                            cfg.dataBundleUrl,
                            cfg.dataBundleSha256,
                            cfg.dataBundleVersion
                        )
                    }
                }
                onUpdate(cfg)
            }
    }

    suspend fun dismissOptionalUpdate(versionCode: Int) {
        val prev = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
        userDao.saveAppUpdateState(prev.copy(dismissedVersionCode = versionCode))
    }

    suspend fun publishAppUpdateConfig(
        actor: UserSessionEntity,
        versionName: String,
        versionCode: Int,
        apkUrl: String,
        sha256: String,
        changelog: String,
        updateType: String,
        minSupportedVersionCode: Int,
        isActive: Boolean
    ): Result<AppUpdateConfig> {
        if (!actor.active || actor.role != "super_admin") {
            return Result.failure(IllegalAccessException("نشر تحديثات التطبيق مقتصر على المشرف الرئيسي فقط."))
        }
        val firestore = db ?: return Result.failure(IllegalStateException("قاعدة البيانات السحابية غير مهيأة."))
        if (!isOnline() || auth?.currentUser == null) {
            return Result.failure(IllegalStateException("يجب توفر الاتصال بالإنترنت لنشر التحديث."))
        }

        val cleanVerName = versionName.trim().take(32)
        val cleanUrl = apkUrl.trim().take(1000)
        val cleanHash = sha256.trim().lowercase()
        val cleanType = if (updateType == "mandatory") "mandatory" else "optional"
        val cleanMin = minSupportedVersionCode.coerceIn(1, versionCode.coerceAtLeast(1))

        if (cleanVerName.isEmpty()) return Result.failure(IllegalArgumentException("يرجى إدخال رقم الإصدار."))
        if (versionCode < 1) return Result.failure(IllegalArgumentException("رقم البناء يجب أن يكون >= 1."))
        if (!AppUpdateManager.isValidHttpsUrl(cleanUrl)) {
            return Result.failure(IllegalArgumentException("يجب أن يبدأ رابط APK ببروتوكول https:// الآمن."))
        }
        if (!AppUpdateManager.isValidSha256Hex(cleanHash)) {
            return Result.failure(IllegalArgumentException("بصمة SHA-256 يجب أن تكون 64 محرفاً سداسي عشري."))
        }

        val actorName = actor.displayName.ifBlank { actor.email }.take(120)
        val data = hashMapOf<String, Any>(
            "id" to "app_update",
            "versionName" to cleanVerName,
            "versionCode" to versionCode,
            "apkUrl" to cleanUrl,
            "sha256" to cleanHash,
            "changelog" to changelog.trim().take(4000),
            "releasedAt" to FieldValue.serverTimestamp(),
            "updateType" to cleanType,
            "minSupportedVersionCode" to cleanMin,
            "isActive" to isActive,
            "updatedBy" to actor.uid.take(128),
            "updatedByName" to actorName,
            "updatedAt" to FieldValue.serverTimestamp()
        )

        return try {
            firestore.collection("public_config").document("app_update").set(data).await()
            val saved = AppUpdateConfig(
                versionName = cleanVerName,
                versionCode = versionCode,
                apkUrl = cleanUrl,
                sha256 = cleanHash,
                changelog = changelog.trim().take(4000),
                releasedAt = System.currentTimeMillis(),
                updateType = cleanType,
                minSupportedVersionCode = cleanMin,
                isActive = isActive,
                updatedByName = actorName,
                updatedAt = System.currentTimeMillis()
            )
            val prev = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
            userDao.saveAppUpdateState(
                prev.copy(
                    lastCheckedAt = System.currentTimeMillis(),
                    cachedConfigJson = saved.toJsonString()
                )
            )
            val details = "نشر تحديث التطبيق v$cleanVerName (build $versionCode - ${if (cleanType == "mandatory") "إلزامي" else "اختياري"}) من تطبيق Android"
            writeAuditLogBestEffort(actor, "app_update_publish", "app_update", "v$cleanVerName", details)
            writeAdminAuditLogBestEffort(actor, "app_update_publish", "app_update", "v$cleanVerName", details)
            Result.success(saved)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deactivateAppUpdateConfig(
        actor: UserSessionEntity,
        current: AppUpdateConfig
    ): Result<AppUpdateConfig> {
        if (!actor.active || actor.role != "super_admin") {
            return Result.failure(IllegalAccessException("إيقاف إشعارات التحديث مقتصر على المشرف الرئيسي فقط."))
        }
        val firestore = db ?: return Result.failure(IllegalStateException("قاعدة البيانات السحابية غير مهيأة."))
        if (!isOnline() || auth?.currentUser == null) {
            return Result.failure(IllegalStateException("يجب توفر الاتصال بالإنترنت لإيقاف التحديث."))
        }
        val actorName = actor.displayName.ifBlank { actor.email }.take(120)
        return try {
            firestore.collection("public_config").document("app_update").set(
                hashMapOf<String, Any>(
                    "id" to "app_update",
                    "versionName" to current.versionName,
                    "versionCode" to current.versionCode,
                    "apkUrl" to current.apkUrl,
                    "sha256" to current.sha256,
                    "changelog" to current.changelog,
                    "releasedAt" to Timestamp(Date(if (current.releasedAt > 0) current.releasedAt else System.currentTimeMillis())),
                    "updateType" to current.updateType,
                    "minSupportedVersionCode" to current.minSupportedVersionCode,
                    "isActive" to false,
                    "updatedBy" to actor.uid.take(128),
                    "updatedByName" to actorName,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            val updated = current.copy(isActive = false, updatedByName = actorName, updatedAt = System.currentTimeMillis())
            val prev = userDao.getAppUpdateState() ?: AppUpdateStateEntity()
            userDao.saveAppUpdateState(prev.copy(cachedConfigJson = updated.toJsonString()))
            val details = "إيقاف إشعار تحديث التطبيق v${current.versionName} من تطبيق Android"
            writeAuditLogBestEffort(actor, "app_update_deactivate", "app_update", "v${current.versionName}", details)
            writeAdminAuditLogBestEffort(actor, "app_update_deactivate", "app_update", "v${current.versionName}", details)
            Result.success(updated)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun writeAuditLogBestEffort(
        session: UserSessionEntity,
        action: String,
        targetId: String?,
        targetName: String?,
        details: String
    ) {
        if (!session.active) return
        val firestore = db ?: return
        val currentUser = auth?.currentUser ?: return
        if (!isOnline()) return
        try {
            val logId = "log_${UUID.randomUUID().toString().replace("-", "").take(16)}"
            val data = hashMapOf<String, Any>(
                "id" to logId,
                "action" to action,
                "actorUid" to currentUser.uid,
                "actorName" to session.displayName.ifBlank { "مستخدم" }.take(120),
                "actorEmail" to session.email.ifBlank { currentUser.email ?: "user@local" }.take(254),
                "actorRole" to session.role,
                "details" to details.ifBlank { action }.take(1000),
                "timestamp" to FieldValue.serverTimestamp()
            )
            if (!targetId.isNullOrBlank()) data["targetId"] = targetId.take(128)
            if (!targetName.isNullOrBlank()) data["targetName"] = targetName.take(200)
            firestore.collection("audit_logs").document(logId).set(data).await()
        } catch (e: Exception) {
            Log.d(TAG, "Audit log skipped: ${e.message}")
        }
    }

    suspend fun writeAdminAuditLogBestEffort(
        session: UserSessionEntity,
        action: String,
        targetId: String?,
        targetName: String?,
        details: String
    ) {
        if (!session.active || session.role != "super_admin") return
        val firestore = db ?: return
        val currentUser = auth?.currentUser ?: return
        if (!isOnline()) return
        try {
            val logId = "alog_${UUID.randomUUID().toString().replace("-", "").take(16)}"
            val data = hashMapOf<String, Any>(
                "id" to logId,
                "action" to action,
                "actorUid" to currentUser.uid,
                "actorName" to session.displayName.ifBlank { "المشرف الرئيسي" }.take(120),
                "actorEmail" to session.email.ifBlank { currentUser.email ?: "admin@local" }.take(254),
                "actorRole" to session.role,
                "details" to details.ifBlank { action }.take(1000),
                "timestamp" to FieldValue.serverTimestamp()
            )
            if (!targetId.isNullOrBlank()) data["targetId"] = targetId.take(128)
            if (!targetName.isNullOrBlank()) data["targetName"] = targetName.take(200)
            firestore.collection("admin_audit_logs").document(logId).set(data).await()
        } catch (e: Exception) {
            Log.d(TAG, "Admin audit log skipped: ${e.message}")
        }
    }

    suspend fun clearUserSessionOnly() {
        userDao.clearChangeRequests()
        userDao.clearMutations()
        userDao.clearSession()
        auth?.signOut()
    }

    suspend fun clearAllLocalSensitiveData() {
        bundleDao.clearContacts()
        bundleDao.clearDistricts()
        bundleDao.clearGeoLocations()
        userDao.clearChangeRequests()
        userDao.clearMutations()
        userDao.clearSession()
        auth?.signOut()
    }
}
