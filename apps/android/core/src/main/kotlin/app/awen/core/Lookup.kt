package app.awen.core

import kotlinx.serialization.Serializable

// What looking up a word offers, as docs/spec/playback.md describes it. Every reader has the same rules,
// which docs/spec/cases/reading.json checks.

/** What a word, or an expression of several, means in its sentence. [words] are indexes of the sentence's words. */
@Serializable
data class WordTranslation(val words: List<Int>, val translation: String, val pronunciation: String? = null)

/** A piece of the text of a sentence, in code points. */
data class Span(val from: Int, val to: Int)

/** A piece of the audio of a chapter. */
data class Times(val startMs: Long, val endMs: Long)

sealed interface Meaning {
    data class Here(val translation: String, val pronunciation: String?) : Meaning

    /** The words of the sentence were translated, and this one has no meaning of its own, such as an article. */
    data object None : Meaning

    data object NotTranslated : Meaning
}

/** What a tap on a word offers: that word, or the whole expression it belongs to. */
data class Lookup(
    /** Each of its words, in order, which identify it in its sentence. */
    val words: List<Span>,
    /** The same, with the words that follow one another together. */
    val parts: List<Span>,
    val text: String,
    val meaning: Meaning,
    /** Where the Narrator says it. Null when that is not known. */
    val hear: Times?,
    /** Whether to offer the translation of the sentence instead. */
    val sentence: Boolean,
)

/** What can be looked up in a sentence, worked out once for all its words. */
class Lookups(sentence: Sentence) {
    private val text = sentence.text

    /** The offset in [text] of each code point, and its length at the end. */
    private val offsets: IntArray = IntArray(text.codePointCount(0, text.length) + 1).also { offsets ->
        for (i in 1..offsets.lastIndex) offsets[i] = text.offsetByCodePoints(offsets[i - 1], 1)
    }

    /** In the order of their first words. Words with nothing to offer are in none. */
    val all: List<Lookup>

    private val ofWord: Array<Lookup?> = arrayOfNulls(sentence.words.size)

    init {
        val words = sentence.words
        // A bad entry does not cost the others, nor the chapter.
        val entryOf = arrayOfNulls<WordTranslation>(words.size)
        for (entry in sentence.wordTranslations.orEmpty()) {
            if (entry.words.isEmpty() || entry.translation.isBlank()) continue
            if (entry.words.any { it !in words.indices || entryOf[it] != null }) continue
            entry.words.forEach { entryOf[it] = entry }
        }
        all = buildList {
            for (i in words.indices) {
                if (ofWord[i] != null) continue
                val entry = entryOf[i]
                val indexes = entry?.words?.distinct()?.sorted() ?: listOf(i)
                val lookup = lookup(sentence, indexes, entry) ?: continue
                indexes.forEach { ofWord[it] = lookup }
                add(lookup)
            }
        }
    }

    /** What a tap on the word at this index offers. Null when that is nothing, and then it does not respond. */
    fun of(word: Int): Lookup? = ofWord.getOrNull(word)

    fun find(words: List<Span>): Lookup? = all.find { it.words == words }

    /** From code points, which the package counts in, to an offset in the text. */
    fun offset(codePoint: Int): Int = offsets[codePoint.coerceIn(offsets.indices)]

    private fun lookup(sentence: Sentence, indexes: List<Int>, entry: WordTranslation?): Lookup? {
        val spans = indexes.map { index ->
            // A damaged package can place a word outside the text.
            sentence.words[index].let { Span(it.from.coerceIn(offsets.indices), it.to.coerceIn(offsets.indices)) }
        }
        if (spans.any { it.from >= it.to }) return null
        val parts = mutableListOf<Span>()
        indexes.forEachIndexed { i, index ->
            if (i > 0 && index == indexes[i - 1] + 1) {
                parts[parts.lastIndex] = parts.last().copy(to = spans[i].to)
            } else {
                parts += spans[i]
            }
        }
        val meaning = when {
            entry != null -> Meaning.Here(entry.translation, entry.pronunciation?.takeIf { it.isNotBlank() })
            sentence.wordTranslations != null -> Meaning.None
            else -> Meaning.NotTranslated
        }
        val hear = times(indexes.map { sentence.words[it] })
        val offersSentence = entry == null && sentence.translation != null
        if (entry == null && hear == null && !offersSentence) return null
        val written = parts.joinToString(" … ") { text.substring(offset(it.from), offset(it.to)) }
        return Lookup(spans, parts, written, meaning, hear, offersSentence)
    }

    /** From the start of the first word to the end of the last, when it is known where all of them are said. */
    private fun times(words: List<Word>): Times? {
        if (words.any { it.startMs == null || it.endMs == null }) return null
        return Times(words.first().startMs!!, words.last().endMs!!).takeIf { it.startMs in 0..<it.endMs }
    }
}
