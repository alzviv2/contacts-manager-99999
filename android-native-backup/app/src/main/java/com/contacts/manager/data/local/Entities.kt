package com.contacts.manager.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.TypeConverter
import org.json.JSONArray
import org.json.JSONObject

data class CustomFieldItem(
    val label: String,
    val value: String
)

object CustomFieldsHelper {
    private val WHITESPACE = Regex("\\s+")
    private val DIACRITICS = Regex("[\\u064B-\\u065F\\u0670\\u0640]")

    fun normalizeLabelKey(label: String): String {
        return label.trim()
            .replace(DIACRITICS, "")
            .replace('أ', 'ا')
            .replace('إ', 'ا')
            .replace('آ', 'ا')
            .replace('ٱ', 'ا')
            .replace('ى', 'ي')
            .replace('ة', 'ه')
            .replace(WHITESPACE, " ")
            .lowercase()
    }

    fun sanitize(items: List<CustomFieldItem>): List<CustomFieldItem> {
        val seen = HashSet<String>()
        val out = mutableListOf<CustomFieldItem>()
        for (item in items) {
            val cleanLabel = item.label.trim().take(120)
            if (cleanLabel.isEmpty()) continue
            val key = normalizeLabelKey(cleanLabel)
            if (!seen.add(key)) continue
            out.add(CustomFieldItem(cleanLabel, item.value.trim().take(500)))
            if (out.size >= 50) break
        }
        return out
    }

    fun parseJson(raw: String?): List<CustomFieldItem> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<CustomFieldItem>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val lbl = obj.optString("label", "").trim()
                if (lbl.isNotEmpty()) {
                    list.add(CustomFieldItem(lbl.take(120), obj.optString("value", "").trim().take(500)))
                }
            }
            sanitize(list)
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun toJsonString(items: List<CustomFieldItem>): String {
        val cleaned = sanitize(items)
        val arr = JSONArray()
        for (item in cleaned) {
            arr.put(
                JSONObject().apply {
                    put("label", item.label)
                    put("value", item.value)
                }
            )
        }
        return arr.toString()
    }

    fun fromFirestoreList(raw: Any?): List<CustomFieldItem> {
        val list = raw as? List<*> ?: return emptyList()
        val parsed = list.mapNotNull { entry ->
            val m = entry as? Map<*, *> ?: return@mapNotNull null
            val lbl = m["label"]?.toString()?.trim().orEmpty()
            if (lbl.isEmpty()) return@mapNotNull null
            val valStr = m["value"]?.toString()?.trim().orEmpty()
            CustomFieldItem(lbl.take(120), valStr.take(500))
        }
        return sanitize(parsed)
    }

    fun toFirestoreList(items: List<CustomFieldItem>): List<Map<String, String>> {
        return sanitize(items).map { item ->
            mapOf("label" to item.label, "value" to item.value)
        }
    }
}

@Entity(tableName = "contacts")
data class ContactEntity(
    @PrimaryKey val id: String,
    val name: String,
    val batchNumber: String,
    val country: String = "",
    val governorate: String,
    val district: String,
    val subDistrict: String = "",
    val village: String,
    val street: String,
    val block: String = "",
    val email: String = "",
    val whatsapp: String = "",
    val facebook: String = "",
    val instagram: String = "",
    val phones: List<String>,
    val normalizedPhones: List<String>,
    val customFieldsJson: String = "[]",
    val version: Int,
    val createdBy: String,
    val updatedBy: String,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(tableName = "districts")
data class DistrictEntity(
    @PrimaryKey val id: String,
    val country: String = "",
    val governorate: String,
    val name: String,
    val entryType: String = "district",
    val createdBy: String,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(tableName = "geo_locations")
data class GeoLocationEntity(
    @PrimaryKey val id: String,
    val level: String, // "governorate" | "district" | "sub_district" | "village" | "street" | "block"
    val name: String,
    val normalizedName: String,
    val parentId: String,
    val country: String = "",
    val governorateName: String,
    val districtName: String = "",
    val subDistrictName: String = "",
    val villageName: String = "",
    val streetName: String = "",
    val createdBy: String,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(tableName = "change_requests")
data class ChangeRequestEntity(
    @PrimaryKey val id: String,
    val requestType: String, // "create" | "update"
    val targetContactId: String = "",
    val proposedJson: String,
    val previousSummary: String = "",
    val requesterUid: String,
    val requesterName: String,
    val requesterEmail: String,
    val status: String, // "pending" | "approved" | "rejected"
    val reviewNote: String = "",
    val reviewedByName: String = "",
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(tableName = "pending_mutations")
data class PendingMutationEntity(
    @PrimaryKey val id: String,
    val type: String, // "create" | "update" | "district_create" | "geo_upsert"
    val targetId: String,
    val payloadJson: String,
    val baseVersion: Int,
    val createdAt: Long,
    val retryCount: Int
)

@Entity(tableName = "user_session")
data class UserSessionEntity(
    @PrimaryKey val key: String = "current_user",
    val uid: String,
    val email: String,
    val displayName: String,
    val role: String,
    val active: Boolean,
    val cachedAt: Long
)

@Entity(tableName = "app_update_state")
data class AppUpdateStateEntity(
    @PrimaryKey val key: String = "app_update",
    val dismissedVersionCode: Int = 0,
    val lastCheckedAt: Long = 0L,
    val cachedConfigJson: String = "",
    val appliedBundleVersion: Int = 0,
    val bundleUpdatedAt: Long = 0L
)

class Converters {
    @TypeConverter
    fun fromStringList(list: List<String>): String {
        val arr = JSONArray()
        list.forEach { arr.put(it) }
        return arr.toString()
    }

    @TypeConverter
    fun toStringList(raw: String): List<String> {
        if (raw.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            List(arr.length()) { idx -> arr.optString(idx, "") }.filter { it.isNotEmpty() }
        } catch (_: Exception) {
            emptyList()
        }
    }
}
