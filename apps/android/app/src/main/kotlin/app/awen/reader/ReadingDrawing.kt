package app.awen.reader

import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageShader
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import kotlin.math.roundToInt

// What the Bindings and the icons of the reading screen draw. DESIGN.md has the shapes.

/** An icon on a grid of 24, as design/js/reader.js has it. The solid ones are filled. */
internal class Icon(data: String, val solid: Boolean = false) {
    val path: Path = PathParser().parsePathString(data).toPath()

    companion object {
        val PLAY = Icon("M7 4.8v14.4a.6.6 0 0 0 .92.5l11.1-7.2a.6.6 0 0 0 0-1L7.92 4.3A.6.6 0 0 0 7 4.8Z", solid = true)
        val PAUSE = Icon("M7 5h3v14H7zM14 5h3v14h-3z", solid = true)

        val SETTINGS = Icon(
            "M4 8h9M19 8h1M4 16h1M11 16h9M18.6 8a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 1 1 5.2 0M10.6 16a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 1 1 5.2 0",
        )

        // The rest come from Lucide (ISC license).
        val REPEAT = Icon("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5")
        val TRANSLATE = Icon("M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6")
        val SPEAKER = Icon(
            "M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416" +
                "a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z",
        )

        /** The waves of the sound that leaves the speaker. */
        val WAVES = listOf(Icon("M16 9a5 5 0 0 1 0 6"), Icon("M19.364 18.364a9 9 0 0 0 0-12.728"))

        /** A bookmark, which is filled once the word is saved. */
        val SAVE = Icon(
            "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z",
        )
        val UP = Icon("M12 19V5M5 12l7-7 7 7")
        val DOWN = Icon("M12 5v14M19 12l-7 7-7-7")
        val BACK = Icon("M19 12H5M12 19l-7-7 7-7")
    }
}

internal fun DrawScope.icon(icon: Icon, color: Color, topLeft: Offset, side: Float) = translate(topLeft.x, topLeft.y) {
    scale(side / 24, pivot = Offset.Zero) {
        if (icon.solid) drawPath(icon.path, color)
        drawPath(icon.path, color, style = Stroke(if (icon.solid) 1.2f else 1.8f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** The stepped half diamonds of a blanket, as threads. This is the lower edge. */
private val THREADS = listOf(
    "################",
    ".######..######.",
    "..####....####..",
    "...###.##.###...",
    "....##.##.##....",
    ".....#....#.....",
)

/** One tile of an edge, a whole number of pixels per thread so that all are equally thick. */
internal class Edge(threads: List<String>, thread: Int) {
    private val width = threads.first().length * thread
    private val height = threads.size * thread
    private val brush: ShaderBrush

    init {
        val bitmap = createBitmap(width, height)
        val canvas = Canvas(bitmap)
        val paint = Paint().apply { color = android.graphics.Color.WHITE }
        threads.forEachIndexed { row, line ->
            line.forEachIndexed { column, cell ->
                if (cell == '#') {
                    canvas.drawRect(
                        (column * thread).toFloat(),
                        (row * thread).toFloat(),
                        ((column + 1) * thread).toFloat(),
                        ((row + 1) * thread).toFloat(),
                        paint,
                    )
                }
            }
        }
        brush = ShaderBrush(ImageShader(bitmap.asImageBitmap(), TileMode.Repeated, TileMode.Clamp))
    }

    /** Repeats the tile from [left] to [right], one tile centered on them or starting at [left]. */
    fun DrawScope.draw(color: Color, left: Float, right: Float, top: Float, centered: Boolean = true) {
        val start = if (centered) left + (right - left - width) / 2 else left
        // The tile is placed by moving the canvas, and the rectangle reaches back to [left].
        translate(start.roundToInt().toFloat(), top.roundToInt().toFloat()) {
            drawRect(
                brush,
                Offset(left - start.roundToInt(), 0f),
                Size(right - left, height.toFloat()),
                colorFilter = ColorFilter.tint(color),
            )
        }
    }
}

/** The two edges of the woven Binding, with threads of [thread]. */
internal class Edges(density: Density, thread: Dp) {
    private val pixels = with(density) { thread.toPx() }.roundToInt().coerceAtLeast(1)
    val down = Edge(THREADS, pixels)
    val up = Edge(THREADS.reversed(), pixels)
    val height = THREADS.size * pixels
}

/** The block of the voice, from [top] to [bottom]: a band of the blanket, or a bar of music. */
internal fun DrawScope.voiceBlock(
    palette: Palette,
    woven: Edges?,
    left: Float,
    right: Float,
    top: Float,
    bottom: Float,
) {
    val height = bottom - top
    drawRect(palette.voice, Offset(left, top), Size(right - left, height))
    if (woven != null) {
        val line = 1.5.dp.toPx()
        val gap = 1.dp.toPx()
        drawRect(palette.voiceQuiet, Offset(left, top - gap), Size(right - left, line))
        drawRect(palette.voiceQuiet, Offset(left, bottom + gap - line), Size(right - left, line))
        with(woven.up) { draw(palette.edge, left, right, top - gap - woven.height) }
        with(woven.down) { draw(palette.edge, left, right, bottom + gap) }
    } else {
        barlines(palette.voiceInk, left, right, top, height)
    }
}

/** A barline on the left and a double one on the right, inside [left] and [right]. */
internal fun DrawScope.barlines(color: Color, left: Float, right: Float, top: Float, height: Float) {
    val thin = 1.5.dp.toPx()
    drawRect(color, Offset(left, top), Size(2.dp.toPx(), height))
    drawRect(color, Offset(right - 5.dp.toPx(), top), Size(thin, height))
    drawRect(color, Offset(right - thin, top), Size(thin, height))
}

/** The chapter line of the dock, with [share] of the chapter heard. Only its last mark is bright. */
internal fun DrawScope.chapterLine(palette: Palette, woven: Edges?, marks: Int, share: Float) {
    if (woven != null) {
        val step = 16.dp.toPx()
        val done = if (share >= 1f) size.width else (share * size.width / step).toInt() * step
        fun part(color: Color, from: Float, to: Float) {
            if (to <= from) return
            clipRect(from, 0f, to, size.height) {
                with(woven.up) { draw(color, 0f, size.width, 0f, centered = false) }
                with(woven.down) { draw(color, 0f, size.width, woven.height.toFloat(), centered = false) }
            }
        }
        part(palette.heard, 0f, done - step)
        part(palette.lit, maxOf(0f, done - step), done)
        part(palette.unheard, done, size.width)
    } else {
        barlines(palette.lit, 0f, size.width, 0f, size.height)
        val from = 10.dp.toPx()
        val width = size.width - 13.dp.toPx() - from
        val gap = 3.dp.toPx()
        val step = (width + gap) / marks
        val done = (share.coerceIn(0f, 1f) * marks).toInt()
        for (mark in 0 until marks) {
            val color = when {
                mark == done - 1 -> palette.lit
                mark < done -> palette.heard
                else -> palette.unheard
            }
            val height = if (mark % 4 == 0) 14.dp.toPx() else 6.dp.toPx()
            drawRect(color, Offset(from + mark * step, (size.height - height) / 2), Size(step - gap, height))
        }
    }
}
