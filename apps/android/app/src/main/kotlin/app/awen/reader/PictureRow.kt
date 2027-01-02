package app.awen.reader

import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.requestFocus
import androidx.compose.ui.semantics.focused
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import app.awen.core.Image
import app.awen.core.Script
import app.awen.core.ShownScript
import app.awen.core.readOf
import app.awen.core.shownIn
import java.io.File
import kotlin.math.roundToInt

// What a chapter shows between its sentences. DESIGN.md says how it looks.

/** Where the pictures and tables go on the page, which is wider than the column of the words. */
internal data class IllustrationLook(
    /** What is left of the screen on each side of them. */
    val start: Dp,
    val end: Dp,
    /** The room between them. */
    val width: Dp,
    /** Half of the screen, which no picture passes. */
    val half: Dp,
    /** That of the reading text. */
    val size: Dp,
    val large: Boolean,
) {
    /** How tall a picture is on the page, which is known before it is opened. */
    fun sizeOf(image: Image): DpSize =
        image.sizeOnPage(width.value, half.value, size.value, 1f).let { DpSize(it.width.dp, it.height.dp) }
}

internal class PictureActions(
    /** Shows it whole, or only closes what is open. */
    val touch: (glided: Boolean) -> Unit,
    /** Whether the page moves by itself. A touch then stops it, and is still for what was touched. */
    val gliding: () -> Boolean,
)

/** How far a picture or a table is from what is before and after it: half of what is between two paragraphs. */
internal val AROUND = 12.dp

/** The smallest target that answers to a touch. */
private val TARGET = 48.dp

@Composable
internal fun PictureRow(
    row: PageRow.Picture,
    look: IllustrationLook,
    takesFocus: Boolean,
    actions: PictureActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val picture = row.block
    val size = look.sizeOf(picture)
    val drawn = with(LocalDensity.current) { Size(size.width.toPx(), size.height.toPx()) }
    val pixels by pixelsOf(File(row.reading.folder, picture.image), drawn, picture.coloring(palette))
    val says = nameOf(picture, row.reading.language, picture.caption?.let { readOf(it, picture.captionScripts) })
    val current by rememberUpdatedState(actions)
    val source = remember { MutableInteractionSource() }
    val isFocused by source.collectIsFocusedAsState()
    val focus = remember { FocusRequester() }
    LaunchedEffect(takesFocus) { if (takesFocus) focus.requestFocus() }
    val enlarge = stringResource(R.string.enlarge)
    val unreadable = stringResource(R.string.image_unreadable)
    val around = row.around(caption = picture.caption != null)
    Column(modifier.padding(start = look.start, end = look.end), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier
                // One element, with its caption.
                .clearAndSetSemantics {
                    text = says
                    role = Role.Image
                    if (pixels is Pixels.Unreadable) stateDescription = unreadable
                    focused = isFocused
                    requestFocus { focus.requestFocus() }
                    onClick(enlarge) { current.touch(false); true }
                }
                .pointerInput(Unit) {
                    touches(within = { true }, { current.gliding() }, onlyGliding = true) { _, _ -> current.touch(true) }
                }
                .takesFocus(focus)
                .clickable(source, indication = null, onClick = { current.touch(false) })
                .focusOutline(palette.ink, isFocused, inside = 2.dp)
                // The room around it answers too, since a formula can be one line tall.
                .padding(around)
                .sizeIn(minWidth = TARGET, minHeight = TARGET - around.calculateTopPadding() - around.calculateBottomPadding()),
            contentAlignment = Alignment.Center,
        ) {
            if (pixels is Pixels.Unreadable) {
                // Its room stays, so that nothing moves.
                Box(Modifier.defaultMinSize(size.width, size.height), contentAlignment = Alignment.Center) {
                    BasicText(unreadable, style = captionStyle(look, null).copy(textAlign = TextAlign.Center))
                }
            } else {
                Box(Modifier.size(size).drawBehind { (pixels as? Pixels.Here)?.let { image(it.bitmap, it.within(this.size.toRect(), picture)) } })
            }
        }
        Caption(picture.caption, picture.captionScripts, look, row.reading.language, row.closes, centered = true, silent = true)
    }
}

/** A formula that is a line of text, which the words of the page can show. */
@Composable
internal fun FormulaRow(row: PageRow.Formula, look: IllustrationLook, modifier: Modifier) {
    val formula = row.block
    val style = readingStyle(look.size, look.large, null).copy(color = LocalPalette.current.ink, textAlign = TextAlign.Center)
    val says = listOfNotNull(readOf(formula.text, formula.scripts), formula.caption?.let { readOf(it, formula.captionScripts) }).joinToString(". ")
    Column(
        modifier.clearAndSetSemantics { text = said(says, row.reading.language) }.padding(start = look.start, end = look.end),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BasicText(
            remember(formula) { scripted(formula.text, formula.scripts) },
            Modifier.padding(row.around(caption = formula.caption != null)),
            style,
        )
        Caption(formula.caption, formula.captionScripts, look, row.reading.language, row.closes, centered = true)
    }
}

/** The room over and under an illustration. Its caption, when it has one, brings what goes under both. */
private fun PageRow.Illustration.around(caption: Boolean) =
    PaddingValues(top = if (opens) AROUND else 0.dp, bottom = if (closes && !caption) AROUND else 0.dp)

/** Under what it is about, in the type of the chapter's note as it is with this size of the text. */
@Composable
internal fun Caption(
    caption: String?,
    scripts: List<Script>,
    look: IllustrationLook,
    language: String,
    closes: Boolean,
    centered: Boolean,
    /** Whether something else says it to a screen reader. */
    silent: Boolean = false,
) {
    if (caption == null) return
    BasicText(
        remember(caption, scripts) { scripted(caption, scripts) },
        Modifier.clearAndSetSemantics { if (!silent) text = said(readOf(caption, scripts), language) }
            .fillMaxWidth().padding(top = 8.dp, bottom = if (closes) AROUND else 0.dp),
        captionStyle(look, language).copy(textAlign = if (centered) TextAlign.Center else TextAlign.Start),
    )
}

/** The type of captions and tables: that of a chapter's note, which grows with the reading text. */
@Composable
internal fun captionStyle(look: IllustrationLook, language: String?): TextStyle {
    val size = with(LocalDensity.current) { (look.size * 0.7778f).toSp() }
    return words(14f, 20f, language = language).copy(color = LocalPalette.current.ink, fontSize = size, lineHeight = size * 1.43f)
}

/** What a picture is for who cannot see it: what it shows and its [caption], or that there is none of it. */
@Composable
internal fun nameOf(image: Image, language: String?, caption: String? = null): AnnotatedString {
    val unnamed = unnamed()
    return remember(image, caption, language, unnamed) {
        val its = listOfNotNull(image.description?.ifBlank { null }, caption).joinToString(". ")
        if (its.isEmpty()) AnnotatedString(unnamed(image)) else said(its, language)
    }
}

/** What an image without a description is called. */
@Composable
internal fun unnamed(): (Image) -> String {
    val formula = stringResource(R.string.formula_undescribed)
    val image = stringResource(R.string.image_undescribed)
    return remember(formula, image) { { if (it.formula) formula else image } }
}

internal fun DrawScope.image(bitmap: ImageBitmap, place: Rect, tint: ColorFilter? = null) {
    drawImage(
        bitmap,
        dstOffset = IntOffset(place.left.roundToInt(), place.top.roundToInt()),
        dstSize = IntSize(place.width.roundToInt().coerceAtLeast(1), place.height.roundToInt().coerceAtLeast(1)),
        colorFilter = tint,
        filterQuality = FilterQuality.Medium,
    )
}

/** A text with its raised and lowered pieces. */
internal fun scripted(text: String, scripts: List<Script>): AnnotatedString = buildAnnotatedString {
    append(text)
    raise(scripts.shownIn(text))
}

/** They are smaller, and moved no further than what makes no line grow. */
internal fun AnnotatedString.Builder.raise(pieces: List<ShownScript>) {
    for (piece in pieces) addStyle(if (piece.raised) RAISED else LOWERED, piece.from, piece.to)
}

private val RAISED = SpanStyle(fontSize = 0.7.em, baselineShift = BaselineShift(0.3f))
private val LOWERED = SpanStyle(fontSize = 0.7.em, baselineShift = BaselineShift(-0.09f))
