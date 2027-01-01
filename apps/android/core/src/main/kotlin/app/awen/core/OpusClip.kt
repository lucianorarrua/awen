package app.awen.core

import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

// Ogg is RFC 3533, Opus in it is RFC 7845, and what a packet starts with is section 3.1 of RFC 6716.

/** The audio is not Opus in Ogg, or it does not have all of the clip. */
internal class CannotCut(why: String) : IOException(why)

/**
 * Writes the piece [clip] of an Ogg Opus file as a file of its own, without decoding it. The packets are copied whole,
 * and the header says how much of the first ones is not to be played.
 */
internal fun cutOpus(audio: InputStream, clip: Times, output: OutputStream) {
    if (clip.startMs < 0 || clip.endMs <= clip.startMs) throw CannotCut("Nothing between ${clip.startMs} and ${clip.endMs} ms")
    val input = OggPackets(audio)
    val head = input.next()?.takeIf { it.size >= HEAD_BYTES && it.startsWith(HEAD) } ?: throw CannotCut("Not Opus")
    if (input.next()?.startsWith(TAGS) != true) throw CannotCut("Not Opus")

    // Samples are counted from the first one that is decoded, as Ogg does.
    val skipped = head.short(PRE_SKIP_AT)
    val start = skipped + clip.startMs * SAMPLES_PER_MS
    var end = skipped + clip.endMs * SAMPLES_PER_MS
    val packets = mutableListOf<ByteArray>()
    var first = 0L
    var decoded = 0L
    while (decoded < end) {
        val packet = input.next() ?: break
        val from = decoded
        decoded += samplesOf(packet)
        if (decoded <= start - SETTLE_SAMPLES) continue
        if (packets.isEmpty()) first = from
        packets += packet
    }
    val last = minOf(decoded, input.end ?: decoded)
    // Times are rounded to a millisecond.
    if (last < end - SAMPLES_PER_MS || last <= start) throw CannotCut("The audio ends before ${clip.endMs} ms")
    end = minOf(end, last)

    val pages = OggPages(output)
    pages.write(listOf(head.copyOf().also { it.putShort(PRE_SKIP_AT, (start - first).toInt()) }), granule = 0)
    // No name of a program, and no comments.
    pages.write(listOf(TAGS + ByteArray(8)), granule = 0)
    var written = 0L
    var page = mutableListOf<ByteArray>()
    for ((i, packet) in packets.withIndex()) {
        page += packet
        written += samplesOf(packet)
        val isLast = i == packets.lastIndex
        if (isLast || page.size == PACKETS_IN_PAGE || (page + packets[i + 1]).sumOf(::segmentsOf) > MAX_SEGMENTS) {
            pages.write(page, granule = if (isLast) end - first else written, isLast)
            page = mutableListOf()
        }
    }
}

/** How long a packet lasts, at 48 kHz. */
private fun samplesOf(packet: ByteArray): Int {
    if (packet.isEmpty()) throw CannotCut("An empty packet")
    val about = packet[0].toInt() and 0xFF
    val configuration = about shr 3
    val frame = when {
        configuration < 12 -> intArrayOf(480, 960, 1920, 2880)[configuration and 3]
        configuration < 16 -> intArrayOf(480, 960)[configuration and 1]
        else -> 120 shl (configuration and 3)
    }
    val frames = when (about and 3) {
        0 -> 1
        1, 2 -> 2
        else -> if (packet.size > 1) packet[1].toInt() and 0x3F else 0
    }
    return (frame * frames).also { if (it !in 1..MAX_PACKET_SAMPLES) throw CannotCut("A packet of $it samples") }
}

/** Takes the packets out of the pages of an Ogg file, which may split one between two. */
private class OggPackets(input: InputStream) {
    private val input = DataInputStream(input.buffered())
    private var segments = ByteArray(0)
    private var nextSegment = 0
    private var onLastPage = false
    private var granule = 0L

    /** Where the audio ends, which can be before its last packet does. Null until the last page is read. */
    val end: Long? get() = granule.takeIf { onLastPage }

    /** Null at the end of the file, also when it is cut short. */
    fun next(): ByteArray? = try {
        var packet = ByteArray(0)
        do {
            while (nextSegment == segments.size) {
                if (onLastPage) return null
                openPage()
            }
            val size = segments[nextSegment++].toInt() and 0xFF
            packet += ByteArray(size).also(input::readFully)
            if (packet.size > MAX_PACKET_BYTES) throw CannotCut("A packet of more than $MAX_PACKET_BYTES bytes")
        } while (size == MAX_SEGMENT)
        packet
    } catch (_: EOFException) {
        null
    }

    private fun openPage() {
        val head = ByteArray(PAGE_HEAD_BYTES).also(input::readFully)
        if (!head.startsWith(PAGE)) throw CannotCut("Not Ogg")
        granule = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN).getLong(GRANULE_AT)
        segments = ByteArray(head.last().toInt() and 0xFF).also(input::readFully)
        nextSegment = 0
        onLastPage = head[FLAGS_AT].toInt() and LAST_PAGE != 0
    }
}

/** Writes an Ogg file of whole packets. */
private class OggPages(private val output: OutputStream) {
    private var sequence = 0

    /** [granule] is how many samples there are up to the end of the page. */
    fun write(packets: List<ByteArray>, granule: Long, isLast: Boolean = false) {
        val segments = packets.sumOf(::segmentsOf)
        val page = ByteBuffer.allocate(PAGE_HEAD_BYTES + segments + packets.sumOf { it.size }).order(ByteOrder.LITTLE_ENDIAN)
        val flags = (if (sequence == 0) FIRST_PAGE else 0) or (if (isLast) LAST_PAGE else 0)
        page.put(PAGE).put(0).put(flags.toByte()).putLong(granule).putInt(SERIAL).putInt(sequence++).putInt(0).put(segments.toByte())
        for (packet in packets) {
            repeat(packet.size / MAX_SEGMENT) { page.put(MAX_SEGMENT.toByte()) }
            page.put((packet.size % MAX_SEGMENT).toByte())
        }
        packets.forEach(page::put)
        page.putInt(CHECKSUM_AT, checksum(page.array()))
        output.write(page.array())
    }
}

/** A packet of a multiple of 255 bytes ends with an empty segment. */
private fun segmentsOf(packet: ByteArray) = packet.size / MAX_SEGMENT + 1

private val CHECKSUMS = IntArray(256) { byte ->
    (0 until 8).fold(byte shl 24) { sum, _ -> (sum shl 1) xor if (sum < 0) 0x04c11db7 else 0 }
}

private fun checksum(page: ByteArray): Int =
    page.fold(0) { sum, byte -> (sum shl 8) xor CHECKSUMS[(sum ushr 24) xor (byte.toInt() and 0xFF)] }

private fun ByteArray.startsWith(start: ByteArray) = size >= start.size && start.indices.all { this[it] == start[it] }

private fun ByteArray.short(at: Int) = (this[at].toInt() and 0xFF) or ((this[at + 1].toInt() and 0xFF) shl 8)

private fun ByteArray.putShort(at: Int, value: Int) {
    this[at] = value.toByte()
    this[at + 1] = (value shr 8).toByte()
}

private const val SAMPLES_PER_MS = 48L

/** The 80 ms that the decoder needs to settle before what is heard. */
private const val SETTLE_SAMPLES = 80 * SAMPLES_PER_MS
private const val MAX_PACKET_SAMPLES = 120 * 48

private val PAGE = "OggS".toByteArray()
private const val PAGE_HEAD_BYTES = 27
private const val FLAGS_AT = 5
private const val GRANULE_AT = 6
private const val CHECKSUM_AT = 22
private const val FIRST_PAGE = 2
private const val LAST_PAGE = 4
private const val MAX_SEGMENT = 255
private const val MAX_SEGMENTS = 255

/** About a second of audio, as most programs write them. */
private const val PACKETS_IN_PAGE = 50

/** Any number does in a file with one stream. */
private const val SERIAL = 1

private val HEAD = "OpusHead".toByteArray()
private val TAGS = "OpusTags".toByteArray()
private const val HEAD_BYTES = 19
private const val PRE_SKIP_AT = 10

/** The most that the frames of 120 ms can take, so that each fits in a page. */
private const val MAX_PACKET_BYTES = 61_440
