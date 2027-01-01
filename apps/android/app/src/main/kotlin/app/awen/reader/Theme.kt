package app.awen.reader

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import app.awen.core.PaletteName
import app.awen.core.Theme

/** The sixteen roles of a Palette, as DESIGN.md names them. */
@Immutable
data class Palette(
    val ground: Color,
    val ink: Color,
    val quiet: Color,
    val rule: Color,
    val voice: Color,
    val edge: Color,
    val voiceInk: Color,
    val voiceQuiet: Color,
    val voiceAside: Color,
    val dock: Color,
    val dockInk: Color,
    val unheard: Color,
    val heard: Color,
    val lit: Color,
    val press: Color,
    val pressInk: Color,
)

private fun palette(vararg rgb: Long): Palette {
    val c = rgb.map { Color(0xFF000000 or it) }
    return Palette(
        c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7],
        c[8], c[9], c[10], c[11], c[12], c[13], c[14], c[15],
    )
}

private val HEATHER_LIGHT = palette(
    0xe6c6d2, 0x43163a, 0x8a5377, 0xd0a5b7, 0x17494a, 0x17494a, 0xd9eadb, 0x8fb8b0,
    0xb9d6cb, 0x17494a, 0xd9eadb, 0x2f6765, 0xefc4d5, 0xefc4d5, 0xe6c6d2, 0x43163a,
)
private val HEATHER_DARK = palette(
    0x0e2a2b, 0xb4cbbd, 0x5f8583, 0x1f4343, 0x54264a, 0x65375a, 0xf0cfdd, 0xb583a4,
    0xd9b0c5, 0x0a1f20, 0xa9c2b4, 0x234c4c, 0x87587a, 0xc78cab, 0x54264a, 0xf0cfdd,
)
private val OXBLOOD_LIGHT = palette(
    0xc8ddd7, 0x431a22, 0x80535a, 0xa3bfb8, 0xf2b9a4, 0xd89e8e, 0x431a22, 0x7d3f42,
    0x5a2a30, 0x5a1f2b, 0xd5e8e2, 0x8f5059, 0xf2b9a4, 0xf2b9a4, 0xf2b9a4, 0x431a22,
)
private val OXBLOOD_DARK = palette(
    0x27131a, 0xd3b7b0, 0x92706f, 0x47272e, 0x3b1c25, 0x5c303c, 0xa5d3c8, 0x7fa79e,
    0xd3b7b0, 0x1c0c12, 0xc3a49e, 0x5a3a40, 0x5b867d, 0x9ccabf, 0x2c4a43, 0xb4d6cd,
)

/** The words on what opens over the dock, which in a woven Binding is a band of the blanket. */
fun Palette.bandInk(woven: Boolean) = if (woven) voiceInk else dockInk

fun paletteOf(name: PaletteName, dark: Boolean): Palette = when (name) {
    PaletteName.HEATHER -> if (dark) HEATHER_DARK else HEATHER_LIGHT
    PaletteName.OXBLOOD -> if (dark) OXBLOOD_DARK else OXBLOOD_LIGHT
}

@Composable
fun isDark(theme: Theme): Boolean = when (theme) {
    Theme.PHONE -> isSystemInDarkTheme()
    Theme.LIGHT -> false
    Theme.DARK -> true
}

val LocalPalette = staticCompositionLocalOf { OXBLOOD_LIGHT }

@OptIn(ExperimentalTextApi::class)
private fun besley(weight: Int) =
    Font(R.font.besley, FontWeight(weight), variationSettings = FontVariation.Settings(FontVariation.weight(weight)))

@OptIn(ExperimentalTextApi::class)
private val besleyItalic =
    Font(R.font.besley_italic, FontWeight.Normal, FontStyle.Italic, variationSettings = FontVariation.Settings(FontVariation.weight(400)))

val Besley = FontFamily(besley(400), besley(500), besley(600), besley(700), besleyItalic)

/** Only for the pronunciation of a word: Besley lacks most phonetic signs. */
val Phonetic = FontFamily(Font(R.font.noto_serif))

/** Text that is content: it follows the phone's font scale all the way. */
fun words(size: Float, line: Float, weight: Int = 400, language: String? = null) = TextStyle(
    fontFamily = Besley,
    fontWeight = FontWeight(weight),
    fontSize = size.sp,
    lineHeight = line.sp,
    fontFeatureSettings = "tnum, lnum",
    hyphens = Hyphens.Auto,
    lineBreak = LineBreak.Paragraph,
    localeList = language?.let { LocaleList(it) },
)

/** Text of the bars, the dock and the panel: it stops growing at [max] dp. */
@Composable
fun chrome(size: Float, max: Float, weight: Int = 400): TextStyle {
    val capped: TextUnit = with(LocalDensity.current) { min(size.sp.toDp(), max.dp).toSp() }
    return TextStyle(
        fontFamily = Besley,
        fontWeight = FontWeight(weight),
        fontSize = capped,
        lineHeight = capped * 1.4f,
        fontFeatureSettings = "tnum, lnum",
    )
}
