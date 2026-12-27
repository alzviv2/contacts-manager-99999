package com.contacts.manager.data

import com.contacts.manager.data.local.ContactEntity
import java.text.Collator
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

enum class SmartSortOrder(val labelAr: String) {
    ASC("ترتيب أبجدي (أ ← ي)"),
    DESC("ترتيب أبجدي (ي ← أ)"),
    RECENT("الأحدث إضافة وتعديلاً")
}

data class SmartSearchFilters(
    val filterBatch: String = "",
    val filterGovernorate: String = "",
    val filterDistrict: String = "",
    val filterSubDistrict: String = ""
)

data class SearchIndexedContact(
    val contact: ContactEntity,
    val nameBase: String,
    val nameRelaxed: String,
    val nameSpaceless: String,
    val nameWordsBase: List<String>,
    val nameWordsRelaxed: List<String>,
    val nameSearchTokens: List<String>,
    val batchNorm: String,
    val govRelaxed: String,
    val distRelaxed: String,
    val subDistRelaxed: String,
    val geoFieldsBase: List<String>,
    val geoFieldsRelaxed: List<String>,
    val compoundAddressRelaxed: String,
    val addressWordsRelaxed: List<String>,
    val phoneForms: List<String>,
    val tsRecent: Long
)

private enum class TokenKind {
    EXACT_NAME_WORD,
    PREFIX_NAME_WORD,
    SUBSTR_NAME,
    EXACT_PHONE,
    PREFIX_PHONE,
    SUBSTR_PHONE,
    EXACT_BATCH,
    EXACT_GEO_WORD,
    PREFIX_GEO_WORD,
    SUBSTR_GEO,
    FUZZY
}

private data class TokenMatchResult(
    val kind: TokenKind,
    val edits: Int,
    val inName: Boolean,
    val inGeo: Boolean
)

private data class ParsedToken(
    val raw: String,
    val relaxed: String,
    val strippedAl: String,
    val isNumeric: Boolean
)

private data class ParsedQuery(
    val rawTrimmed: String,
    val qBase: String,
    val qRelaxed: String,
    val qSpaceless: String,
    val isPureNumericPhone: Boolean,
    val tokens: List<ParsedToken>
)

object SmartContactSearch {
    private val ARABIC_DIACRITICS_REGEX = Regex("[\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]")
    private val INVISIBLE_MARKS_REGEX = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]")
    private val SEPARATOR_CHARS_REGEX = Regex("[/\\\\,،.\\-_()\\[\\]:;\"'«»]+")
    private val WHITESPACE_REGEX = Regex("\\s+")
    private val COMPOUND_ABD_REGEX = Regex("(^|\\s)عبد\\s+(ال\\S+|الله|ربه)(?=\\s|$)")
    private val COMPOUND_ABU_REGEX = Regex("(^|\\s)ابو\\s+(\\S+)(?=\\s|$)")
    private val COMPOUND_DHU_REGEX = Regex("(^|\\s)ذو\\s+(يزن)(?=\\s|$)")
    private val TOKEN_ABD_SPLIT_REGEX = Regex("^عبد(ال.+|الله|ربه)$")
    private val TOKEN_ABU_SPLIT_REGEX = Regex("^ابو(.{2,})$")
    private val NUMERIC_OR_PHONE_REGEX = Regex("^[\\d\\s+\\-().\\u200E\\u200F]+$")

    private val arabicCollator: Collator = Collator.getInstance(Locale("ar")).apply {
        strength = Collator.PRIMARY
    }

    fun normalizeSearchBase(input: String): String {
        if (input.isEmpty()) return ""
        return YemenData.toAsciiDigits(input)
            .replace(INVISIBLE_MARKS_REGEX, "")
            .replace(ARABIC_DIACRITICS_REGEX, "")
            .replace('أ', 'ا')
            .replace('إ', 'ا')
            .replace('آ', 'ا')
            .replace('ٱ', 'ا')
            .replace('ى', 'ي')
            .replace('ة', 'ه')
            .replace('ؤ', 'و')
            .replace('ئ', 'ي')
            .replace(SEPARATOR_CHARS_REGEX, " ")
            .replace(WHITESPACE_REGEX, " ")
            .trim()
            .lowercase()
    }

    fun normalizeCompoundArabicSpacing(text: String): String {
        if (text.isEmpty()) return ""
        return text
            .replace(COMPOUND_ABD_REGEX, "$1عبد$2")
            .replace(COMPOUND_ABU_REGEX, "$1ابو$2")
            .replace(COMPOUND_DHU_REGEX, "$1ذو$2")
            .replace(WHITESPACE_REGEX, " ")
            .trim()
    }

    fun normalizeSearchRelaxed(input: String): String {
        val base = normalizeSearchBase(input)
        if (base.isEmpty()) return ""
        val noHamza = base.replace("\u0621", "")
        return normalizeCompoundArabicSpacing(noHamza)
    }

    fun stripDefiniteAl(token: String): String {
        return if (token.length >= 4 && token.startsWith("ال")) token.substring(2) else token
    }

    private fun expandCompoundToken(token: String): List<String> {
        val out = mutableListOf(token)
        val abdMatch = TOKEN_ABD_SPLIT_REGEX.matchEntire(token)
        if (abdMatch != null) {
            out.add("عبد")
            out.add(abdMatch.groupValues[1])
        }
        val abuMatch = TOKEN_ABU_SPLIT_REGEX.matchEntire(token)
        if (abuMatch != null) {
            out.add("ابو")
            out.add(abuMatch.groupValues[1])
        }
        val alStripped = stripDefiniteAl(token)
        if (alStripped != token) {
            out.add(alStripped)
        }
        return out
    }

    private fun tokenize(text: String): List<String> {
        if (text.isEmpty()) return emptyList()
        return text.split(' ').filter { it.isNotEmpty() }
    }

    private fun buildStoredPhoneDigitForms(rawPhones: List<String>): List<String> {
        val forms = linkedSetOf<String>()
        for (raw in rawPhones) {
            val ascii = YemenData.toAsciiDigits(raw)
                .replace(INVISIBLE_MARKS_REGEX, "")
                .trim()
            if (ascii.isEmpty()) continue
            val digits = ascii.filter { it.isDigit() }
            if (digits.isEmpty()) continue
            forms.add(digits)

            var stripped00 = digits
            if (stripped00.startsWith("00")) {
                stripped00 = stripped00.substring(2)
                if (stripped00.isNotEmpty()) forms.add(stripped00)
            }

            if (stripped00.startsWith("967") && stripped00.length >= 10) {
                val local = stripped00.substring(3)
                if (local.isNotEmpty()) {
                    forms.add(local)
                    if (!local.startsWith("0") && local.length == 9) {
                        forms.add("0$local")
                    }
                }
            } else if (stripped00.startsWith("0") && stripped00.length >= 9) {
                val withoutZero = stripped00.substring(1)
                if (withoutZero.isNotEmpty()) {
                    forms.add(withoutZero)
                    if (withoutZero.length == 9 && withoutZero.startsWith("7")) {
                        forms.add("967$withoutZero")
                    }
                }
            } else if (stripped00.length == 9 && stripped00.startsWith("7")) {
                forms.add("0$stripped00")
                forms.add("967$stripped00")
            }
        }
        return forms.toList()
    }

    private fun buildQueryPhoneDigitForms(digits: String): List<String> {
        if (digits.isEmpty()) return emptyList()
        val forms = linkedSetOf(digits)
        var working = digits
        if (working.startsWith("00")) {
            working = working.substring(2)
            if (working.isNotEmpty()) forms.add(working)
        }
        if (working.startsWith("967") && working.length >= 5) {
            val local = working.substring(3)
            if (local.isNotEmpty()) {
                forms.add(local)
                if (local.startsWith("7")) forms.add("0$local")
            }
        }
        if (working.startsWith("0") && working.length >= 3) {
            val withoutZero = working.substring(1)
            if (withoutZero.isNotEmpty()) forms.add(withoutZero)
        }
        return forms.toList()
    }

    fun boundedDamerauDistance(a: String, b: String, maxDist: Int): Int {
        val lenA = a.length
        val lenB = b.length
        if (abs(lenA - lenB) > maxDist) return maxDist + 1
        if (a == b) return 0
        if (lenA == 0) return if (lenB <= maxDist) lenB else maxDist + 1
        if (lenB == 0) return if (lenA <= maxDist) lenA else maxDist + 1

        var missing = 0
        for (i in 0 until lenA) {
            if (b.indexOf(a[i]) == -1) {
                missing++
                if (missing > maxDist) return maxDist + 1
            }
        }

        val dp = Array(lenA + 1) { IntArray(lenB + 1) }
        for (i in 0..lenA) dp[i][0] = i
        for (j in 0..lenB) dp[0][j] = j

        for (i in 1..lenA) {
            var rowMin = maxDist + 1
            val chA = a[i - 1]
            for (j in 1..lenB) {
                val chB = b[j - 1]
                val cost = if (chA == chB) 0 else 1
                var value = min(
                    min(dp[i - 1][j] + 1, dp[i][j - 1] + 1),
                    dp[i - 1][j - 1] + cost
                )
                if (i > 1 && j > 1 && chA == b[j - 2] && a[i - 2] == chB) {
                    value = min(value, dp[i - 2][j - 2] + 1)
                }
                dp[i][j] = value
                if (value < rowMin) rowMin = value
            }
            if (rowMin > maxDist) return maxDist + 1
        }
        return dp[lenA][lenB]
    }

    private fun allowedTypoDistance(qTok: String, targetTok: String): Int {
        val maxLen = max(qTok.length, targetTok.length)
        if (maxLen <= 3) return 0
        if (maxLen == 4) {
            if (qTok.first() != targetTok.first() && qTok.last() != targetTok.last()) {
                return 0
            }
            return 1
        }
        if (maxLen <= 6) return 1
        return 2
    }

    fun buildIndexedContact(contact: ContactEntity): SearchIndexedContact {
        val nameBase = normalizeSearchBase(contact.name)
        val nameRelaxed = normalizeSearchRelaxed(contact.name)
        val nameWordsBase = tokenize(nameBase)
        val nameWordsRelaxed = tokenize(nameRelaxed)

        val nameTokenSet = linkedSetOf<String>()
        for (w in nameWordsBase) {
            nameTokenSet.add(w)
            val noHamza = w.replace("\u0621", "")
            if (noHamza.isNotEmpty()) nameTokenSet.add(noHamza)
        }
        for (w in nameWordsRelaxed) {
            nameTokenSet.addAll(expandCompoundToken(w))
        }

        val govBase = normalizeSearchBase(contact.governorate)
        val govRelaxed = normalizeSearchRelaxed(contact.governorate)
        val distBase = normalizeSearchBase(contact.district)
        val distRelaxed = normalizeSearchRelaxed(contact.district)
        val subDistBase = normalizeSearchBase(contact.subDistrict)
        val subDistRelaxed = normalizeSearchRelaxed(contact.subDistrict)
        val villageBase = normalizeSearchBase(contact.village)
        val villageRelaxed = normalizeSearchRelaxed(contact.village)
        val streetBase = normalizeSearchBase(contact.street)
        val streetRelaxed = normalizeSearchRelaxed(contact.street)
        val blockBase = normalizeSearchBase(contact.block)
        val blockRelaxed = normalizeSearchRelaxed(contact.block)
        val batchNorm = normalizeSearchBase(contact.batchNumber)

        val geoFieldsBase = listOf(
            govBase, distBase, subDistBase, villageBase, streetBase, blockBase
        ).filter { it.isNotEmpty() }

        val geoFieldsRelaxed = listOf(
            govRelaxed, distRelaxed, subDistRelaxed, villageRelaxed, streetRelaxed, blockRelaxed
        ).filter { it.isNotEmpty() }

        val customFields = com.contacts.manager.data.local.CustomFieldsHelper.parseJson(contact.customFieldsJson)
        val customFieldsRelaxed = customFields.flatMap { cf ->
            listOf(normalizeSearchRelaxed(cf.label), normalizeSearchRelaxed(cf.value))
        }.filter { it.isNotEmpty() }

        val compoundPartsRelaxed = buildList {
            val cRelaxed = normalizeSearchRelaxed(contact.country)
            if (cRelaxed.isNotEmpty()) add(cRelaxed)
            addAll(geoFieldsRelaxed)
            addAll(customFieldsRelaxed)
        }
        val compoundAddressRelaxed = compoundPartsRelaxed.joinToString(" ")

        val addrTokenSet = linkedSetOf<String>()
        for (part in geoFieldsRelaxed) {
            for (w in tokenize(part)) {
                addrTokenSet.addAll(expandCompoundToken(w))
            }
        }
        for (cfPart in customFieldsRelaxed) {
            for (w in tokenize(cfPart)) {
                addrTokenSet.addAll(expandCompoundToken(w))
            }
        }
        if (contact.email.isNotBlank()) {
            addrTokenSet.addAll(tokenize(normalizeSearchBase(contact.email)))
        }

        val phoneInputs = buildList {
            addAll(contact.phones)
            addAll(contact.normalizedPhones)
            if (contact.whatsapp.isNotBlank()) add(contact.whatsapp)
        }

        return SearchIndexedContact(
            contact = contact,
            nameBase = nameBase,
            nameRelaxed = nameRelaxed,
            nameSpaceless = nameRelaxed.replace(" ", ""),
            nameWordsBase = nameWordsBase,
            nameWordsRelaxed = nameWordsRelaxed,
            nameSearchTokens = nameTokenSet.toList(),
            batchNorm = batchNorm,
            govRelaxed = govRelaxed,
            distRelaxed = distRelaxed,
            subDistRelaxed = subDistRelaxed,
            geoFieldsBase = geoFieldsBase,
            geoFieldsRelaxed = geoFieldsRelaxed,
            compoundAddressRelaxed = compoundAddressRelaxed,
            addressWordsRelaxed = addrTokenSet.toList(),
            phoneForms = buildStoredPhoneDigitForms(phoneInputs),
            tsRecent = max(contact.updatedAt, contact.createdAt)
        )
    }

    fun buildIndex(contacts: List<ContactEntity>): List<SearchIndexedContact> {
        val seen = HashSet<String>(contacts.size)
        val out = ArrayList<SearchIndexedContact>(contacts.size)
        for (c in contacts) {
            if (c.id.isNotEmpty() && seen.add(c.id)) {
                out.add(buildIndexedContact(c))
            }
        }
        return out
    }

    private fun matchNumericToken(
        rawNumeric: String,
        entry: SearchIndexedContact,
        isSingleTokenQuery: Boolean
    ): TokenMatchResult? {
        val digits = YemenData.toAsciiDigits(rawNumeric).filter { it.isDigit() }
        if (digits.isEmpty()) return null
        val qForms = buildQueryPhoneDigitForms(digits)

        val batchExact = entry.batchNorm == digits
        val phoneExact = entry.phoneForms.any { pf -> qForms.any { qf -> pf == qf } }
        if (phoneExact) {
            return TokenMatchResult(TokenKind.EXACT_PHONE, 0, inName = false, inGeo = false)
        }
        if (batchExact) {
            return TokenMatchResult(TokenKind.EXACT_BATCH, 0, inName = false, inGeo = false)
        }

        val phonePrefix = digits.length >= 2 &&
            entry.phoneForms.any { pf -> qForms.any { qf -> qf.length >= 2 && pf.startsWith(qf) } }
        if (phonePrefix) {
            return TokenMatchResult(TokenKind.PREFIX_PHONE, 0, inName = false, inGeo = false)
        }

        val phoneSubstr = digits.length >= 3 &&
            entry.phoneForms.any { pf -> qForms.any { qf -> qf.length >= 3 && pf.contains(qf) } }
        if (phoneSubstr) {
            return TokenMatchResult(TokenKind.SUBSTR_PHONE, 0, inName = false, inGeo = false)
        }

        if ((digits.length >= 2 || !isSingleTokenQuery) && entry.addressWordsRelaxed.any { it == digits }) {
            return TokenMatchResult(TokenKind.EXACT_GEO_WORD, 0, inName = false, inGeo = true)
        }

        if (!isSingleTokenQuery && entry.batchNorm.startsWith(digits) && digits.length >= 2) {
            return TokenMatchResult(TokenKind.EXACT_BATCH, 0, inName = false, inGeo = false)
        }

        return null
    }

    private fun matchTextToken(
        qTokRelaxed: String,
        qTokStrippedAl: String,
        entry: SearchIndexedContact
    ): TokenMatchResult? {
        if (qTokRelaxed.isEmpty()) return null
        val isSingleChar = qTokRelaxed.length == 1

        if (entry.nameWordsRelaxed.contains(qTokRelaxed) ||
            entry.nameSearchTokens.contains(qTokRelaxed) ||
            (qTokStrippedAl != qTokRelaxed && entry.nameSearchTokens.contains(qTokStrippedAl))
        ) {
            return TokenMatchResult(TokenKind.EXACT_NAME_WORD, 0, inName = true, inGeo = false)
        }

        if (entry.nameSearchTokens.any { it.startsWith(qTokRelaxed) } ||
            (qTokStrippedAl != qTokRelaxed && entry.nameSearchTokens.any { it.startsWith(qTokStrippedAl) })
        ) {
            return TokenMatchResult(TokenKind.PREFIX_NAME_WORD, 0, inName = true, inGeo = false)
        }

        if (entry.addressWordsRelaxed.contains(qTokRelaxed) ||
            (qTokStrippedAl != qTokRelaxed && entry.addressWordsRelaxed.contains(qTokStrippedAl))
        ) {
            return TokenMatchResult(TokenKind.EXACT_GEO_WORD, 0, inName = false, inGeo = true)
        }

        if (entry.addressWordsRelaxed.any { it.startsWith(qTokRelaxed) } ||
            (qTokStrippedAl != qTokRelaxed && entry.addressWordsRelaxed.any { it.startsWith(qTokStrippedAl) })
        ) {
            return TokenMatchResult(TokenKind.PREFIX_GEO_WORD, 0, inName = false, inGeo = true)
        }

        if (!isSingleChar) {
            if (entry.nameRelaxed.contains(qTokRelaxed) ||
                entry.nameSpaceless.contains(qTokRelaxed) ||
                (qTokStrippedAl != qTokRelaxed && entry.nameRelaxed.contains(qTokStrippedAl))
            ) {
                return TokenMatchResult(TokenKind.SUBSTR_NAME, 0, inName = true, inGeo = false)
            }

            if (entry.compoundAddressRelaxed.contains(qTokRelaxed) ||
                (qTokStrippedAl != qTokRelaxed && entry.compoundAddressRelaxed.contains(qTokStrippedAl))
            ) {
                return TokenMatchResult(TokenKind.SUBSTR_GEO, 0, inName = false, inGeo = true)
            }

            if (entry.batchNorm == qTokRelaxed) {
                return TokenMatchResult(TokenKind.EXACT_BATCH, 0, inName = false, inGeo = false)
            }
        }

        if (qTokRelaxed.length >= 3) {
            var bestEdits = 99
            var bestInName = false

            for (targetWord in entry.nameSearchTokens) {
                val maxD = allowedTypoDistance(qTokRelaxed, targetWord)
                if (maxD > 0) {
                    val d = boundedDamerauDistance(qTokRelaxed, targetWord, maxD)
                    if (d <= maxD && d < bestEdits) {
                        bestEdits = d
                        bestInName = true
                    }
                }
                if (qTokStrippedAl != qTokRelaxed && qTokStrippedAl.length >= 3) {
                    val strippedTarget = stripDefiniteAl(targetWord)
                    val maxDAl = allowedTypoDistance(qTokStrippedAl, strippedTarget)
                    if (maxDAl > 0) {
                        val d = boundedDamerauDistance(qTokStrippedAl, strippedTarget, maxDAl)
                        if (d <= maxDAl && d < bestEdits) {
                            bestEdits = d
                            bestInName = true
                        }
                    }
                }
            }

            for (targetWord in entry.addressWordsRelaxed) {
                val maxD = allowedTypoDistance(qTokRelaxed, targetWord)
                if (maxD > 0) {
                    val d = boundedDamerauDistance(qTokRelaxed, targetWord, maxD)
                    if (d <= maxD && d < bestEdits) {
                        bestEdits = d
                        bestInName = false
                    }
                }
                if (qTokStrippedAl != qTokRelaxed && qTokStrippedAl.length >= 3) {
                    val strippedTarget = stripDefiniteAl(targetWord)
                    val maxDAl = allowedTypoDistance(qTokStrippedAl, strippedTarget)
                    if (maxDAl > 0) {
                        val d = boundedDamerauDistance(qTokStrippedAl, strippedTarget, maxDAl)
                        if (d <= maxDAl && d < bestEdits) {
                            bestEdits = d
                            bestInName = false
                        }
                    }
                }
            }

            if (bestEdits <= 2) {
                return TokenMatchResult(
                    kind = TokenKind.FUZZY,
                    edits = bestEdits,
                    inName = bestInName,
                    inGeo = !bestInName
                )
            }
        }

        return null
    }

    private fun orderedPrefixInName(queryWords: List<String>, nameWords: List<String>): Boolean {
        if (queryWords.isEmpty() || queryWords.size > nameWords.size) return false
        for (i in queryWords.indices) {
            if (!nameWords[i].startsWith(queryWords[i])) return false
        }
        return true
    }

    private fun parseSearchQuery(rawQuery: String): ParsedQuery? {
        val rawTrimmed = rawQuery.trim()
        if (rawTrimmed.isEmpty()) return null

        val asciiRaw = YemenData.toAsciiDigits(rawTrimmed)
            .replace(INVISIBLE_MARKS_REGEX, "")
            .trim()
        val pureDigits = asciiRaw.filter { it.isDigit() }
        val isPureNumericPhone = pureDigits.isNotEmpty() && NUMERIC_OR_PHONE_REGEX.matches(asciiRaw)

        val qBase = normalizeSearchBase(rawTrimmed)
        val qRelaxed = normalizeSearchRelaxed(rawTrimmed)
        val qSpaceless = qRelaxed.replace(" ", "")

        val rawTokens = if (isPureNumericPhone) listOf(asciiRaw) else tokenize(qRelaxed)
        val tokens = rawTokens.mapNotNull { tok ->
            if (tok.isEmpty()) return@mapNotNull null
            val isNum = NUMERIC_OR_PHONE_REGEX.matches(tok) && tok.any { it.isDigit() }
            ParsedToken(
                raw = tok,
                relaxed = tok,
                strippedAl = if (isNum) tok else stripDefiniteAl(tok),
                isNumeric = isNum
            )
        }

        if (tokens.isEmpty()) return null
        return ParsedQuery(
            rawTrimmed = rawTrimmed,
            qBase = qBase,
            qRelaxed = qRelaxed,
            qSpaceless = qSpaceless,
            isPureNumericPhone = isPureNumericPhone,
            tokens = tokens
        )
    }

    private fun scoreIndexedContact(entry: SearchIndexedContact, parsed: ParsedQuery): Int? {
        if (parsed.isPureNumericPhone) {
            val res = matchNumericToken(parsed.rawTrimmed, entry, isSingleTokenQuery = true) ?: return null
            return when (res.kind) {
                TokenKind.EXACT_PHONE -> 20
                TokenKind.EXACT_BATCH -> 30
                TokenKind.PREFIX_PHONE -> 150
                TokenKind.SUBSTR_PHONE -> 280
                TokenKind.EXACT_GEO_WORD -> 310
                else -> 330
            }
        }

        if (entry.nameBase == parsed.qBase) return 10
        if (entry.nameRelaxed == parsed.qRelaxed ||
            (parsed.qSpaceless.length >= 4 && entry.nameSpaceless == parsed.qSpaceless)
        ) {
            return 15
        }

        val singleTokenQuery = parsed.tokens.size == 1
        val results = ArrayList<TokenMatchResult>(parsed.tokens.size)
        for (tok in parsed.tokens) {
            val hit = if (tok.isNumeric) {
                matchNumericToken(tok.raw, entry, singleTokenQuery)
            } else {
                matchTextToken(tok.relaxed, tok.strippedAl, entry)
            } ?: return null
            results.add(hit)
        }

        val hasFuzzy = results.any { it.kind == TokenKind.FUZZY }
        val totalEdits = results.sumOf { it.edits }

        if (!hasFuzzy) {
            if (entry.geoFieldsBase.contains(parsed.qBase)) return 40
            if (entry.geoFieldsRelaxed.contains(parsed.qRelaxed)) return 45

            if (entry.nameWordsBase.isNotEmpty() && entry.nameWordsBase[0] == parsed.qBase) return 80
            if (entry.nameWordsRelaxed.isNotEmpty() && entry.nameWordsRelaxed[0] == parsed.qRelaxed) return 85

            if (entry.nameBase.startsWith(parsed.qBase)) return 100
            if (entry.nameRelaxed.startsWith(parsed.qRelaxed) ||
                (parsed.qSpaceless.length >= 3 && entry.nameSpaceless.startsWith(parsed.qSpaceless))
            ) {
                return 110
            }

            val textTokens = parsed.tokens.filter { !it.isNumeric }.map { it.relaxed }
            if (textTokens.size == parsed.tokens.size &&
                orderedPrefixInName(textTokens, entry.nameWordsRelaxed)
            ) {
                return 120
            }

            if (singleTokenQuery &&
                entry.nameWordsRelaxed.isNotEmpty() &&
                entry.nameWordsRelaxed[0].startsWith(parsed.tokens[0].relaxed)
            ) {
                return 125
            }

            if (entry.geoFieldsRelaxed.any { it.startsWith(parsed.qRelaxed) }) return 180

            if (results.all { it.inName }) {
                if (results.any { it.kind == TokenKind.SUBSTR_NAME }) return 240
                if (results.any { it.kind == TokenKind.PREFIX_NAME_WORD }) return 225
                return 210
            }

            if (results.all { it.inGeo }) return 310

            val startsWithFirstName = entry.nameWordsRelaxed.isNotEmpty() &&
                parsed.tokens.any { !it.isNumeric && entry.nameWordsRelaxed[0].startsWith(it.relaxed) }
            val hasName = results.any { it.inName }
            return when {
                hasName && startsWithFirstName -> 340
                hasName -> 355
                else -> 370
            }
        }

        val allFuzzyInName = results.all { it.inName }
        val nonNamePenalty = if (allFuzzyInName) 0 else 15
        return 500 + totalEdits * 20 + nonNamePenalty
    }

    private fun batchPriority(batch: String): Int = when (batch.trim()) {
        "41" -> 0
        "40" -> 1
        else -> 100
    }

    private fun compareContactsDefault(
        a: ContactEntity,
        b: ContactEntity,
        sortOrder: SmartSortOrder,
        filterBatch: String
    ): Int {
        if (sortOrder == SmartSortOrder.RECENT) {
            val tsA = max(a.updatedAt, a.createdAt)
            val tsB = max(b.updatedAt, b.createdAt)
            if (tsB != tsA) return tsB.compareTo(tsA)
            return arabicCollator.compare(a.name, b.name)
        }

        if (filterBatch.isEmpty()) {
            val pa = batchPriority(a.batchNumber)
            val pb = batchPriority(b.batchNumber)
            if (pa != pb) return pa - pb
        }

        val cmp = arabicCollator.compare(a.name, b.name)
        return if (sortOrder == SmartSortOrder.ASC) cmp else -cmp
    }

    private fun matchesFilters(
        entry: SearchIndexedContact,
        filters: SmartSearchFilters
    ): Boolean {
        val batch = filters.filterBatch.trim()
        if (batch.isNotEmpty() && entry.contact.batchNumber.trim() != batch) return false

        val gov = filters.filterGovernorate.trim()
        if (gov.isNotEmpty() && entry.govRelaxed != normalizeSearchRelaxed(gov)) return false

        val dist = filters.filterDistrict.trim()
        if (dist.isNotEmpty() && entry.distRelaxed != normalizeSearchRelaxed(dist)) return false

        val subDist = filters.filterSubDistrict.trim()
        if (subDist.isNotEmpty() &&
            !YemenData.isAmanatCapital(gov) &&
            entry.subDistRelaxed != normalizeSearchRelaxed(subDist)
        ) {
            return false
        }

        return true
    }

    fun searchIndexedContacts(
        index: List<SearchIndexedContact>,
        rawQuery: String,
        filters: SmartSearchFilters,
        sortOrder: SmartSortOrder
    ): List<ContactEntity> {
        val parsed = parseSearchQuery(rawQuery)
        val filterBatch = filters.filterBatch.trim()

        if (parsed == null) {
            return index
                .filter { matchesFilters(it, filters) }
                .map { it.contact }
                .sortedWith { a, b -> compareContactsDefault(a, b, sortOrder, filterBatch) }
        }

        val scored = ArrayList<Pair<SearchIndexedContact, Int>>()
        for (entry in index) {
            if (!matchesFilters(entry, filters)) continue
            val bucket = scoreIndexedContact(entry, parsed)
            if (bucket != null) {
                scored.add(entry to bucket)
            }
        }

        scored.sortWith { (ea, ba), (eb, bb) ->
            if (ba != bb) return@sortWith ba - bb
            compareContactsDefault(ea.contact, eb.contact, sortOrder, filterBatch)
        }

        return scored.map { it.first.contact }
    }
}
