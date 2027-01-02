package app.awen.reader

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import java.io.File
import kotlin.math.pow

/** Decoded no larger than the screen needs, whatever the size of the image in the package. Null when it cannot be. */
fun decodeCover(file: File): Bitmap? = try {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    // It fills its width, so a very tall image is only as wide as its height allows.
    val times = maxOf(options.outWidth / COVER_WIDTH, options.outHeight / MAX_HEIGHT, 1)
    options.inSampleSize = Integer.highestOneBit(times)
    options.inJustDecodeBounds = false
    BitmapFactory.decodeFile(file.path, options)
} catch (_: OutOfMemoryError) {
    null
}

/** What the brightness of this cover is multiplied by in the dark: DESIGN.md has the formula. */
fun coverDim(file: File): Float? = decodeCover(file)?.let(::dimOf)

internal fun dimOf(cover: Bitmap): Float {
    // The part that is drawn: 2:3, around the center.
    val width = minOf(cover.width, (cover.height * 2 / 3).coerceAtLeast(1))
    val height = minOf(cover.height, (cover.width * 3 / 2).coerceAtLeast(1))
    return dimOf(cover, (cover.width - width) / 2, (cover.height - height) / 2, width, height)
}

/** The same for a part of any image, where what is transparent counts for nothing. */
internal fun dimOf(image: Bitmap, left: Int, top: Int, width: Int, height: Int): Float {
    var light = 0.0
    var seen = 0L
    val row = IntArray(width)
    for (y in top until top + height) {
        image.getPixels(row, 0, width, left, y, width, 1)
        for (pixel in row) {
            val alpha = Color.alpha(pixel)
            light += alpha * (0.2126 * LINEAR[Color.red(pixel)] + 0.7152 * LINEAR[Color.green(pixel)] + 0.0722 * LINEAR[Color.blue(pixel)])
            seen += alpha
        }
    }
    if (seen == 0L) return MAX_DIM
    val mean = light / seen
    val grey = if (mean <= 0.0031308) mean * 12.92 else 1.055 * mean.pow(1 / 2.4) - 0.055
    return minOf(MAX_DIM.toDouble(), 0.25 / grey).toFloat()
}

/** What a cover keeps of its brightness in the dark at most, and when its factor is not known. */
const val MAX_DIM = 0.65f

private const val COVER_WIDTH = 300
private const val MAX_HEIGHT = 1800

/** From sRGB to linear light. */
private val LINEAR = DoubleArray(256) {
    val c = it / 255.0
    if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
}
