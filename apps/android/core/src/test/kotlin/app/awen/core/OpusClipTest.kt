package app.awen.core

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.zip.ZipFile
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** Cutting a piece out of the audio of a chapter. */
class OpusClipTest {
    private fun cut(file: ByteArray, startMs: Long, endMs: Long): OpusFile {
        val out = ByteArrayOutputStream()
        cutOpus(ByteArrayInputStream(file), Times(startMs, endMs), out)
        return OpusFile(out.toByteArray())
    }

    /** Which also shows that the reader of these tests reads what another program wrote. */
    @Test
    fun `a clip of the shared sample is as long as it was asked`() {
        val audio = ZipFile(File(System.getProperty("awen.spec.cases"), "sample.awen")).use { zip ->
            zip.getInputStream(zip.getEntry("chapters/43.opus")).readBytes()
        }
        assertEquals(33_100 * 48L, OpusFile(audio).samples)

        assertEquals(2_345 * 48L, cut(audio, 1_000, 3_345).samples)
        assertEquals(100 * 48L, cut(audio, 33_000, 33_100).samples)
    }

    @Test
    fun `a clip has the packets of its time, and those the decoder needs before them`() {
        val clip = cut(NumberedOpus.file(packets = 500), 1_000, 2_000)

        // It starts at sample 48312, in packet 50, and 3840 samples before that is packet 46, which starts at 44160.
        assertEquals((46..100).toList(), clip.numbers)
        assertEquals(4_152, clip.preSkip)
        assertEquals(48_000, clip.samples)
        clip.packets.forEach { assertContentEquals(NumberedOpus.packet(NumberedOpus.numberOf(it)), it) }
    }

    @Test
    fun `a clip from the start of the audio keeps its own pre-skip`() {
        val clip = cut(NumberedOpus.file(packets = 500), 0, 500)

        assertEquals((0..25).toList(), clip.numbers)
        assertEquals(NumberedOpus.PRE_SKIP, clip.preSkip)
        assertEquals(24_000, clip.samples)
    }

    @Test
    fun `a long clip takes more than one page`() {
        val clip = cut(NumberedOpus.file(packets = 2_000), 1_000, 31_000)

        assertEquals((46..1550).toList(), clip.numbers)
        assertEquals(30_000 * 48L, clip.samples)
    }

    @Test
    fun `packets of other lengths are counted as what they last`() {
        // Configuration 3 has frames of 60 ms, and 1 and 13 of 20 ms. The last two bits say how many there are.
        fun file(first: Int, second: Int = 0) = NumberedOpus.file(100) { number ->
            byteArrayOf(first.toByte(), second.toByte(), 0, 0, number.toByte(), 0)
        }
        fun first(file: ByteArray) = cut(file, 1_000, 1_010).packets.first()[4].toInt()

        // From sample 44472, in packets of 2880, 1920, 5760 and 960.
        assertEquals(15, first(file(3 shl 3)))
        assertEquals(23, first(file((1 shl 3) + 1)))
        assertEquals(7, first(file((1 shl 3) + 3, 6)))
        assertEquals(46, first(file(13 shl 3)))
    }

    @Test
    fun `audio that ends before the clip, or is not Opus in Ogg, cannot be cut`() {
        val file = NumberedOpus.file(packets = 100) // Almost two seconds.

        assertFailsWith<IOException> { cut(file, 1_500, 2_500) }
        assertFailsWith<IOException> { cut(file, 5_000, 6_000) }
        // Its last packets are there, and are not to be played.
        assertFailsWith<IOException> { cut(NumberedOpus.file(packets = 100, trimmed = 950), 1_000, 1_993) }
        assertFailsWith<IOException> { cut(file.copyOf(file.size / 3), 1_000, 1_500) }
        assertFailsWith<IOException> { cut(ByteArray(2_000) { it.toByte() }, 0, 10) }
        assertFailsWith<IOException> { cut(ByteArray(0), 0, 10) }
        assertFailsWith<IOException> { cut(NumberedOpus.file(100) { ByteArray(0) }, 0, 10) }
        assertFailsWith<IOException> { cut(file, 1_000, 1_000) }
    }
}
