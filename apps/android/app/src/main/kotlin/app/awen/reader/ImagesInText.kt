package app.awen.reader

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import app.awen.core.Image
import app.awen.core.Shown
import java.io.File
import kotlin.math.hypot

// The images inside a sentence. The text only leaves them room, and they are painted after it as the letters are: once on
// the page and again on the block of the voice, which is a copy of the words and would cover them.

/** Half of a small letter of Besley, in em: an image is centered on them. */
private const val MIDDLE = 0.26f

/** The words of a sentence, with room for what goes among them. */
@Composable
internal fun SentenceText(shown: Shown, style: TextStyle, modifier: Modifier, onLayout: (TextLayoutResult) -> Unit) {
    val text = remember(shown) { shown.laidOut() }
    val whole = Modifier.fillMaxWidth().then(modifier)
    if (shown.images.isEmpty()) return BasicText(text, whole, style, onTextLayout = onLayout)
    BoxWithConstraints(whole) {
        val em = with(LocalDensity.current) { style.fontSize.toPx() }
        val width = constraints.maxWidth.toFloat()
        val rooms = remember(shown, em, width) {
            shown.images.withIndex().associate { (i, its) ->
                // Its height is not that of its room, which would move the line.
                val room = Placeholder((its.image.sizeInText(width, em).width / em).em, 0.1.em, PlaceholderVerticalAlign.AboveBaseline)
                "$i" to InlineTextContent(room) {}
            }
        }
        BasicText(text, Modifier.fillMaxWidth(), style, onTextLayout = onLayout, inlineContent = rooms)
    }
}

private fun Shown.laidOut(): AnnotatedString = buildAnnotatedString {
    var at = 0
    images.forEachIndexed { i, its ->
        append(text.substring(at, its.at))
        appendInlineContent("$i", Shown.IMAGE.toString())
        at = its.at + 1
    }
    append(text.substring(at))
    raise(scripts)
}

/** Where each image of a sentence is, in the order of [Shown.images]. */
internal fun TextLayoutResult.imageBoxes(shown: Shown): List<Rect> {
    if (shown.images.isEmpty()) return emptyList()
    val em = with(layoutInput.density) { layoutInput.style.fontSize.toPx() }
    return shown.images.mapIndexed { i, its ->
        val room = placeholderRects.getOrNull(i) ?: return@mapIndexed Rect.Zero
        val middle = getLineBaseline(getLineForOffset(its.at)) - MIDDLE * em
        // The room is as wide as the image, and its height follows.
        val high = its.image.sizeInText(Float.MAX_VALUE, em).let { it.height * room.width / it.width }
        Rect(room.left, middle - high / 2, room.right, middle + high / 2)
    }
}

/** The index of the image nearest to [point], and how far it is, when that is not more than [near]. */
internal fun TextLayoutResult.imageAt(point: Offset, near: Float, shown: Shown): Pair<Int, Float>? =
    imageBoxes(shown).mapIndexed { i, box -> i to box.distanceTo(point) }.filter { it.second <= near }.minByOrNull { it.second }

internal fun Rect.distanceTo(point: Offset) =
    hypot(maxOf(left - point.x, 0f, point.x - right), maxOf(top - point.y, 0f, point.y - bottom))

/** The images of a sentence once they are open, to be painted over its words. */
internal class ImagesInText(private val boxes: List<Rect>, private val pixels: List<State<Pixels>>, private val images: List<Image>) {
    /** With the words at [topLeft], in their [ink]. */
    fun DrawScope.draw(ink: Color, topLeft: Offset) {
        boxes.forEachIndexed { i, box ->
            when (val its = pixels[i].value) {
                is Pixels.Here ->
                    image(its.bitmap, its.within(box.translate(topLeft), images[i]), if (images[i].drawing) ColorFilter.tint(ink) else null)
                // There is no room to say it.
                Pixels.Unreadable -> drawRect(ink, box.topLeft + topLeft, box.size, style = Stroke(1.dp.toPx()))
                Pixels.Waiting -> {}
            }
        }
    }
}

/** Null without images, or before the sentence is laid out. */
@Composable
internal fun imagesIn(row: PageRow.Line, layout: TextLayoutResult?): ImagesInText? {
    val shown = row.shown
    if (layout == null || shown.images.isEmpty()) return null
    val palette = LocalPalette.current
    val boxes = remember(layout, shown) { layout.imageBoxes(shown) }
    val pixels = shown.images.mapIndexed { i, its ->
        key(i) {
            val coloring = if (its.image.drawing) Coloring.Mask else its.image.coloring(palette)
            pixelsOf(File(row.reading.folder, its.image.image), boxes[i].size, coloring)
        }
    }
    return remember(boxes, pixels) { ImagesInText(boxes, pixels, shown.images.map { it.image }) }
}
