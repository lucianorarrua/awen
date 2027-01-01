package app.awen.reader

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.unit.dp
import app.awen.core.Lookups
import app.awen.core.Sentence
import app.awen.core.Span
import kotlin.math.hypot

// Where the words of a sentence are once it is laid out.

/** From the top of the tallest letter to the bottom of the lowest one, from the baseline and in em. Besley says it. */
private const val ASCENT = 1.25f
private const val DESCENT = 0.425f

/** The box of a piece of the text, one for each line it is in. */
internal fun TextLayoutResult.boxes(span: Span, lookups: Lookups): List<Rect> {
    val from = lookups.offset(span.from)
    val to = lookups.offset(span.to).coerceAtMost(layoutInput.text.length)
    if (from >= to) return emptyList()
    val em = with(layoutInput.density) { layoutInput.style.fontSize.toPx() }
    return (getLineForOffset(from)..getLineForOffset(to - 1)).mapNotNull { line ->
        val start = maxOf(from, getLineStart(line))
        val end = minOf(to, getLineEnd(line, visibleEnd = true))
        if (start >= end) return@mapNotNull null
        val first = getBoundingBox(start)
        val last = getBoundingBox(end - 1)
        val baseline = getLineBaseline(line)
        Rect(minOf(first.left, last.left), baseline - ASCENT * em, maxOf(first.right, last.right), baseline + DESCENT * em)
    }
}

/** The index of the word at [point], or of the nearest one that is not further than [near]. */
internal fun TextLayoutResult.wordAt(point: Offset, near: Float, sentence: Sentence, lookups: Lookups): Int? {
    var best: Int? = null
    var least = near
    sentence.words.forEachIndexed { i, word ->
        for (box in boxes(Span(word.from, word.to), lookups)) {
            val far = hypot(
                maxOf(box.left - point.x, 0f, point.x - box.right),
                maxOf(box.top - point.y, 0f, point.y - box.bottom),
            )
            if (far < least || (far == least && best == null)) {
                best = i
                least = far
            }
        }
    }
    return best
}

/**
 * The words being looked up, turned over in their place: a patch with the same letters on it, so that none of them
 * moves. [boxes] are theirs in [layout], which is drawn at [topLeft].
 */
internal fun DrawScope.patches(
    palette: Palette,
    woven: Boolean,
    onVoice: Boolean,
    layout: TextLayoutResult,
    boxes: List<Rect>,
    topLeft: Offset,
) {
    val wider = 2.dp.toPx()
    val line = 1.5.dp.toPx()
    val patch = if (onVoice) palette.ground else palette.voice
    val ink = if (onVoice) palette.ink else palette.voiceInk
    for (box in boxes) {
        val at = box.translate(topLeft)
        val left = at.left - wider
        val right = at.right + wider
        fun bar(color: Color, x: Float, y: Float, width: Float, height: Float) =
            drawRect(color, Offset(x, y), Size(width, height))
        bar(patch, left, at.top, right - left, at.height)
        clipRect(left, at.top, right, at.bottom) { drawText(layout, color = ink, topLeft = topLeft) }
        if (woven) {
            bar(palette.voiceQuiet, left, at.top - line, right - left, line)
            bar(palette.voiceQuiet, left, at.bottom, right - left, line)
        } else {
            bar(palette.voiceInk, left - line, at.top, line, at.height)
            bar(palette.voiceInk, right, at.top, line, at.height)
        }
    }
}
