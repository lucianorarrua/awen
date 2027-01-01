package app.awen.core

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.test.assertEquals
import kotlin.test.assertTrue

// Ogg Opus files as RFC 7845 and RFC 3533 describe them, written and read apart from the code under test.

/** Audio whose packets say their number, so that a clip tells where it was cut from. Each is 20 ms, or 960 samples. */
internal object NumberedOpus {
    const val PRE_SKIP = 312

    /** Of lengths that end a page's list of segments in every way, one of them longer than a segment. */
    fun packet(number: Int): ByteArray = ByteBuffer.allocate(listOf(255, 40, 600, 254)[number % 4])
        .put((1 shl 3).toByte()) // Configuration 1: one frame of 20 ms.
        .putInt(number)
        .array()

    fun numberOf(packet: ByteArray): Int = ByteBuffer.wrap(packet).getInt(1)

    /** The last [trimmed] samples are not played. Pages have [segments] segments, so packets go on from one to another. */
    fun file(packets: Int, trimmed: Int = 0, segments: Int = 17, packet: (Int) -> ByteArray = ::packet): ByteArray {
        val out = ByteArrayOutputStream()
        val head = ByteBuffer.allocate(19).order(ByteOrder.LITTLE_ENDIAN)
            .put("OpusHead".toByteArray()).put(1).put(1).putShort(PRE_SKIP.toShort()).putInt(8_000).putShort(0).put(0).array()
        out.write(page(2, 0, 0, listOf(head.size), head))
        val tags = "OpusTags".toByteArray() + ByteArray(8)
        out.write(page(0, 0, 1, listOf(tags.size), tags))

        /** A segment of a packet, and how many packets it is the end of. */
        class Segment(val bytes: ByteArray, val ends: Int?)
        val all = (0 until packets).flatMap { number ->
            val bytes = packet(number)
            val whole = bytes.size / 255
            (0..whole).map { Segment(bytes.copyOfRange(it * 255, minOf(bytes.size, (it + 1) * 255)), if (it == whole) number else null) }
        }
        val pages = all.chunked(segments)
        pages.forEachIndexed { i, page ->
            val last = page.mapNotNull { it.ends }.lastOrNull()
            val end = i == pages.lastIndex
            val granule = if (last == null) -1 else (last + 1) * 960L - if (end) trimmed else 0
            val goesOn = i > 0 && pages[i - 1].last().ends == null
            val flags = (if (goesOn) 1 else 0) + (if (end) 4 else 0)
            out.write(page(flags, granule, i + 2, page.map { it.bytes.size }, page.map { it.bytes }.fold(ByteArray(0), ByteArray::plus)))
        }
        return out.toByteArray()
    }

    private fun page(flags: Int, granule: Long, sequence: Int, segments: List<Int>, body: ByteArray): ByteArray {
        val page = ByteBuffer.allocate(27 + segments.size + body.size).order(ByteOrder.LITTLE_ENDIAN)
        page.put("OggS".toByteArray()).put(0).put(flags.toByte()).putLong(granule).putInt(77).putInt(sequence).putInt(0)
        page.put(segments.size.toByte())
        segments.forEach { page.put(it.toByte()) }
        page.put(body)
        return page.array().also { page.putInt(22, checksum(it)) }
    }
}

/** An Ogg Opus file, read with every rule that a player may hold it to. */
internal class OpusFile(bytes: ByteArray) {
    val preSkip: Int
    val packets: List<ByteArray>

    /** How many samples are heard, at 48 kHz. */
    val samples: Long

    init {
        val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        val all = mutableListOf<ByteArray>()
        var open = ByteArray(0)
        var goesOn = false
        var sequence = 0
        var granule = 0L
        var ended = false
        while (buffer.hasRemaining()) {
            assertTrue(!ended, "nothing after the last page")
            val start = buffer.position()
            assertEquals("OggS", String(ByteArray(4).also(buffer::get)))
            assertEquals(0, buffer.get())
            val flags = buffer.get().toInt()
            assertEquals(sequence == 0, flags and 2 != 0, "the first page")
            assertEquals(goesOn, flags and 1 != 0, "a packet that goes on")
            ended = flags and 4 != 0
            val now = buffer.getLong()
            if (now >= 0) {
                assertTrue(now >= granule, "$now after $granule")
                granule = now
            }
            buffer.getInt()
            assertEquals(sequence++, buffer.getInt())
            val sum = buffer.getInt()
            val segments = List(buffer.get().toInt() and 255) { buffer.get().toInt() and 255 }
            for (size in segments) {
                open += ByteArray(size).also(buffer::get)
                goesOn = size == 255
                if (!goesOn) {
                    all += open
                    open = ByteArray(0)
                }
            }
            if (sequence <= 2) assertEquals(sequence, all.size, "a header has a page of its own")
            val page = bytes.copyOfRange(start, buffer.position())
            page.fill(0, 22, 26)
            assertEquals(checksum(page), sum, "the checksum of page ${sequence - 1}")
        }
        assertTrue(ended && !goesOn, "the last page says so")
        val head = ByteBuffer.wrap(all[0]).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals("OpusHead", String(all[0], 0, 8))
        assertEquals("OpusTags", String(all[1], 0, 8))
        preSkip = head.getShort(10).toInt() and 0xFFFF
        packets = all.drop(2)
        samples = granule - preSkip
    }

    val numbers get() = packets.map(NumberedOpus::numberOf)
}

/** That of RFC 3533, bit by bit. */
private fun checksum(page: ByteArray): Int = page.fold(0) { sum, byte ->
    (0 until 8).fold(sum xor (byte.toInt() shl 24)) { c, _ -> if (c < 0) (c shl 1) xor 0x04c11db7 else c shl 1 }
}
