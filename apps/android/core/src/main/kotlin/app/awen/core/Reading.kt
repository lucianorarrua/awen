package app.awen.core

import kotlinx.serialization.Serializable
import kotlin.math.abs

// What reading along follows, as docs/spec/playback.md describes it. Every reader has the same rules,
// which docs/spec/cases/reading.json checks.

/** A sentence of a chapter, as its Book Package has it. */
@Serializable
data class Sentence(
    val at: Int,
    val text: String = "",
    val startMs: Long,
    val endMs: Long = 0,
    val words: List<Word> = emptyList(),
    val translation: String? = null,
    /** Null when its words have not been translated. */
    val wordTranslations: List<WordTranslation>? = null,
    /** What is shown inside it besides its text, which [Shown] puts in its place. */
    val images: List<SentenceImage> = emptyList(),
    val formulas: List<SentenceFormula> = emptyList(),
    val scripts: List<Script> = emptyList(),
)

/** [from] and [to] count the code points of the sentence. The times are absent when not known. */
@Serializable
data class Word(val from: Int, val to: Int, val startMs: Long? = null, val endMs: Long? = null)

/** The sentence being spoken at [ms], which in the silence between two is still the first of them. */
fun List<Sentence>.spokenAt(ms: Long): Int = binarySearch { if (it.startMs <= ms) -1 else 1 }
    .let { -it - 2 }
    .coerceAtLeast(0)

/**
 * How far into the sentence the voice is at [ms], in code points: where the word being said starts.
 * Without the times of the words, the text is taken to be said at an even pace.
 */
fun Sentence.characterAt(ms: Long): Int {
    val length = text.codePointCount(0, text.length)
    if (length == 0) return 0
    val timed = words.filter { it.startMs != null }
    // A damaged package can place a word outside the text.
    if (timed.isNotEmpty()) return (timed.lastOrNull { it.startMs!! <= ms }?.from ?: 0).coerceIn(0, length - 1)
    if (endMs <= startMs) return 0
    return ((ms - startMs).coerceIn(0, endMs - startMs) * length / (endMs - startMs)).toInt().coerceAtMost(length - 1)
}

/** What the voice says while a sentence is the one being spoken: its words, or the formulas between paragraphs beside them. */
enum class Saying { BEFORE, WORDS, AFTER }

/**
 * What is said at [ms]. A package does not tell which formulas are read, only that the time of the sentence counts them.
 * So they are in what its time has left over: no sentence has a second of silence of its own, and no formula takes less.
 */
fun Sentence.sayingAt(ms: Long): Saying {
    val first = words.firstOrNull { it.startMs != null && it.endMs != null } ?: return Saying.WORDS
    val last = words.last { it.startMs != null && it.endMs != null }

    /** Whether [left] is more than what [characters] of words whose time is not known may take. */
    fun formulasIn(left: Long, characters: Int) = left >= FORMULA_MS + characters.coerceAtLeast(0) * CHARACTER_MS
    return when {
        ms < first.startMs!! && formulasIn(first.startMs - startMs, first.from - words.first().from) -> Saying.BEFORE
        ms >= last.endMs!! && formulasIn(endMs - last.endMs, words.last().to - last.to) -> Saying.AFTER
        else -> Saying.WORDS
    }
}

private const val FORMULA_MS = 1_000L
private const val CHARACTER_MS = 100L

/** Repeat: back to the start of the sentence, and a second tap soon after to the one before it. */
data class Repeated(val to: Int, val until: Long) {
    companion object {
        const val AGAIN_MS = 2_000L

        /** What a tap at [now] does, with [last] the previous one and [spoken] the sentence being spoken. */
        fun tap(last: Repeated?, spoken: Int, now: Long): Repeated {
            // The second tap counts from the sentence that was repeated, even if the voice has left it.
            val to = if (last != null && now < last.until) (last.to - 1).coerceAtLeast(0) else spoken
            return Repeated(to, now + AGAIN_MS)
        }
    }
}

/** The way back to the place before a jump. Its time stops at [coveredAt], while something is over it. */
data class WayBack(val to: Int, val until: Long, val coveredAt: Long? = null) {
    fun isOffered(now: Long) = (coveredAt ?: now) < until

    fun covered(now: Long): WayBack = if (coveredAt == null && isOffered(now)) copy(coveredAt = now) else this

    fun uncovered(now: Long): WayBack = if (coveredAt == null) this else WayBack(to, until + now - coveredAt)

    companion object {
        const val OFFER_MS = 10_000L

        /** What is offered after jumping at [now] from one sentence to another. */
        fun after(offer: WayBack?, from: Int, to: Int, now: Long): WayBack? = when {
            // A second jump in that time keeps the first place.
            offer != null && offer.isOffered(now) -> WayBack(offer.to, now + OFFER_MS, offer.coveredAt?.let { now })
            abs(to - from) > 1 -> WayBack(from, now + OFFER_MS)
            else -> null
        }
    }
}

/** What comes after a chapter. */
sealed interface After {
    data class Here(val chapter: Chapter) : After

    /** A chapter that is not on the phone is never skipped over. */
    data class Missing(val chapter: Chapter) : After

    data object End : After
}

fun Book.after(start: Int): After {
    val next = chapters.getOrNull(chapters.indexOfFirst { it.start == start } + 1) ?: return After.End
    return if (next.here) After.Here(next) else After.Missing(next)
}
