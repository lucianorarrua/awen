package app.awen.reader

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.scale
import app.awen.core.Image
import java.io.File
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.withContext

// The images of a chapter: how much room each takes, and its pixels in the colors of the page.

/** What is done to the colors of an image. DESIGN.md has the formulas. */
internal sealed interface Coloring {
    /** A drawing, whose ink and ground become those of the page. */
    data class Drawing(val ground: Int, val ink: Int) : Coloring

    /** A drawing among the words, of which only its darkness is left, to be painted as the letters are. */
    data object Mask : Coloring

    /** A photograph or a chart in the dark, which cannot be a bright area. It keeps at [least] this part of its light. */
    data class Dimmed(val least: Float) : Coloring

    /** A photograph as it is. */
    data object Plain : Coloring
}

/** What it says can be read on the page too, and better once it is [enlarged]. */
internal fun Image.coloring(palette: Palette, enlarged: Boolean = false): Coloring = when {
    drawing -> Coloring.Drawing(palette.ground.toArgb(), palette.ink.toArgb())
    palette.isDark -> Coloring.Dimmed(if (enlarged) MAX_DIM else LEAST_DIM)
    else -> Coloring.Plain
}

/** Whether it is one of those for the dark, which the reader can choose whatever the phone has. */
internal val Palette.isDark get() = ground.luminance() < ink.luminance()

/** Its size in its own pixels, before it is opened. One that is absent or cannot be true is taken to be of 4 by 3. */
internal fun Image.pixels(): Size? {
    val (width, height) = (width ?: 0) to (height ?: 0)
    return Size(width.toFloat(), height.toFloat()).takeIf { width in 1..MAX_SIDE && height in 1..MAX_SIDE }
}

internal val UNKNOWN = Size(4f, 3f)

/** Its size on a page of [width], at most half a screen tall, with letters of [em]. One of its pixels is never larger than a [dp]. */
internal fun Image.sizeOnPage(width: Float, half: Float, em: Float, dp: Float): Size {
    val pixels = pixels()
    val natural = when {
        pixels == null -> Float.MAX_VALUE
        formula && perEm() != null -> em / perEm()!!
        else -> dp
    }
    val its = pixels ?: UNKNOWN
    return its * minOf(natural, width / its.width, half / its.height)
}

/** Its size among letters of [em], in a line of [width]. */
internal fun Image.sizeInText(width: Float, em: Float): Size {
    val its = pixels() ?: UNKNOWN
    val tall = perEm()?.let { its.height / it } ?: TALL_EM
    return its * minOf(tall.coerceAtMost(TALLEST_EM) * em / its.height, width / its.width)
}

private fun Image.perEm() = pixelsPerEm?.takeIf { it.isFinite() && it > 0 }

/** What is known of an image that was asked for. */
internal sealed interface Pixels {
    data object Waiting : Pixels

    /** [whole] is the size of its file, which [bitmap] can be smaller than, and in another proportion. */
    class Here(val bitmap: ImageBitmap, val whole: Size) : Pixels {
        /** Where it goes in the room of an [image]: all of it, unless nothing said before which shape it has. */
        fun within(room: Rect, image: Image): Rect {
            if (image.pixels() != null) return room
            val its = whole * minOf(room.width / whole.width, room.height / whole.height)
            return Rect(room.center - Offset(its.width / 2, its.height / 2), its)
        }
    }

    data object Unreadable : Pixels
}

/** Opens images away from the main thread, no larger than they are drawn, and keeps the last ones up to some bytes. */
internal class Images(
    @OptIn(ExperimentalCoroutinesApi::class) private val opener: CoroutineDispatcher = Dispatchers.IO.limitedParallelism(2),
    bytes: Int = CACHE_BYTES,
) {
    private data class Key(val file: File, val width: Int, val height: Int, val coloring: Coloring)

    private val kept = object : LruCache<Key, Pixels.Here>(bytes) {
        override fun sizeOf(key: Key, value: Pixels.Here) = value.bitmap.width * value.bitmap.height * 4
    }

    private fun key(file: File, size: Size, coloring: Coloring) =
        Key(file, ceil(size.width).toInt().coerceAtLeast(1), ceil(size.height).toInt().coerceAtLeast(1), coloring)

    fun atHand(file: File, size: Size, coloring: Coloring): Pixels = kept[key(file, size, coloring)] ?: Pixels.Waiting

    /** With [keep] it is at hand afterwards. */
    suspend fun open(file: File, size: Size, coloring: Coloring, keep: Boolean = true): Pixels {
        val key = key(file, size, coloring)
        kept[key]?.let { return it }
        val its = withContext(opener) { openImage(file, key.width, key.height, coloring) } ?: return Pixels.Unreadable
        return its.also { if (keep) kept.put(key, it) }
    }

    private companion object {
        /** About ten pictures as wide as the screen. */
        const val CACHE_BYTES = 48 * 1024 * 1024
    }
}

internal val LocalImages = staticCompositionLocalOf<Images> { error("No images here") }

/** An image as it is drawn with this [size] in pixels. Another coloring takes the place of the one before once it is ready. */
@Composable
internal fun pixelsOf(file: File, size: Size, coloring: Coloring): State<Pixels> {
    val images = LocalImages.current
    val first = remember { images.atHand(file, size, coloring) }
    return produceState(first, images, file, size, coloring) { value = images.open(file, size, coloring) }
}

/**
 * How many times smaller to read an image of [wide] by [high] that is drawn as [width] by [height]. The sides can be in
 * another proportion than what the package says, and it is drawn in that one. More times when it could not be held.
 */
internal fun sampleOf(wide: Int, high: Int, width: Int, height: Int): Int {
    var times = Integer.highestOneBit(minOf(wide / width, high / height).coerceAtLeast(1))
    while ((wide / times).toLong() * (high / times) > MOST_PIXELS) times *= 2
    return times
}

/** Null when it cannot be. It is at most [width] by [height]. */
internal fun openImage(file: File, width: Int, height: Int, coloring: Coloring): Pixels.Here? = try {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    val (wide, high) = options.outWidth to options.outHeight
    if (wide <= 0 || high <= 0) {
        null
    } else {
        options.inSampleSize = sampleOf(wide, high, width, height)
        options.inJustDecodeBounds = false
        // Its colors can then be changed where they are, without a copy as large as it is.
        options.inMutable = coloring != Coloring.Plain
        BitmapFactory.decodeFile(file.path, options)
            ?.let { if (it.width > width || it.height > height) it.scale(minOf(it.width, width), minOf(it.height, height)) else it }
            ?.let { color(it, coloring) }
            ?.let { Pixels.Here(it.asImageBitmap(), Size(wide.toFloat(), high.toFloat())) }
    }
} catch (_: OutOfMemoryError) {
    null
}

/** Null when there is no room for a copy of it. */
private fun color(image: Bitmap, coloring: Coloring): Bitmap? {
    if (coloring == Coloring.Plain) return image
    val change = when (coloring) {
        is Coloring.Drawing -> inkOf(coloring.ground, coloring.ink, lit = image.isDark())
        Coloring.Mask -> Recolor { pixel -> ((pixel ushr 24) * (1 - lightness(pixel))).roundToInt() shl 24 }
        is Coloring.Dimmed -> {
            val factor = dimOf(image, 0, 0, image.width, image.height).coerceAtLeast(coloring.least)
            val dimmed = IntArray(256) { (it * factor).roundToInt() }
            Recolor { pixel -> argb(pixel ushr 24, dimmed[pixel shr 16 and 255], dimmed[pixel shr 8 and 255], dimmed[pixel and 255]) }
        }
    }
    val result = if (image.isMutable && image.config == Bitmap.Config.ARGB_8888) image else image.copy(Bitmap.Config.ARGB_8888, true) ?: return null
    result.setHasAlpha(true)
    // Row by row, so that a large image does not take its size twice more.
    val row = IntArray(result.width)
    for (y in 0 until result.height) {
        result.getPixels(row, 0, row.size, 0, y, row.size, 1)
        for (x in row.indices) if (row[x] ushr 24 != 0) row[x] = change.of(row[x])
        result.setPixels(row, 0, row.size, 0, y, row.size, 1)
    }
    return result
}

/**
 * Whether its own ground is dark, as in the picture of a terminal. What can be seen through has that of the page, and a
 * strong color is not dark: it would end as light as the white that is written on it.
 */
private fun Bitmap.isDark(): Boolean {
    val row = IntArray(width)
    val pixels = width.toLong() * height
    var light = 0L
    var clear = 0L
    for (y in 0 until height) {
        getPixels(row, 0, width, 0, y, width, 1)
        for (pixel in row) {
            light += maxOf(pixel shr 16 and 255, pixel shr 8 and 255, pixel and 255)
            clear += 255 - (pixel ushr 24)
        }
        if (clear > 255 * 0.02 * pixels) return false
    }
    return light < 255 * 0.4 * pixels
}

/** Gives each pixel another color. */
internal fun interface Recolor {
    fun of(pixel: Int): Int
}

/** From 0 to 1, of a color in sRGB. */
private fun lightness(pixel: Int) =
    (0.2126f * (pixel shr 16 and 255) + 0.7152f * (pixel shr 8 and 255) + 0.0722f * (pixel and 255)) / 255

/**
 * What a pixel of a drawing becomes on a page with this [ground] and [ink]: black is the ink, white is the ground, and a
 * color keeps part of what makes it one. Its smallest channel counts three times, or a light color could not be told
 * from the ground. One that is [lit] has light on a dark
 * ground of its own: black is the darker of both, white the lighter, and the largest channel is what counts.
 */
internal fun inkOf(ground: Int, ink: Int, lit: Boolean = false): Recolor {
    val turned = lit && lightness(ground) < lightness(ink)
    val from = IntArray(3) { (if (turned) ground else ink) shr (16 - 8 * it) and 255 }
    val to = IntArray(3) { (if (turned) ink else ground) shr (16 - 8 * it) and 255 }
    return Recolor { pixel ->
        val light = lightness(pixel)
        val red = pixel shr 16 and 255
        val green = pixel shr 8 and 255
        val blue = pixel and 255
        val counts = if (lit) maxOf(red, green, blue) else minOf(red, green, blue)
        val place = (light + 3 * counts / 255f) / 4
        fun channel(i: Int): Int {
            val own = (pixel shr (16 - 8 * i) and 255) / 255f
            return (from[i] + (to[i] - from[i]) * place + 255 * KEPT_COLOR * (own - light)).roundToInt().coerceIn(0, 255)
        }
        argb(pixel ushr 24, channel(0), channel(1), channel(2))
    }
}

private fun argb(alpha: Int, red: Int, green: Int, blue: Int) = alpha shl 24 or (red shl 16) or (green shl 8) or blue

private const val KEPT_COLOR = 0.4f

/** The side of an image beyond which its package cannot be right. */
private const val MAX_SIDE = 20_000

/** What is read of an image at most, which is the largest that the pipeline packs. */
private const val MOST_PIXELS = 4096L * 4096

/** What is left of a light figure in the dark at least: black on its white is then 4.56 to 1. */
private const val LEAST_DIM = 0.46f

/** How tall an image in a sentence is when nothing says it, and at most, in em. A line is 1.5556. */
private const val TALL_EM = 1.2f
private const val TALLEST_EM = 1.5f
