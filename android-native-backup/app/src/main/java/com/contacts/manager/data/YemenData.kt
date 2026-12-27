package com.contacts.manager.data

import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.DistrictEntity
import com.contacts.manager.data.local.GeoLocationEntity

object YemenData {
    const val DEFAULT_COUNTRY = "اليمن"

    val GOVERNORATES: List<String> = listOf(
        "أمانة العاصمة",
        "صنعاء",
        "عدن",
        "تعز",
        "الحديدة",
        "إب",
        "حضرموت",
        "أبين",
        "البيضاء",
        "لحج",
        "مأرب",
        "شبوة",
        "الجوف",
        "المهرة",
        "المحويت",
        "صعدة",
        "حجة",
        "الضالع",
        "عمران",
        "ذمار",
        "ريمة",
        "سقطرى"
    )

    val PRIMARY_GOVERNORATES: List<String> = GOVERNORATES + listOf("فلسطين", "جيبوتي")

    val DISTRICTS: Map<String, List<String>> = mapOf(
        "أمانة العاصمة" to listOf("صنعاء القديمة", "السبعين", "التحرير", "الصافية", "الوحدة", "معين", "الثورة", "شعوب", "آزال", "بني الحارث"),
        "صنعاء" to listOf("همدان", "بني مطر", "سنحان وبني بهلول", "الحيمة الداخلية", "الحيمة الخارجية", "مناخة", "خولان", "أرحب", "نهم", "بلاد الروس", "بني حشيش", "بني ضبيان", "جحانة", "صعفان", "الطيال", "الحصن"),
        "عدن" to listOf("صيرة", "المعلا", "التواهي", "خور مكسر", "الشيخ عثمان", "المنصورة", "دار سعد", "البريقة"),
        "تعز" to listOf("القاهرة", "المظفر", "صالة", "التعزية", "شرعب السلام", "شرعب الرونة", "جبل حبشي", "مشرعة وحدنان", "صبر الموادم", "المسراخ", "المعافر", "المواسط", "الشمايتين", "حيفان", "ماوية", "مقبنة", "المخا", "ذوباب", "الوازعية", "موزع", "خدير", "الصلو", "سامع"),
        "الحديدة" to listOf("الحوك", "المينا", "الحالي", "باجل", "بيت الفقيه", "زبيد", "الخوخة", "حيس", "الجراحي", "المنصورية", "السخنة", "المراوعة", "الضحي", "الزيدية", "القناوص", "اللحية", "كمران", "الصليف", "المنيرة", "التحيتا", "الدريهمي", "جبل راس", "برع", "الحجيلة", "الزهرة", "المغلاف"),
        "إب" to listOf("المشنة", "الظهار", "ريف إب", "جبلة", "بعدان", "الشعر", "السدة", "النادرة", "يريم", "الرضمة", "السبرة", "ذي السفال", "السياني", "مذيخرة", "العدين", "فرع العدين", "حزم العدين", "القفر", "المخادر", "حبيش"),
        "حضرموت" to listOf("المكلا", "أرياف المكلا", "الشحر", "غيل باوزير", "غيل بن يمين", "الديس الشرقية", "الريدة وقصيعر", "بروم ميفع", "حجر", "يبعث", "الضليعة", "سيئون", "تريم", "شبام", "القطن", "حورة ووادي العين", "حريضة", "دوعن", "العبر", "رخية", "ساه", "ثمود", "رماه", "حجر الصيعر", "قف العوامر", "السوم", "زمخ ومنوخ", "عمد"),
        "أبين" to listOf("زنجبار", "خنفر", "لودر", "مودية", "الوضيع", "المحفد", "أحور", "سرار", "رصد", "سباح", "جيشان"),
        "البيضاء" to listOf("البيضاء", "مدينة البيضاء", "رداع", "مكيراس", "السوادية", "الصومعة", "الطفة", "ذي ناعم", "الزاهر", "مسورة", "العرش", "صباح", "القريشية", "ولد ربيع", "الشرية", "الملاجم", "نعمان", "ناطع", "ردمان", "الرياشية"),
        "لحج" to listOf("الحوطة", "تبن", "ردفان", "حبيل جبر", "حالمين", "المفلحي", "يافع", "يهر", "الحد", "المسيمير", "القبيطة", "طور الباحة", "المضاربة والعارة", "المقاطرة", "الملاح"),
        "مأرب" to listOf("مأرب", "مأرب الوادي", "صرواح", "مجزر", "مدغل الجدعان", "رغوان", "حريب", "حريب القراميش", "الجوبة", "رحبة", "ماهلية", "جبل مراد", "العبدية", "بدبدة"),
        "شبوة" to listOf("عتق", "بيحان", "عسيلان", "عين", "مرخة السفلى", "مرخة العليا", "نصاب", "حطيب", "الصعيد", "جردان", "عرماء", "دهر", "الطلح", "الروضة", "ميفعة", "حبان", "رضوم"),
        "الجوف" to listOf("الحزم", "المطمة", "الغيل", "المصلوب", "الزاهر", "الحميدات", "برط العنان", "رجوزة", "خراب المراشي", "خب والشعف", "المتون", "الخلق"),
        "المهرة" to listOf("الغيضة", "حوف", "حصوين", "قشن", "سيحوت", "المسيلة", "شحن", "حات", "منعر"),
        "المحويت" to listOf("المحويت", "مدينة المحويت", "شبام كوكبان", "الطويلة", "الرجم", "الخبت", "حفاش", "ملحان", "بني سعد"),
        "صعدة" to listOf("صعدة", "سحار", "مجز", "باقم", "قطابر", "منبه", "رازح", "غمر", "شداء", "الظاهر", "حيدان", "ساقين", "الصفراء", "كتاف والبقع", "الحشوة"),
        "حجة" to listOf("حجة", "مدينة حجة", "مبين", "الشغادرة", "نجرة", "بني العوام", "كحلان عفار", "كحلان الشرف", "قفل شمر", "أفلح اليمن", "أفلح الشام", "المحابشة", "المفتاح", "الشاهل", "كعيدنة", "خيران المحرق", "أسلم", "عبس", "حرض", "ميدي", "حيران", "بكيل المير", "مستباء", "كشر", "وشحة", "قارة", "الجميمة", "بني قيس", "الطور", "وضرة", "المغربة"),
        "الضالع" to listOf("الضالع", "قعطبة", "الحصين", "جحاف", "الأزارق", "الشعيب", "دمت", "جبن", "الحشاء"),
        "عمران" to listOf("عمران", "ريدة", "خمر", "حوث", "ثلاء", "عيال سريح", "جبل عيال يزيد", "خارف", "ذيبين", "بني صريم", "شهارة", "القفلة", "السودة", "ظليمة حبور", "العشة", "المدان", "صوير", "مسور", "حرف سفيان", "السود"),
        "ذمار" to listOf("ذمار", "الحداء", "جهران", "عنس", "مغرب عنس", "عتمة", "وصاب العالي", "وصاب السافل", "ضوران آنس", "المنار", "جبل الشرق", "ميفعة عنس"),
        "ريمة" to listOf("الجبين", "كسمة", "السلفية", "الجعفرية", "بلاد الطعام", "مزهر"),
        "سقطرى" to listOf("حديبو", "قلنسية وعبد الكوري")
    )

    val EXCEPTION_GOVERNORATES: List<String> = listOf("فلسطين", "جيبوتي")

    val SPECIAL_GOVERNORATE_DIVISIONS: Map<String, List<String>> = mapOf(
        "فلسطين" to listOf("الخليل", "رام الله", "القدس"),
        "جيبوتي" to listOf("العاصمة")
    )

    val ARABIC_ALPHA_BAR: List<String> = listOf(
        "أ", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص",
        "ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي"
    )

    val ENGLISH_ALPHA_BAR: List<String> = ('A'..'Z').map { it.toString() }

    fun toAsciiDigits(input: String): String {
        val sb = StringBuilder(input.length)
        for (ch in input) {
            when (ch) {
                in '٠'..'٩' -> sb.append(('0'.code + (ch.code - '٠'.code)).toChar())
                in '۰'..'۹' -> sb.append(('0'.code + (ch.code - '۰'.code)).toChar())
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun normalizeArabic(input: String): String {
        return toAsciiDigits(input)
            .trim()
            .replace(Regex("[\\u064B-\\u065F\\u0670\\u0640]"), "")
            .replace('أ', 'ا')
            .replace('إ', 'ا')
            .replace('آ', 'ا')
            .replace('ٱ', 'ا')
            .replace('ى', 'ي')
            .replace('ة', 'ه')
            .replace(Regex("\\s+"), " ")
            .lowercase()
    }

    fun isAmanatCapital(governorate: String): Boolean {
        val norm = normalizeArabic(governorate)
        return norm == normalizeArabic("أمانة العاصمة") || norm == "امانه العاصمه"
    }

    private fun <T> findByNormalizedKey(map: Map<String, T>, key: String): T? {
        val normKey = normalizeArabic(key)
        if (normKey.isEmpty()) return null
        return map.entries.firstOrNull { normalizeArabic(it.key) == normKey }?.value
    }

    private val NOISE_ADDRESS_WORDS = setOf(
        "لا يوجد", "لايوجد", "غير محدد", "غير محدده", "غير معروف", "غير معروفه",
        "بدون", "لا شيء", "لاشيء", "فارغ", "العنوان", "عنوان", "الموقع",
        "سكن", "مجهول", "نفسه", "كذا", "test", "none", "null", "n/a", "na"
    )

    fun isNoiseAddressToken(raw: String): Boolean {
        val norm = normalizeArabic(raw)
        if (norm.isEmpty()) return true
        if (norm in NOISE_ADDRESS_WORDS) return true
        if (Regex("^[\\d\\s+\\-/.()*#]+$").matches(norm)) return true
        if (norm.length <= 1) return true
        return false
    }

    fun cleanAddressSegment(raw: String): String {
        val trimmed = toAsciiDigits(raw)
            .replace(Regex("[\\u200E\\u200F\\u202A-\\u202E]"), "")
            .replace(Regex("\\s+"), " ")
            .trim()
        return if (isNoiseAddressToken(trimmed)) "" else trimmed
    }

    fun getSelectableGovernorates(
        customEntries: List<DistrictEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList(),
        geoNodes: List<GeoLocationEntity> = emptyList()
    ): List<String> {
        val allowedKeys = PRIMARY_GOVERNORATES.map { normalizeArabic(it) }.toSet()
        val deduped = linkedMapOf<String, String>()
        for (g in PRIMARY_GOVERNORATES) {
            deduped[normalizeArabic(g)] = g
        }
        val candidates = buildList {
            customEntries
                .filter { it.entryType == "governorate" || it.governorate.trim().isNotEmpty() }
                .forEach { add((if (it.entryType == "governorate") it.name else it.governorate).trim()) }
            geoNodes
                .filter { it.level == "governorate" || it.governorateName.trim().isNotEmpty() }
                .forEach { add((if (it.level == "governorate") it.name else it.governorateName).trim()) }
            contacts.forEach { add(it.governorate.trim()) }
        }
        for (c in candidates) {
            if (c.isEmpty() || isNoiseAddressToken(c)) continue
            val norm = normalizeArabic(c)
            if (norm in allowedKeys && norm !in deduped) {
                deduped[norm] = c
            }
        }
        return deduped.values.toList()
    }

    fun getDistrictsForLocation(
        _country: String,
        governorate: String,
        customEntries: List<DistrictEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList(),
        geoNodes: List<GeoLocationEntity> = emptyList()
    ): List<String> {
        val cleanGov = governorate.trim()
        if (cleanGov.isEmpty()) return emptyList()
        val normGov = normalizeArabic(cleanGov)

        val specialDivs = findByNormalizedKey(SPECIAL_GOVERNORATE_DIVISIONS, cleanGov)
        if (specialDivs != null) {
            return specialDivs
        }

        val builtIn = findByNormalizedKey(DISTRICTS, cleanGov) ?: emptyList()

        val fromGeo = geoNodes.filter { n ->
            n.level == "district" && normalizeArabic(n.governorateName) == normGov
        }.map { it.name.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        val custom = customEntries.filter { d ->
            d.entryType != "governorate" && normalizeArabic(d.governorate) == normGov
        }.map { it.name.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        val fromContacts = contacts.filter { c ->
            normalizeArabic(c.governorate) == normGov
        }.map { it.district.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        return (builtIn + fromGeo + custom + fromContacts).distinct()
    }

    fun getSubDistrictsForLocation(
        _country: String,
        governorate: String,
        district: String,
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): List<String> {
        val cleanGov = governorate.trim()
        val cleanDist = district.trim()
        if (cleanGov.isEmpty() || cleanDist.isEmpty() || isAmanatCapital(cleanGov)) return emptyList()

        val normGov = normalizeArabic(cleanGov)
        val normDist = normalizeArabic(cleanDist)

        val fromGeo = geoNodes.filter { n ->
            n.level == "sub_district" &&
                normalizeArabic(n.governorateName) == normGov &&
                normalizeArabic(n.districtName) == normDist
        }.map { it.name.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        val fromContacts = contacts.filter { c ->
            normalizeArabic(c.governorate) == normGov &&
                normalizeArabic(c.district) == normDist &&
                c.subDistrict.trim().isNotEmpty()
        }.map { it.subDistrict.trim() }.filter { !isNoiseAddressToken(it) }

        return (fromGeo + fromContacts).distinct()
    }

    fun getVillagesForLocation(
        _country: String,
        governorate: String,
        district: String,
        subDistrict: String = "",
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): List<String> {
        val cleanGov = governorate.trim()
        if (cleanGov.isEmpty()) return emptyList()
        val normGov = normalizeArabic(cleanGov)
        val normDist = normalizeArabic(district)
        val normSub = if (isAmanatCapital(cleanGov)) "" else normalizeArabic(subDistrict)

        val fromGeo = geoNodes.filter { n ->
            if (n.level != "village") return@filter false
            if (normalizeArabic(n.governorateName) != normGov) return@filter false
            if (normDist.isNotEmpty() && normalizeArabic(n.districtName) != normDist) return@filter false
            if (normSub.isNotEmpty() && normalizeArabic(n.subDistrictName) != normSub) return@filter false
            true
        }.map { it.name.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        val fromContacts = contacts.filter { c ->
            if (normalizeArabic(c.governorate) != normGov) return@filter false
            if (normDist.isNotEmpty() && normalizeArabic(c.district) != normDist) return@filter false
            if (normSub.isNotEmpty() && normalizeArabic(c.subDistrict) != normSub) return@filter false
            c.village.trim().isNotEmpty()
        }.map { it.village.trim() }.filter { !isNoiseAddressToken(it) }

        return (fromGeo + fromContacts).distinct()
    }

    fun getStreetsForLocation(
        _country: String,
        governorate: String,
        district: String,
        subDistrict: String = "",
        village: String = "",
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): List<String> {
        val cleanGov = governorate.trim()
        if (cleanGov.isEmpty() || !isAmanatCapital(cleanGov)) return emptyList()
        val normGov = normalizeArabic(cleanGov)
        val normDist = normalizeArabic(district)
        val normVil = normalizeArabic(village)

        val fromGeo = geoNodes.filter { n ->
            if (n.level != "street") return@filter false
            if (normalizeArabic(n.governorateName) != normGov) return@filter false
            if (normDist.isNotEmpty() && normalizeArabic(n.districtName) != normDist) return@filter false
            if (normVil.isNotEmpty() && normalizeArabic(n.villageName) != normVil) return@filter false
            true
        }.map { it.name.trim() }.filter { it.isNotEmpty() && !isNoiseAddressToken(it) }

        val fromContacts = contacts.filter { c ->
            if (normalizeArabic(c.governorate) != normGov) return@filter false
            if (normDist.isNotEmpty() && normalizeArabic(c.district) != normDist) return@filter false
            if (normVil.isNotEmpty() && normalizeArabic(c.village) != normVil) return@filter false
            c.street.trim().isNotEmpty()
        }.map { it.street.trim() }.filter { !isNoiseAddressToken(it) }

        return (fromGeo + fromContacts).distinct()
    }

    @Suppress("UNUSED_PARAMETER")
    fun getBlocksForLocation(
        _country: String,
        governorate: String,
        district: String,
        subDistrict: String = "",
        village: String = "",
        street: String = "",
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): List<String> = emptyList()

    fun isDistrictValidForLocation(
        country: String,
        governorate: String,
        district: String,
        customEntries: List<DistrictEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList(),
        geoNodes: List<GeoLocationEntity> = emptyList()
    ): Boolean {
        val cleanDist = district.trim()
        if (cleanDist.isEmpty()) return true
        val validList = getDistrictsForLocation(country, governorate, customEntries, contacts, geoNodes)
        val normDist = normalizeArabic(cleanDist)
        return validList.any { normalizeArabic(it) == normDist }
    }

    fun isSubDistrictValidForLocation(
        country: String,
        governorate: String,
        district: String,
        subDistrict: String,
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): Boolean {
        val cleanSub = subDistrict.trim()
        if (cleanSub.isEmpty()) return true
        if (district.trim().isEmpty()) return false
        val valid = getSubDistrictsForLocation(country, governorate, district, geoNodes, contacts)
        val normSub = normalizeArabic(cleanSub)
        return valid.any { normalizeArabic(it) == normSub }
    }

    fun isVillageValidForLocation(
        country: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        geoNodes: List<GeoLocationEntity> = emptyList(),
        contacts: List<ContactEntity> = emptyList()
    ): Boolean {
        val cleanVil = village.trim()
        if (cleanVil.isEmpty()) return true
        if (governorate.trim().isEmpty()) return false
        val valid = getVillagesForLocation(country, governorate, district, subDistrict, geoNodes, contacts)
        val normVil = normalizeArabic(cleanVil)
        return valid.any { normalizeArabic(it) == normVil }
    }

    private fun fnv1aDualHex(input: String): String {
        var h1 = 0x811c9dc5u
        var h2 = 0x01000193u
        for (i in input.indices) {
            val c = input[i].code.toUInt()
            h1 = h1 xor c
            h1 *= 0x01000193u
            h2 = h2 xor ((c + i.toUInt()) and 0xffffu)
            h2 *= 0x85ebca6bu
        }
        return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
    }

    fun buildGeoNodeId(
        level: String,
        country: String,
        parentId: String,
        normalizedName: String
    ): String {
        val prefix = when (level) {
            "governorate" -> "gov"
            "district" -> "dist"
            "sub_district" -> "sub"
            "village" -> "vil"
            "street" -> "str"
            else -> "blk"
        }
        val key = "$level|${normalizeArabic(country)}|$parentId|${normalizeArabic(normalizedName)}"
        return "${prefix}_${fnv1aDualHex(key)}"
    }

    fun buildSingleHierarchyNodes(
        country: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        street: String = "",
        block: String = "",
        creatorUid: String
    ): List<GeoLocationEntity> {
        val now = System.currentTimeMillis()
        val effectiveCountry = cleanAddressSegment(country).ifEmpty { DEFAULT_COUNTRY }.take(100)
        val cleanGov = cleanAddressSegment(governorate)
            .replace(Regex("^(?:محافظة|محافظه)\\s+"), "")
            .trim()
            .take(100)
        if (cleanGov.isEmpty()) return emptyList()

        val govNorm = normalizeArabic(cleanGov).take(120)
        val govId = buildGeoNodeId("governorate", effectiveCountry, "", govNorm)
        val list = mutableListOf(
            GeoLocationEntity(
                id = govId,
                level = "governorate",
                name = cleanGov,
                normalizedName = govNorm,
                parentId = "",
                country = effectiveCountry,
                governorateName = cleanGov,
                createdBy = creatorUid,
                createdAt = now,
                updatedAt = now
            )
        )

        val cleanDist = cleanAddressSegment(district)
            .replace(Regex("^(?:مديرية|مديريه)\\s+"), "")
            .trim()
            .take(120)
        var distId = ""
        if (cleanDist.isNotEmpty()) {
            val distNorm = normalizeArabic(cleanDist).take(120)
            distId = buildGeoNodeId("district", effectiveCountry, govId, distNorm)
            list.add(
                GeoLocationEntity(
                    id = distId,
                    level = "district",
                    name = cleanDist,
                    normalizedName = distNorm,
                    parentId = govId,
                    country = effectiveCountry,
                    governorateName = cleanGov,
                    districtName = cleanDist,
                    createdBy = creatorUid,
                    createdAt = now,
                    updatedAt = now
                )
            )
        }

        val amanat = isAmanatCapital(cleanGov)
        val cleanSub = if (amanat) {
            ""
        } else {
            cleanAddressSegment(subDistrict)
                .replace(Regex("^(?:عزلة|عزله|مخلاف)\\s+"), "")
                .trim()
                .take(120)
        }
        var subId = ""
        if (!amanat && cleanSub.isNotEmpty() && distId.isNotEmpty()) {
            val subNorm = normalizeArabic(cleanSub).take(120)
            subId = buildGeoNodeId("sub_district", effectiveCountry, distId, subNorm)
            list.add(
                GeoLocationEntity(
                    id = subId,
                    level = "sub_district",
                    name = cleanSub,
                    normalizedName = subNorm,
                    parentId = distId,
                    country = effectiveCountry,
                    governorateName = cleanGov,
                    districtName = cleanDist,
                    subDistrictName = cleanSub,
                    createdBy = creatorUid,
                    createdAt = now,
                    updatedAt = now
                )
            )
        }

        val cleanVil = cleanAddressSegment(village)
            .replace(Regex("^(?:قرية|قريه|محلة|محله)\\s+"), "")
            .trim()
            .take(120)
        var vilId = ""
        val vilParent = subId.ifEmpty { distId }
        if (cleanVil.isNotEmpty() && vilParent.isNotEmpty()) {
            val vilNorm = normalizeArabic(cleanVil).take(120)
            vilId = buildGeoNodeId("village", effectiveCountry, vilParent, vilNorm)
            list.add(
                GeoLocationEntity(
                    id = vilId,
                    level = "village",
                    name = cleanVil,
                    normalizedName = vilNorm,
                    parentId = vilParent,
                    country = effectiveCountry,
                    governorateName = cleanGov,
                    districtName = cleanDist,
                    subDistrictName = cleanSub,
                    villageName = cleanVil,
                    createdBy = creatorUid,
                    createdAt = now,
                    updatedAt = now
                )
            )
        }

        val cleanStr = if (amanat) {
            cleanAddressSegment(street)
                .replace(Regex("^(?:شارع|خط|طريق)\\s+"), "")
                .trim()
                .take(200)
        } else ""
        val strParent = vilId.ifEmpty { distId }.ifEmpty { govId }
        if (amanat && cleanStr.isNotEmpty() && strParent.isNotEmpty()) {
            val strNorm = normalizeArabic(cleanStr).take(120)
            val strId = buildGeoNodeId("street", effectiveCountry, strParent, strNorm)
            list.add(
                GeoLocationEntity(
                    id = strId,
                    level = "street",
                    name = cleanStr,
                    normalizedName = strNorm,
                    parentId = strParent,
                    country = effectiveCountry,
                    governorateName = cleanGov,
                    districtName = cleanDist,
                    subDistrictName = "",
                    villageName = cleanVil,
                    streetName = cleanStr,
                    createdBy = creatorUid,
                    createdAt = now,
                    updatedAt = now
                )
            )
        }

        @Suppress("UNUSED_VARIABLE")
        val unusedBlock = block

        return list
    }

    fun getIndexLetter(name: String): String {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return "#"
        val ch = trimmed[0]
        return when {
            ch in listOf('ا', 'أ', 'إ', 'آ', 'ٱ') -> "أ"
            ch == 'ة' -> "ه"
            ch in listOf('ى', 'ئ') -> "ي"
            ch == 'ؤ' -> "و"
            ch.toString() in ARABIC_ALPHA_BAR -> ch.toString()
            ch in 'a'..'z' || ch in 'A'..'Z' -> ch.uppercaseChar().toString()
            else -> "#"
        }
    }

    fun normalizePhone(raw: String): String {
        val ascii = toAsciiDigits(raw).trim()
        if (ascii.isEmpty()) return ""
        val hasPlus = ascii.startsWith("+")
        var digits = ascii.filter { it.isDigit() }
        if (digits.isEmpty()) return ""
        if (digits.startsWith("00")) digits = digits.drop(2)
        if (digits.startsWith("967") && digits.length >= 11) digits = digits.drop(3)
        if (!hasPlus && digits.startsWith("0") && digits.length == 10 && digits[1] == '7') {
            digits = digits.drop(1)
        }
        if (digits.startsWith("07") && digits.length == 10) digits = digits.drop(1)
        return digits
    }
}
