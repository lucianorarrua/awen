package app.awen.core

import kotlinx.serialization.Serializable

// What stops the voice by itself, as docs/spec/playback.md describes it. Every reader has the same rules, which
// docs/spec/cases/sleep-timer.json checks.

/** When the voice stops. */
sealed interface SleepUntil {
    data class Minutes(val minutes: Int) : SleepUntil

    data object EndOfChapter : SleepUntil

    companion object {
        val OFFERED = listOf(10, 20, 30, 45).map(::Minutes)
    }
}

/** A sentence by its chapter and its [at], which stay when the chapter is imported again. */
@Serializable
data class SentencePlace(val chapter: String, val at: Int)

/**
 * A timer that counts real time, and only while the voice speaks. It was set at [place], when that is known. [since] is the
 * moment when [minutesLeftMs] was worked out, or null while the voice does not speak and nothing is to be taken off.
 */
data class SleepTimer(
    val until: SleepUntil,
    val place: SentencePlace? = null,
    private val minutesLeftMs: Long = (until as? SleepUntil.Minutes)?.let { it.minutes * 60_000L } ?: 0,
    private val since: Long? = null,
) {
    /** To tell it that it is [now], and whether from now on the voice is [speaking]. */
    fun at(now: Long, speaking: Boolean) =
        copy(minutesLeftMs = minutesLeftMs - if (since == null) 0 else now - since, since = now.takeIf { speaking })

    /** In real time, as is [chapterLeftMs]. */
    fun leftMs(chapterLeftMs: Long): Long = (if (until == SleepUntil.EndOfChapter) chapterLeftMs else minutesLeftMs).coerceAtLeast(0)

    /**
     * How loud the voice is, from 0 to 1, with [leftMs] to go. It depends on nothing else, so that after a pause, a jump or
     * another timer the voice is never left low.
     */
    fun volume(leftMs: Long): Float = (leftMs.toFloat() / fadeMs).coerceIn(0f, 1f)

    /** How long before its end the voice starts to go down. */
    val fadeMs: Long get() = if (until == SleepUntil.EndOfChapter) 3_000 else 10_000
}

/** A timer that ended, and where the voice was when it was set, if that was known. */
@Serializable
data class EndedTimer(val place: SentencePlace? = null) {
    fun write(): String = storedJson.encodeToString(this)

    companion object {
        /** Null when none ended, or it cannot be read. */
        fun read(saved: String?): EndedTimer? = try {
            saved?.takeIf { it.isNotEmpty() }?.let { packageJson.decodeFromString<EndedTimer>(it) }
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}

/** How long the voice takes to speak [audioMs] of audio at this [speed]. */
fun realMs(audioMs: Long, speed: Float): Long = (audioMs / speed).toLong()

/** As they are shown: one that started counts whole. */
fun wholeMinutes(ms: Long): Int = ((ms + 59_999) / 60_000).toInt()
