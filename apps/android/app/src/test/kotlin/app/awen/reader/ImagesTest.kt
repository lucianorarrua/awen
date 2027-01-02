package app.awen.reader

import android.graphics.Bitmap
import android.graphics.Color
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.get
import androidx.core.graphics.set
import app.awen.core.PaletteName
import app.awen.core.SentenceImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs
import kotlin.math.pow

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ImagesTest {
    @get:Rule
    val folder = TemporaryFolder()

    private fun file(width: Int, height: Int, format: Bitmap.CompressFormat = Bitmap.CompressFormat.PNG, color: (Int, Int) -> Int): File {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        for (x in 0 until width) for (y in 0 until height) bitmap[x, y] = color(x, y)
        return folder.newFile().also { file -> file.outputStream().use { bitmap.compress(format, 100, it) } }
    }

    private fun contrast(a: Int, b: Int): Double {
        fun light(color: Int) = listOf(Color.red(color) to 0.2126, Color.green(color) to 0.7152, Color.blue(color) to 0.0722).sumOf { (c, part) ->
            val s = c / 255.0
            part * (if (s <= 0.04045) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4))
        }
        val (high, low) = listOf(light(a), light(b)).sortedDescending()
        return (high + 0.05) / (low + 0.05)
    }

    private val palettes = PaletteName.entries.flatMap { listOf(paletteOf(it, false), paletteOf(it, true)) }

    @Test
    fun `a drawing takes the ink and the ground of the page, and its colors can be seen on both`() {
        val colors = listOf(0xFF0000, 0x00FF00, 0x0000FF, 0xFFFF00, 0x00FFFF, 0xFF00FF, 0xFF8000, 0x1F77B4, 0xFF7F0E, 0x2CA02C, 0xD62728)
        for (palette in palettes) {
            val ground = palette.ground.toArgb()
            val change = inkOf(ground, palette.ink.toArgb())
            assertEquals(palette.ink.toArgb(), change.of(Color.BLACK))
            assertEquals(ground, change.of(Color.WHITE))
            for (color in colors) {
                val its = change.of(Color.BLACK or color)
                assertTrue("${color.toString(16)} on $palette", contrast(its, ground) >= 3)
            }
            assertEquals("what it lets through stays", 0x40, change.of(0x40000000) ushr 24)
        }
    }

    @Test
    fun `an image is opened no larger than it is drawn`() {
        val large = file(1000, 600) { x, _ -> if (x < 500) Color.BLACK else Color.WHITE }

        val opened = openImage(large, 100, 60, Coloring.Drawing(Color.YELLOW, Color.BLUE))!!.bitmap.asAndroidBitmap()

        assertEquals(100 to 60, opened.width to opened.height)
        assertEquals(Color.BLUE, opened[10, 30])
        assertEquals(Color.YELLOW, opened[90, 30])
        // It is not made larger either.
        assertEquals(1000, openImage(large, 3000, 1800, Coloring.Plain)!!.bitmap.asAndroidBitmap().width)
    }

    @Test
    fun `among the words only how dark a drawing is counts, also in one with a white ground`() {
        val opaque = file(4, 1, Bitmap.CompressFormat.JPEG) { _, _ -> Color.WHITE }
        val clear = file(3, 1) { x, _ -> listOf(Color.TRANSPARENT, Color.BLACK, Color.WHITE)[x] }

        assertTrue((openImage(opaque, 4, 1, Coloring.Mask)!!.bitmap.asAndroidBitmap()[1, 0] ushr 24) <= 2)
        val mask = openImage(clear, 3, 1, Coloring.Mask)!!.bitmap.asAndroidBitmap()
        assertEquals(listOf(0, 255, 0), (0..2).map { mask[it, 0] ushr 24 })
    }

    @Test
    fun `a drawing on a dark ground keeps it in both themes, and its colors can be seen there`() {
        val colors = listOf(0xFF0000, 0x00FF00, 0x0000FF, 0xFFFF00, 0x00FFFF, 0xFF00FF, 0xFF8000, 0xFFFFFF)
        val screen = file(40, 20) { x, y -> if (y == 10 && x < colors.size) Color.BLACK or colors[x] else Color.BLACK }
        val woodcut = file(40, 20) { x, _ -> if (x < 4) Color.TRANSPARENT else Color.BLACK }
        for (palette in palettes) {
            val drawing = Coloring.Drawing(palette.ground.toArgb(), palette.ink.toArgb())
            fun opened(file: File) = openImage(file, 40, 20, drawing)!!.bitmap.asAndroidBitmap()
            val (dark, light) = if (palette.isDark) drawing.ground to drawing.ink else drawing.ink to drawing.ground
            assertEquals(dark, opened(screen)[20, 2])
            assertEquals(light, opened(screen)[7, 10])
            assertEquals("the page is its ground", drawing.ink, opened(woodcut)[20, 2])
            for (x in colors.indices) assertTrue("${colors[x].toString(16)} on $palette", contrast(opened(screen)[x, 10], dark) >= 3)
        }
    }

    @Test
    fun `white on the strong color of a sign can be read`() {
        for (color in listOf(0x0000FF, 0xC80000, 0x007F00)) {
            val sign = file(40, 20) { x, y -> if (y == 10 && x < 8) Color.WHITE else Color.BLACK or color }
            for (palette in palettes) {
                val its = openImage(sign, 40, 20, Coloring.Drawing(palette.ground.toArgb(), palette.ink.toArgb()))!!.bitmap.asAndroidBitmap()
                assertTrue("${color.toString(16)} on $palette", contrast(its[3, 10], its[20, 2]) >= 4.5)
            }
        }
    }

    private val photograph = SentenceImage(0, "x.jpg", 4, 4)

    @Test
    fun `a photograph keeps its colors in the light and is dimmed in the dark`() {
        val light = file(4, 4) { _, _ -> Color.WHITE }
        val dark = file(4, 4) { _, _ -> Color.rgb(40, 40, 40) }
        fun red(file: File, coloring: Coloring) = Color.red(openImage(file, 4, 4, coloring)!!.bitmap.asAndroidBitmap()[1, 1])

        for (palette in palettes) {
            val onPage = photograph.coloring(palette)
            val whole = photograph.coloring(palette, enlarged = true)
            assertEquals(if (palette.isDark) 117 else 255, red(light, onPage))
            assertEquals(if (palette.isDark) 166 else 255, red(light, whole))
            assertEquals(if (palette.isDark) 26 else 40, red(dark, onPage))
        }
    }

    @Test
    fun `what is written on a light figure can be read in the dark`() {
        val chart = file(20, 20) { x, _ -> if (x == 3) Color.BLACK else Color.WHITE }
        for (palette in palettes) {
            val its = openImage(chart, 20, 20, photograph.coloring(palette))!!.bitmap.asAndroidBitmap()
            assertTrue("on $palette", contrast(its[3, 3], its[10, 10]) >= 4.5)
        }
    }

    @Test
    fun `an image larger than any that can be right is not decoded whole`() {
        assertEquals(1, sampleOf(4096, 4096, 4096, 4096))
        assertEquals(2, sampleOf(8000, 8000, 4096, 4096))
        assertEquals(4, sampleOf(8000, 8000, 2000, 2000))
        // Of another shape than it said.
        assertEquals(2, sampleOf(20_000, 1_000, 700, 700))
        assertEquals(16, sampleOf(60_000, 60_000, 60_000, 60_000))
    }

    @Test
    fun `a file that is not an image, or is not there, is unreadable and nothing more`() = runBlocking {
        val images = Images(Dispatchers.Unconfined)
        val broken = folder.newFile().apply { writeText("not an image") }

        assertNull(openImage(broken, 10, 10, Coloring.Plain))
        assertSame(Pixels.Unreadable, images.open(File(folder.root, "gone.png"), Size(10f, 10f), Coloring.Plain))
    }

    @Test
    fun `what was opened is at hand until others take its bytes`() = runBlocking {
        val images = Images(Dispatchers.Unconfined, bytes = 2 * 10 * 10 * 4)
        val files = List(3) { file(10, 10) { _, _ -> Color.RED } }
        val size = Size(10f, 10f)
        for (file in files) images.open(file, size, Coloring.Plain)

        assertSame(Pixels.Waiting, images.atHand(files[0], size, Coloring.Plain))
        assertTrue(images.atHand(files[2], size, Coloring.Plain) is Pixels.Here)
        images.open(files[0], size, Coloring.Plain, keep = false)
        assertSame(Pixels.Waiting, images.atHand(files[0], size, Coloring.Plain))
    }

    private fun image(width: Int?, height: Int?, formula: Boolean = false, perEm: Float? = null) =
        SentenceImage(0, "x.png", width, height, formula = formula, pixelsPerEm = perEm)

    @Test
    fun `a picture is never larger than its pixels, the page or half of the screen, and a formula follows the text`() {
        fun on(image: SentenceImage, em: Float = 18f) = image.sizeOnPage(width = 300f, half = 400f, em, dp = 1f)

        assertEquals(Size(120f, 60f), on(image(120, 60)))
        assertEquals(Size(300f, 150f), on(image(1200, 600)))
        assertEquals(Size(40f, 400f), on(image(100, 1000)))
        assertEquals(Size(180f, 36f), on(image(480, 96, formula = true, perEm = 48f)))
        assertEquals(Size(300f, 60f), on(image(480, 96, formula = true, perEm = 48f), em = 36f))
        // Without a size that can be true.
        for (image in listOf(image(null, null), image(0, 5), image(-3, 5), image(2_000_000, 5))) assertEquals(Size(300f, 225f), on(image))
        assertEquals(Size(50f, 40f), on(image(50, 40, formula = true, perEm = Float.NaN)))
    }

    @Test
    fun `among the words an image follows their size, up to one line and the width of the page`() {
        fun within(image: SentenceImage, width: Float = 300f) = image.sizeInText(width, em = 20f)

        fun same(expected: Size, its: Size) = assertTrue("$its", abs(expected.width - its.width) < 0.01f && abs(expected.height - its.height) < 0.01f)
        same(Size(40f, 20f), within(image(96, 48, perEm = 48f)))
        same(Size(30f, 30f), within(image(200, 200, perEm = 48f)))
        same(Size(48f, 24f), within(image(200, 100)))
        same(Size(100f, 5f), within(image(2000, 100, perEm = 48f), width = 100f))
    }

    @Test
    fun `the widest columns are narrowed when that makes a table fit, and not under a word`() {
        fun fitted(natural: List<Int>, needed: List<Int>, room: Int) = fitted(natural.toIntArray(), needed.toIntArray(), room).toList()

        assertEquals(listOf(50, 60), fitted(listOf(50, 60), listOf(10, 10), 200))
        assertEquals(listOf(50, 150), fitted(listOf(50, 180), listOf(10, 10), 200))
        assertEquals(listOf(40, 80, 80), fitted(listOf(40, 90, 180), listOf(30, 50, 50), 200))
        // It would not fit in any way, or only in columns too narrow to read.
        assertEquals(listOf(180, 180), fitted(listOf(180, 180), listOf(150, 150), 200))
        assertEquals(List(6) { 180 }, fitted(List(6) { 180 }, List(6) { 10 }, 200))
    }

    @Test
    fun `an image of a shape that nobody said is shown in its own, inside its room`() {
        val tall = File(folder.root, "tall.png")
        Bitmap.createBitmap(30, 90, Bitmap.Config.ARGB_8888).let { its -> tall.outputStream().use { its.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        val opened = openImage(tall, 400, 300, Coloring.Plain)!!

        val room = Rect(0f, 0f, 400f, 300f)
        assertEquals(Rect(150f, 0f, 250f, 300f), opened.within(room, SentenceImage(0, "tall.png")))
        assertEquals(room, opened.within(room, SentenceImage(0, "tall.png", 400, 300)))
    }
}
