package app.awen.reader

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.unit.dp
import app.awen.core.Sentence
import app.awen.core.Shown
import app.awen.core.Span

// Where the words of a sentence are once it is laid out.

/** From the top of the tallest letter to the bottom of the lowest one, from the baseline and in em. Besley says it. */
private const val ASCENT = 1.25f
private const val DESCENT = 0.425f

/** The box of a piece of the text, one for each line it is in. */
internal fun TextLayoutResult.boxes(span: Span, shown: Shown): List<Rect> {
    val from = shown.start(span.from)
    val to = shown.end(span.to).coerceAtMost(layoutInput.text.length)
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

/** The index of the word at [point], or of the nearest one that is not further than [near], and how far it is. */
internal fun TextLayoutResult.wordAt(point: Offset, near: Float, sentence: Sentence, shown: Shown): Pair<Int, Float>? {
    var best: Int? = null
    var least = near
    sentence.words.forEachIndexed { i, word ->
        for (box in boxes(Span(word.from, word.to), shown)) {
            val far = box.distanceTo(point)
            if (far < least || (far == least && best == null)) {
                best = i
                least = far
            }
        }
    }
    return best?.let { it to least }
}

/**
 * The words being looked up, turned over in their place: a patch with the same letters on it, so that none of them
 * moves. [boxes] are theirs in [layout], which is drawn at [topLeft]. An
 * expression can have [images] between its words.
 */
internal fun DrawScope.patches(
    palette: Palette,
    woven: Boolean,
    onVoice: Boolean,
    layout: TextLayoutResult,
    boxes: List<Rect>,
    topLeft: Offset,
    images: ImagesInText?,
) {
    val wider = 2.dp.toPx()
    val line = 1.5.dp.toPx()
    val patch = if (onVoice) palette.ground else palette.voice
    val ink = if (onVoice) palette.ink else palette.voiceInk
    if (boxes.isEmpty()) return
    val all = Path()
    for (box in boxes) {
        val at = box.translate(topLeft)
        val patched = Rect(at.left - wider, at.top, at.right + wider, at.bottom)
        all.addRect(patched)
        drawRect(patch, patched.topLeft, patched.size)
        // The threads are over and under it, and the barlines at its sides.
        if (woven) {
            drawRect(palette.voiceQuiet, patched.topLeft - Offset(0f, line), Size(patched.width, line))
            drawRect(palette.voiceQuiet, patched.bottomLeft, Size(patched.width, line))
        } else {
            drawRect(palette.voiceInk, patched.topLeft - Offset(line, 0f), Size(line, patched.height))
            drawRect(palette.voiceInk, patched.topRight, Size(line, patched.height))
        }
    }
    // The letters once for all of them, since an expression can have many parts in a long sentence.
    clipPath(all) {
        drawText(layout, color = ink, topLeft = topLeft)
        images?.run { draw(ink, topLeft) }
    }
}
