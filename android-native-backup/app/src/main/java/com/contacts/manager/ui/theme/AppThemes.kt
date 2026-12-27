package com.contacts.manager.ui.theme

import androidx.compose.ui.graphics.Color

enum class AppThemeId(
    val id: String,
    val nameAr: String,
    val descAr: String,
    val isDark: Boolean,
    val bg: Color,
    val surface: Color,
    val surfaceMuted: Color,
    val border: Color,
    val text: Color,
    val textMuted: Color,
    val primary: Color,
    val primaryStrong: Color,
    val accent: Color
) {
    LIGHT(
        id = "light",
        nameAr = "النهاري الفاتح",
        descAr = "السمة الافتراضية بألوان التركواز والزمردي",
        isDark = false,
        bg = Color(0xFFF8FAFC),
        surface = Color(0xFFFFFFFF),
        surfaceMuted = Color(0xFFF1F5F9),
        border = Color(0xFFE2E8F0),
        text = Color(0xFF0F172A),
        textMuted = Color(0xFF475569),
        primary = Color(0xFF0F766E),
        primaryStrong = Color(0xFF004D46),
        accent = Color(0xFF20B2A6)
    ),
    DARK(
        id = "dark",
        nameAr = "الليلي الداكن",
        descAr = "خلفية داكنة مريحة للعين في الإضاءة المنخفضة",
        isDark = true,
        bg = Color(0xFF0B1218),
        surface = Color(0xFF131F2A),
        surfaceMuted = Color(0xFF1B2B38),
        border = Color(0xFF293B4B),
        text = Color(0xFFF1F5F9),
        textMuted = Color(0xFF94A3B8),
        primary = Color(0xFF14B8A6),
        primaryStrong = Color(0xFF2DD4BF),
        accent = Color(0xFF20B2A6)
    ),
    SUNNY(
        id = "sunny",
        nameAr = "المشرق الدافئ",
        descAr = "ألوان شمسية كريمية دافئة",
        isDark = false,
        bg = Color(0xFFFEFCE8),
        surface = Color(0xFFFFFFFF),
        surfaceMuted = Color(0xFFFEF3C7),
        border = Color(0xFFFDE68A),
        text = Color(0xFF451A03),
        textMuted = Color(0xFF78350F),
        primary = Color(0xFFB45309),
        primaryStrong = Color(0xFF92400E),
        accent = Color(0xFFD97706)
    ),
    SUNSET(
        id = "sunset",
        nameAr = "الغروب المرجاني",
        descAr = "تدرجات مرجانية دافئة وأنيقة",
        isDark = false,
        bg = Color(0xFFFFF5F5),
        surface = Color(0xFFFFFFFF),
        surfaceMuted = Color(0xFFFFE4E6),
        border = Color(0xFFFECDD3),
        text = Color(0xFF3B0A18),
        textMuted = Color(0xFF881337),
        primary = Color(0xFFBE123C),
        primaryStrong = Color(0xFF9F1239),
        accent = Color(0xFFE11D48)
    ),
    OCEAN(
        id = "ocean",
        nameAr = "المحيط الأزرق",
        descAr = "درجات أزرق المحيط الصافي",
        isDark = false,
        bg = Color(0xFFEFF6FF),
        surface = Color(0xFFFFFFFF),
        surfaceMuted = Color(0xFFE0F2FE),
        border = Color(0xFFBAE6FD),
        text = Color(0xFF0C2A4D),
        textMuted = Color(0xFF075985),
        primary = Color(0xFF0369A1),
        primaryStrong = Color(0xFF075985),
        accent = Color(0xFF0284C7)
    ),
    FOREST(
        id = "forest",
        nameAr = "الغابة الخضراء",
        descAr = "أخضر نباتي عميق بتباين مريح",
        isDark = false,
        bg = Color(0xFFF0FDF4),
        surface = Color(0xFFFFFFFF),
        surfaceMuted = Color(0xFFDCFCE7),
        border = Color(0xFFBBF7D0),
        text = Color(0xFF0B2E1A),
        textMuted = Color(0xFF166534),
        primary = Color(0xFF15803D),
        primaryStrong = Color(0xFF14532D),
        accent = Color(0xFF16A34A)
    );

    companion object {
        fun fromId(id: String?): AppThemeId = entries.firstOrNull { it.id == id } ?: LIGHT
    }
}
