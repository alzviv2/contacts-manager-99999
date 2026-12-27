package com.contacts.manager.ui.icons

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

object AppIcons {
    private fun icon(
        name: String,
        block: ImageVector.Builder.() -> Unit
    ): ImageVector = ImageVector.Builder(
        name = name,
        defaultWidth = 24.dp,
        defaultHeight = 24.dp,
        viewportWidth = 24f,
        viewportHeight = 24f
    ).apply(block).build()

    // Exact 3 hollow circles connected by 2 lines (WhatsApp share button)
    val ThreeCircleShare: ImageVector by lazy {
        icon("ThreeCircleShare") {
            val stroke = SolidColor(Color.Black)
            // Top-right circle (cx=18, cy=5, r=3)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(21f, 5f)
                arcTo(3f, 3f, 0f, true, true, 15f, 5f)
                arcTo(3f, 3f, 0f, true, true, 21f, 5f)
            }
            // Middle-left circle (cx=6, cy=12, r=3)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(9f, 12f)
                arcTo(3f, 3f, 0f, true, true, 3f, 12f)
                arcTo(3f, 3f, 0f, true, true, 9f, 12f)
            }
            // Bottom-right circle (cx=18, cy=19, r=3)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(21f, 19f)
                arcTo(3f, 3f, 0f, true, true, 15f, 19f)
                arcTo(3f, 3f, 0f, true, true, 21f, 19f)
            }
            // Two connecting lines
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(8.59f, 13.51f)
                lineTo(15.42f, 17.49f)
                moveTo(15.41f, 6.51f)
                lineTo(8.59f, 10.49f)
            }
        }
    }

    val MenuHamburger: ImageVector by lazy {
        icon("MenuHamburger") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(4f, 6f); lineTo(20f, 6f)
                moveTo(4f, 12f); lineTo(20f, 12f)
                moveTo(4f, 18f); lineTo(20f, 18f)
            }
        }
    }

    val MoreDots: ImageVector by lazy {
        icon("MoreDots") {
            val fill = SolidColor(Color.Black)
            listOf(5f, 12f, 19f).forEach { cy ->
                path(fill = fill, pathFillType = PathFillType.NonZero) {
                    moveTo(13.5f, cy)
                    arcTo(1.5f, 1.5f, 0f, true, true, 10.5f, cy)
                    arcTo(1.5f, 1.5f, 0f, true, true, 13.5f, cy)
                }
            }
        }
    }

    val SearchGlass: ImageVector by lazy {
        icon("SearchGlass") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(18f, 11f)
                arcTo(7f, 7f, 0f, true, true, 4f, 11f)
                arcTo(7f, 7f, 0f, true, true, 18f, 11f)
                moveTo(21f, 21f)
                lineTo(16.65f, 16.65f)
            }
        }
    }

    val CloseX: ImageVector by lazy {
        icon("CloseX") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(18f, 6f); lineTo(6f, 18f)
                moveTo(6f, 6f); lineTo(18f, 18f)
            }
        }
    }

    val PlusAdd: ImageVector by lazy {
        icon("PlusAdd") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2.2f, strokeLineCap = StrokeCap.Round) {
                moveTo(12f, 5f); lineTo(12f, 19f)
                moveTo(5f, 12f); lineTo(19f, 12f)
            }
        }
    }

    val PhoneCall: ImageVector by lazy {
        icon("PhoneCall") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(22f, 16.92f)
                verticalLineTo(19.92f)
                arcTo(2f, 2f, 0f, false, true, 19.82f, 21.92f)
                arcTo(19.79f, 19.79f, 0f, false, true, 2.08f, 4.18f)
                arcTo(2f, 2f, 0f, false, true, 4.08f, 2f)
                horizontalLineTo(7.08f)
                arcTo(2f, 2f, 0f, false, true, 9.08f, 3.72f)
                lineTo(9.78f, 6.82f)
                arcTo(2f, 2f, 0f, false, true, 9.21f, 8.7f)
                lineTo(7.9f, 10f)
                arcTo(16f, 16f, 0f, false, false, 14f, 16.1f)
                lineTo(15.3f, 14.79f)
                arcTo(2f, 2f, 0f, false, true, 17.18f, 14.22f)
                lineTo(20.28f, 14.92f)
                arcTo(2f, 2f, 0f, false, true, 22f, 16.92f)
                close()
            }
        }
    }

    val DoubleSquareCopy: ImageVector by lazy {
        icon("DoubleSquareCopy") {
            val stroke = SolidColor(Color.Black)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(10f, 8f)
                horizontalLineTo(18f)
                arcTo(2f, 2f, 0f, false, true, 20f, 10f)
                verticalLineTo(18f)
                arcTo(2f, 2f, 0f, false, true, 18f, 20f)
                horizontalLineTo(10f)
                arcTo(2f, 2f, 0f, false, true, 8f, 18f)
                verticalLineTo(10f)
                arcTo(2f, 2f, 0f, false, true, 10f, 8f)
                close()
                moveTo(16f, 8f)
                verticalLineTo(6f)
                arcTo(2f, 2f, 0f, false, false, 14f, 4f)
                horizontalLineTo(6f)
                arcTo(2f, 2f, 0f, false, false, 4f, 6f)
                verticalLineTo(14f)
                arcTo(2f, 2f, 0f, false, false, 6f, 16f)
                horizontalLineTo(8f)
            }
        }
    }

    val CheckMark: ImageVector by lazy {
        icon("CheckMark") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2.2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(20f, 6f); lineTo(9f, 17f); lineTo(4f, 12f)
            }
        }
    }

    val LocationPin: ImageVector by lazy {
        icon("LocationPin") {
            val stroke = SolidColor(Color.Black)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(20f, 10f)
                curveTo(20f, 16f, 12f, 22f, 12f, 22f)
                curveTo(12f, 22f, 4f, 16f, 4f, 10f)
                arcTo(8f, 8f, 0f, true, true, 20f, 10f)
                close()
            }
            path(stroke = stroke, strokeLineWidth = 2f) {
                moveTo(15f, 10f)
                arcTo(3f, 3f, 0f, true, true, 9f, 10f)
                arcTo(3f, 3f, 0f, true, true, 15f, 10f)
            }
        }
    }

    val SquareEdit: ImageVector by lazy {
        icon("SquareEdit") {
            val stroke = SolidColor(Color.Black)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(12f, 3f)
                horizontalLineTo(5f)
                arcTo(2f, 2f, 0f, false, false, 3f, 5f)
                verticalLineTo(19f)
                arcTo(2f, 2f, 0f, false, false, 5f, 21f)
                horizontalLineTo(19f)
                arcTo(2f, 2f, 0f, false, false, 21f, 19f)
                verticalLineTo(12f)
                moveTo(18.5f, 2.5f)
                arcTo(2.12f, 2.12f, 0f, false, true, 21.5f, 5.5f)
                lineTo(12f, 15f)
                lineTo(8f, 16f)
                lineTo(9f, 12f)
                close()
            }
        }
    }

    val TrashDelete: ImageVector by lazy {
        icon("TrashDelete") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(3f, 6f); lineTo(21f, 6f)
                moveTo(19f, 6f); verticalLineTo(20f); arcTo(2f, 2f, 0f, false, true, 17f, 22f)
                horizontalLineTo(7f); arcTo(2f, 2f, 0f, false, true, 5f, 20f); verticalLineTo(6f)
                moveTo(8f, 6f); verticalLineTo(4f); arcTo(2f, 2f, 0f, false, true, 10f, 2f)
                horizontalLineTo(14f); arcTo(2f, 2f, 0f, false, true, 16f, 4f); verticalLineTo(6f)
            }
        }
    }

    val SortArrows: ImageVector by lazy {
        icon("SortArrows") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(3f, 16f); lineTo(7f, 20f); lineTo(11f, 16f)
                moveTo(7f, 20f); lineTo(7f, 4f)
                moveTo(21f, 8f); lineTo(17f, 4f); lineTo(13f, 8f)
                moveTo(17f, 4f); lineTo(17f, 20f)
            }
        }
    }

    val SyncRefresh: ImageVector by lazy {
        icon("SyncRefresh") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(21f, 12f)
                arcTo(9f, 9f, 0f, false, true, 6.2f, 18.8f)
                moveTo(3f, 12f)
                arcTo(9f, 9f, 0f, false, true, 17.8f, 5.2f)
                moveTo(17f, 2f); lineTo(18f, 6f); lineTo(14f, 6f)
                moveTo(7f, 22f); lineTo(6f, 18f); lineTo(10f, 18f)
            }
        }
    }

    val ExportDownload: ImageVector by lazy {
        icon("ExportDownload") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(21f, 15f); verticalLineTo(19f); arcTo(2f, 2f, 0f, false, true, 19f, 21f)
                horizontalLineTo(5f); arcTo(2f, 2f, 0f, false, true, 3f, 19f); verticalLineTo(15f)
                moveTo(7f, 10f); lineTo(12f, 15f); lineTo(17f, 10f)
                moveTo(12f, 15f); lineTo(12f, 3f)
            }
        }
    }

    val PaletteIcon: ImageVector by lazy {
        icon("PaletteIcon") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(12f, 2f)
                arcTo(10f, 10f, 0f, true, false, 22f, 12f)
                curveTo(22f, 9.8f, 20f, 9f, 18.5f, 9f)
                horizontalLineTo(16.5f)
                curveTo(15f, 9f, 14f, 10f, 14f, 11.5f)
                curveTo(14f, 13f, 15f, 14f, 15f, 15.5f)
                curveTo(15f, 18f, 13.5f, 22f, 12f, 22f)
            }
        }
    }

    val EyeContrast: ImageVector by lazy {
        icon("EyeContrast") {
            val stroke = SolidColor(Color.Black)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(2f, 12f)
                curveTo(4.5f, 7f, 8.5f, 5f, 12f, 5f)
                curveTo(15.5f, 5f, 19.5f, 7f, 22f, 12f)
                curveTo(19.5f, 17f, 15.5f, 19f, 12f, 19f)
                curveTo(8.5f, 19f, 4.5f, 17f, 2f, 12f)
                close()
            }
            path(stroke = stroke, strokeLineWidth = 2f) {
                moveTo(15f, 12f)
                arcTo(3f, 3f, 0f, true, true, 9f, 12f)
                arcTo(3f, 3f, 0f, true, true, 15f, 12f)
            }
        }
    }

    val ArrowBackRtl: ImageVector by lazy {
        icon("ArrowBackRtl") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(5f, 12f); lineTo(19f, 12f)
                moveTo(13f, 6f); lineTo(19f, 12f); lineTo(13f, 18f)
            }
        }
    }

    val RequestsClipboard: ImageVector by lazy {
        icon("RequestsClipboard") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(9f, 4f); horizontalLineTo(15f); verticalLineTo(7f); horizontalLineTo(9f); close()
                moveTo(15f, 5f); horizontalLineTo(18f); arcTo(2f, 2f, 0f, false, true, 20f, 7f)
                verticalLineTo(19f); arcTo(2f, 2f, 0f, false, true, 18f, 21f)
                horizontalLineTo(6f); arcTo(2f, 2f, 0f, false, true, 4f, 19f)
                verticalLineTo(7f); arcTo(2f, 2f, 0f, false, true, 6f, 5f); horizontalLineTo(9f)
                moveTo(8f, 12f); lineTo(16f, 12f)
                moveTo(8f, 16f); lineTo(13f, 16f)
            }
        }
    }

    val UsersGroup: ImageVector by lazy {
        icon("UsersGroup") {
            val stroke = SolidColor(Color.Black)
            path(stroke = stroke, strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(13f, 7f)
                arcTo(4f, 4f, 0f, true, true, 5f, 7f)
                arcTo(4f, 4f, 0f, true, true, 13f, 7f)
                moveTo(2f, 21f)
                verticalLineTo(19f)
                arcTo(4f, 4f, 0f, false, true, 6f, 15f)
                horizontalLineTo(12f)
                arcTo(4f, 4f, 0f, false, true, 16f, 19f)
                verticalLineTo(21f)
                moveTo(17f, 3.13f)
                arcTo(4f, 4f, 0f, false, true, 17f, 10.87f)
                moveTo(22f, 21f)
                verticalLineTo(19f)
                arcTo(4f, 4f, 0f, false, false, 19f, 15.13f)
            }
        }
    }

    val FilterSliders: ImageVector by lazy {
        icon("FilterSliders") {
            path(stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(4f, 6f); lineTo(20f, 6f)
                moveTo(7f, 12f); lineTo(17f, 12f)
                moveTo(10f, 18f); lineTo(14f, 18f)
            }
        }
    }
}
