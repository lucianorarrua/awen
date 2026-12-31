package app.awen.reader

import android.graphics.Bitmap
import android.graphics.Color
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CoversTest {
    @get:Rule
    val folder = TemporaryFolder()

    private fun plain(color: Int, width: Int = 20, height: Int = 30): Bitmap =
        Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }

    @Test
    fun `a light cover is dimmed more than a dark one`() {
        assertEquals(0.25f, dimOf(plain(Color.WHITE)), 0.001f)
        assertEquals(0.5f, dimOf(plain(Color.rgb(128, 128, 128))), 0.005f)
        assertEquals(0.65f, dimOf(plain(Color.rgb(98, 98, 98))), 0.005f)
        assertEquals(0.65f, dimOf(plain(Color.BLACK)), 0f)
    }

    @Test
    fun `only the part of a cover that is drawn counts`() {
        val wide = plain(Color.WHITE, width = 60)
        for (x in 20 until 40) for (y in 0 until 30) wide.setPixel(x, y, Color.BLACK)

        assertEquals(0.65f, dimOf(wide), 0f)
    }

    @Test
    fun `a very tall cover is not decoded whole`() {
        val file = File(folder.root, "cover.png")
        file.outputStream().use { plain(Color.WHITE, width = 299, height = 9_000).compress(Bitmap.CompressFormat.PNG, 100, it) }

        val cover = decodeCover(file)!!

        assertTrue("${cover.width} x ${cover.height}", cover.height < 3_600)
        assertEquals(0.25f, coverDim(file)!!, 0.001f)
    }

    @Test
    fun `an image that cannot be decoded is as none`() {
        assertNull(coverDim(folder.newFile("cover.png").apply { writeText("not an image") }))
    }
}
