package com.contacts.manager.export

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.FileProvider
import com.contacts.manager.data.YemenData
import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.CustomFieldsHelper
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

enum class ExportFormat(val labelAr: String, val ext: String, val mime: String) {
    XLSX("إكسل (XLSX)", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    CSV("جدول مفصول (CSV)", "csv", "text/csv"),
    VCF("بطاقات جهات اتصال (VCF)", "vcf", "text/x-vcard"),
    HTML("صفحة ويب جدولية (HTML)", "html", "text/html")
}

object VcfShareAndExport {
    private val UNIFIED_HEADERS = listOf(
        "الاسم",
        "المحافظة",
        "المديرية",
        "العزلة / الشارع",
        "القرية / الحي",
        "رقم الهاتف 1",
        "رقم الهاتف 2",
        "رقم الهاتف 3",
        "الدفعة"
    )

    private fun escHtml(s: String): String = s
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    private fun escXml(s: String): String = escHtml(s).replace("'", "&apos;")

    private fun isAmanatCapital(gov: String): Boolean =
        YemenData.isAmanatCapital(gov)

    private fun getSlotThreeValue(c: ContactEntity): String {
        val raw = if (isAmanatCapital(c.governorate)) c.street else c.subDistrict
        return YemenData.cleanAddressSegment(raw)
    }

    private fun getUnifiedPhoneSlots(c: ContactEntity): Triple<String, String, String> {
        val cleaned = c.phones.map { it.trim() }.filter { it.isNotEmpty() }
        val p1 = cleaned.getOrElse(0) { "" }
        val p2 = cleaned.getOrElse(1) { "" }
        val p3 = if (cleaned.size > 3) cleaned.drop(2).joinToString(" | ") else cleaned.getOrElse(2) { "" }
        return Triple(p1, p2, p3)
    }

    private fun formatCustomFieldsForExport(c: ContactEntity): String {
        return CustomFieldsHelper.parseJson(c.customFieldsJson)
            .filter { it.label.isNotBlank() }
            .joinToString(" | ") { cf ->
                if (cf.value.isNotBlank()) "${cf.label}: ${cf.value}" else cf.label
            }
    }

    private fun buildUnifiedRowCells(c: ContactEntity): List<String> {
        val (p1, p2, p3) = getUnifiedPhoneSlots(c)
        return listOf(
            c.name.trim(),
            YemenData.cleanAddressSegment(c.governorate),
            YemenData.cleanAddressSegment(c.district),
            getSlotThreeValue(c),
            YemenData.cleanAddressSegment(c.village),
            p1,
            p2,
            p3,
            c.batchNumber.trim()
        )
    }

    fun formatFullAddress(c: ContactEntity): String = listOf(
        c.governorate,
        c.district,
        getSlotThreeValue(c),
        c.village
    )
        .map { YemenData.cleanAddressSegment(it) }
        .filter { it.isNotEmpty() }
        .fold(mutableListOf<String>()) { acc, part ->
            if (acc.isEmpty() || acc.last() != part) acc.add(part)
            acc
        }
        .joinToString(" - ")

    fun buildVcf(contacts: List<ContactEntity>): String {
        return contacts.joinToString("\r\n") { c ->
            val isAmanat = isAmanatCapital(c.governorate)
            val lines = mutableListOf(
                "BEGIN:VCARD",
                "VERSION:3.0",
                "UID:${c.id}",
                "FN;CHARSET=UTF-8:${c.name.trim()}",
                "N;CHARSET=UTF-8:;${c.name.trim()};;;"
            )
            for (phone in c.phones) {
                if (phone.isNotBlank()) lines.add("TEL;TYPE=CELL:${phone.trim()}")
            }
            if (c.email.isNotBlank()) lines.add("EMAIL;TYPE=INTERNET:${c.email.trim()}")
            if (c.whatsapp.isNotBlank()) lines.add("X-WHATSAPP;CHARSET=UTF-8:${c.whatsapp.trim()}")
            if (c.facebook.isNotBlank()) lines.add("X-SOCIALPROFILE;TYPE=facebook:${c.facebook.trim()}")
            if (c.instagram.isNotBlank()) lines.add("X-SOCIALPROFILE;TYPE=instagram:${c.instagram.trim()}")

            val cleanSub = if (!isAmanat) YemenData.cleanAddressSegment(c.subDistrict) else ""
            val cleanStreet = if (isAmanat) YemenData.cleanAddressSegment(c.street) else ""
            val cleanVillage = YemenData.cleanAddressSegment(c.village)
            val adrRegion = listOf(c.governorate, c.district, cleanSub)
                .map { YemenData.cleanAddressSegment(it) }
                .filter { it.isNotEmpty() }
                .joinToString(" - ")
            if (cleanStreet.isNotEmpty() || cleanVillage.isNotEmpty() || adrRegion.isNotEmpty()) {
                lines.add("ADR;TYPE=HOME;CHARSET=UTF-8:;;$cleanStreet;$cleanVillage;$adrRegion;;")
            }
            if (cleanSub.isNotEmpty()) lines.add("X-SUBDISTRICT;CHARSET=UTF-8:$cleanSub")
            if (c.batchNumber.isNotBlank()) {
                lines.add("ORG;CHARSET=UTF-8:الدفعة ${c.batchNumber.trim()}")
                lines.add("X-BATCH:${c.batchNumber.trim()}")
            }
            val parsedCustom = CustomFieldsHelper.parseJson(c.customFieldsJson)
            for (cf in parsedCustom) {
                lines.add("X-CUSTOM;CHARSET=UTF-8:${cf.label}=${cf.value}")
            }
            val addrNote = formatFullAddress(c)
            val customText = formatCustomFieldsForExport(c)
            val noteParts = buildList {
                if (addrNote.isNotEmpty()) add("العنوان: $addrNote")
                if (customText.isNotEmpty()) add("حقول إضافية: $customText")
            }
            if (noteParts.isNotEmpty()) lines.add("NOTE;CHARSET=UTF-8:${noteParts.joinToString(" — ")}")
            lines.add("END:VCARD")
            lines.joinToString("\r\n")
        }
    }

    fun buildCsv(contacts: List<ContactEntity>): String {
        fun esc(v: String): String = "\"${v.replace("\"", "\"\"")}\""
        val hasCustom = contacts.any { CustomFieldsHelper.parseJson(it.customFieldsJson).isNotEmpty() }
        val headers = if (hasCustom) UNIFIED_HEADERS + "الحقول الإضافية" else UNIFIED_HEADERS
        val header = headers.joinToString(",") { esc(it) }
        val rows = contacts.map { c ->
            val cells = buildUnifiedRowCells(c).let {
                if (hasCustom) it + formatCustomFieldsForExport(c) else it
            }
            cells.joinToString(",") { esc(it) }
        }
        return "\uFEFF" + (listOf(header) + rows).joinToString("\r\n")
    }

    fun buildHtml(contacts: List<ContactEntity>): String {
        val hasCustom = contacts.any { CustomFieldsHelper.parseJson(it.customFieldsJson).isNotEmpty() }
        val headers = if (hasCustom) UNIFIED_HEADERS + "الحقول الإضافية" else UNIFIED_HEADERS
        val rowsHtml = contacts.mapIndexed { i, c ->
            val cells = buildUnifiedRowCells(c)
            val customTd = if (hasCustom) "<td>${escHtml(formatCustomFieldsForExport(c))}</td>" else ""
            """
            <tr>
              <td>${i + 1}</td>
              <td>${escHtml(cells[0])}</td>
              <td>${escHtml(cells[1])}</td>
              <td>${escHtml(cells[2])}</td>
              <td>${escHtml(cells[3])}</td>
              <td>${escHtml(cells[4])}</td>
              <td dir="ltr">${escHtml(cells[5])}</td>
              <td dir="ltr">${escHtml(cells[6])}</td>
              <td dir="ltr">${escHtml(cells[7])}</td>
              <td>${escHtml(cells[8])}</td>
              $customTd
            </tr>
            """.trimIndent()
        }.joinToString("\n")

        return """
            <!doctype html>
            <html lang="ar" dir="rtl">
            <head>
              <meta charset="utf-8" />
              <title>دليل الدفعة 40 و41</title>
              <style>
                body { font-family: Tahoma, Arial, sans-serif; margin: 24px; color: #0f172a; }
                h1 { color: #004D46; font-size: 20px; margin-bottom: 12px; }
                table { width: 100%; border-collapse: collapse; font-size: 13px; }
                th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: right; }
                th { background: #004D46; color: #fff; }
              </style>
            </head>
            <body>
              <h1>دليل الدفعة 40 و41 (${contacts.size})</h1>
              <table>
                <thead>
                  <tr>
                    <th>#</th>${headers.joinToString("") { "<th>${escHtml(it)}</th>" }}
                  </tr>
                </thead>
                <tbody>$rowsHtml</tbody>
              </table>
            </body>
            </html>
        """.trimIndent()
    }

    fun buildXlsxBytes(contacts: List<ContactEntity>): ByteArray {
        val hasCustom = contacts.any { CustomFieldsHelper.parseJson(it.customFieldsJson).isNotEmpty() }
        val headers = if (hasCustom) UNIFIED_HEADERS + "الحقول الإضافية" else UNIFIED_HEADERS
        fun colLetter(colIdx: Int): String {
            var idx = colIdx
            val sb = StringBuilder()
            while (idx >= 0) {
                sb.insert(0, ('A'.code + (idx % 26)).toChar())
                idx = idx / 26 - 1
            }
            return sb.toString()
        }

        fun buildRow(rowIndex1Based: Int, values: List<String>): String {
            val cells = values.mapIndexed { colIdx, v ->
                val ref = "${colLetter(colIdx)}$rowIndex1Based"
                "<c r=\"$ref\" t=\"inlineStr\"><is><t>${escXml(v)}</t></is></c>"
            }.joinToString("")
            return "<row r=\"$rowIndex1Based\">$cells</row>"
        }

        val rowsXml = StringBuilder()
        rowsXml.append(buildRow(1, headers))
        contacts.forEachIndexed { idx, c ->
            val cells = buildUnifiedRowCells(c).let {
                if (hasCustom) it + formatCustomFieldsForExport(c) else it
            }
            rowsXml.append(buildRow(idx + 2, cells))
        }

        val sheetXml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0"/></sheetViews>
  <sheetData>$rowsXml</sheetData>
</worksheet>"""

        val workbookXml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="جهات الاتصال" sheetId="1" r:id="rId1"/></sheets>
</workbook>"""

        val wbRels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"""

        val rootRels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

        val contentTypes = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"""

        return buildZip(
            mapOf(
                "[Content_Types].xml" to contentTypes.toByteArray(Charsets.UTF_8),
                "_rels/.rels" to rootRels.toByteArray(Charsets.UTF_8),
                "xl/workbook.xml" to workbookXml.toByteArray(Charsets.UTF_8),
                "xl/_rels/workbook.xml.rels" to wbRels.toByteArray(Charsets.UTF_8),
                "xl/worksheets/sheet1.xml" to sheetXml.toByteArray(Charsets.UTF_8)
            )
        )
    }

    private fun buildZip(entries: Map<String, ByteArray>): ByteArray {
        val baos = ByteArrayOutputStream()
        ZipOutputStream(baos).use { zos ->
            for ((path, data) in entries) {
                zos.putNextEntry(ZipEntry(path))
                zos.write(data)
                zos.closeEntry()
            }
        }
        return baos.toByteArray()
    }

    /**
     * Direct WhatsApp-only sharing without system Intent.createChooser.
     * Returns true if launched in WhatsApp or WhatsApp Business, false otherwise.
     */
    fun shareToWhatsAppDirect(context: Context, contacts: List<ContactEntity>): Boolean {
        if (contacts.isEmpty()) return false
        val fileName = if (contacts.size == 1) {
            "${contacts.first().name.replace(Regex("[\\\\/:*?\"<>|]+"), "_")}.vcf"
        } else {
            "contacts_${contacts.size}.vcf"
        }
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        val file = File(dir, fileName)
        file.writeText(buildVcf(contacts), Charsets.UTF_8)

        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val pm = context.packageManager

        val candidates = listOf("com.whatsapp", "com.whatsapp.w4b")
        for (pkg in candidates) {
            val isInstalled = try {
                pm.getPackageInfo(pkg, 0)
                true
            } catch (_: PackageManager.NameNotFoundException) {
                false
            }
            if (isInstalled) {
                val waIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/x-vcard"
                    setPackage(pkg)
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(waIntent)
                return true
            }
        }
        return false
    }

    fun exportAndShare(context: Context, contacts: List<ContactEntity>, format: ExportFormat) {
        if (contacts.isEmpty()) return
        val baseName = if (contacts.size == 1) {
            contacts.first().name.replace(Regex("[\\\\/:*?\"<>|]+"), "_").ifBlank { "contact" }
        } else {
            "contacts_${contacts.size}"
        }
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, "$baseName.${format.ext}")

        when (format) {
            ExportFormat.XLSX -> file.writeBytes(buildXlsxBytes(contacts))
            ExportFormat.CSV -> file.writeText(buildCsv(contacts), Charsets.UTF_8)
            ExportFormat.VCF -> file.writeText(buildVcf(contacts), Charsets.UTF_8)
            ExportFormat.HTML -> file.writeText(buildHtml(contacts), Charsets.UTF_8)
        }

        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = format.mime
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(shareIntent, "تصدير (${format.ext.uppercase()})")
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
    }
}
