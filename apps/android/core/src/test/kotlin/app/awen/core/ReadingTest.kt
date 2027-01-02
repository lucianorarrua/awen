package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory
import java.io.File
import kotlin.test.assertEquals

/** Runs the cases every awen reader shares: docs/spec/cases/reading.json. */
class ReadingTest {
    @Serializable
    private data class Cases(
        val spoken: List<Spoken>,
        val characters: List<Character>,
        val saying: List<Says>,
        val repeat: List<Repeat>,
        val wayBack: List<Jumps>,
        val lookup: List<Tapped>,
        val inside: List<Inside>,
        val after: List<Follows>,
    )

    @Serializable
    private data class Spoken(val name: String, val starts: List<Long>, val ms: Long, val expect: Int)

    @Serializable
    private data class Character(
        val name: String,
        val text: String,
        val startMs: Long,
        val endMs: Long,
        val words: List<Word>,
        val ms: Long,
        val expect: Int,
    )

    @Serializable
    private data class Says(val name: String, val words: List<Word>, val startMs: Long, val endMs: Long, val ms: Long, val expect: String)

    @Serializable
    private data class Repeat(val name: String, val taps: List<Tap>)

    @Serializable
    private data class Tap(val ms: Long, val spoken: Int, val expect: Int)

    @Serializable
    private data class Jumps(val name: String, val jumps: List<Jump>, val covered: List<Covered> = emptyList(), val atMs: Long, val expect: Int?)

    @Serializable
    private data class Covered(val fromMs: Long, val toMs: Long)

    @Serializable
    private data class Jump(val ms: Long, val from: Int, val to: Int)

    @Serializable
    private data class Tapped(
        val name: String,
        val text: String,
        val words: List<Word>,
        val wordTranslations: List<WordTranslation>? = null,
        val translation: String? = null,
        val word: Int,
        val expect: Offered?,
    )

    /** [says] is the meaning, or which of the two reasons there is for having none. */
    @Serializable
    private data class Offered(
        val parts: List<List<Int>>,
        val text: String,
        val says: String,
        val pronunciation: String? = null,
        val hear: List<Long>?,
        val sentence: Boolean,
    )

    /** In [shown] an image is ◊ and a thin gap is ·. */
    @Serializable
    private data class Inside(
        val name: String,
        val text: String,
        val images: List<Int> = emptyList(),
        val formulas: List<SentenceFormula> = emptyList(),
        val shown: String,
        val piece: List<Int>,
        val expect: List<Int>,
    )

    @Serializable
    private data class Follows(val name: String, val contents: List<Int>, val chapters: List<Int>, val start: Int, val expect: String)

    private val cases =
        Json.decodeFromString<Cases>(File(System.getProperty("awen.spec.cases"), "reading.json").readText())

    @TestFactory
    fun `the sentence being spoken`() = cases.spoken.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val sentences = case.starts.map { Sentence(at = it.toInt(), startMs = it) }
            assertEquals(case.expect, sentences.spokenAt(case.ms))
        }
    }

    @TestFactory
    fun `the place of the voice in a sentence`() = cases.characters.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val sentence = Sentence(0, case.text, case.startMs, case.endMs, case.words)
            assertEquals(case.expect, sentence.characterAt(case.ms))
        }
    }

    @TestFactory
    fun `whether the voice is in the words or in the formulas around them`() = cases.saying.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val sentence = Sentence(0, "", case.startMs, case.endMs, case.words)
            assertEquals(case.expect, sentence.sayingAt(case.ms).name.lowercase())
        }
    }

    @TestFactory
    fun `repeat and previous`() = cases.repeat.map { case ->
        DynamicTest.dynamicTest(case.name) {
            var last: Repeated? = null
            for (tap in case.taps) {
                last = Repeated.tap(last, tap.spoken, tap.ms)
                assertEquals(tap.expect, last.to, "at ${tap.ms} ms")
            }
        }
    }

    @TestFactory
    fun `the way back after a jump`() = cases.wayBack.map { case ->
        DynamicTest.dynamicTest(case.name) {
            var offer: WayBack? = null
            val jumps = case.jumps.map { it.ms to { offer = WayBack.after(offer, it.from, it.to, it.ms) } }
            val covers = case.covered.flatMap {
                listOf(it.fromMs to { offer = offer?.covered(it.fromMs) }, it.toMs to { offer = offer?.uncovered(it.toMs) })
            }
            (jumps + covers).filter { it.first <= case.atMs }.sortedBy { it.first }.forEach { it.second() }
            assertEquals(case.expect, offer?.takeIf { it.isOffered(case.atMs) }?.to)
        }
    }

    @TestFactory
    fun `what a tap on a word offers`() = cases.lookup.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val sentence = Sentence(0, case.text, 0, 9_000, case.words, case.translation, case.wordTranslations)
            val offered = Lookups(sentence).of(case.word)?.let {
                Offered(
                    it.parts.map { part -> listOf(part.from, part.to) },
                    it.text,
                    when (val meaning = it.meaning) {
                        is Meaning.Here -> meaning.translation
                        Meaning.None -> "NO MEANING"
                        Meaning.NotTranslated -> "NOT TRANSLATED"
                    },
                    (it.meaning as? Meaning.Here)?.pronunciation,
                    it.hear?.let { time -> listOf(time.startMs, time.endMs) },
                    it.sentence,
                )
            }
            assertEquals(case.expect, offered)
        }
    }

    @TestFactory
    fun `what goes inside a sentence, and where its words are then`() = cases.inside.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val images = case.images.map { SentenceImage(it, "images/0-1.png") }
            val shown = Shown(Sentence(0, case.text, 0, images = images, formulas = case.formulas))
            val marked = buildString {
                shown.text.forEachIndexed { i, char ->
                    append(if (shown.images.any { it.at == i }) '◊' else if (i in shown.gaps) '·' else char)
                }
            }
            assertEquals(case.shown, marked)
            fun points(offset: Int) = shown.text.codePointCount(0, offset)
            assertEquals(case.expect, listOf(points(shown.start(case.piece[0])), points(shown.end(case.piece[1]))))
        }
    }

    @Test
    fun `the lookups of a sentence go in the order of their first words, and each knows its place`() {
        val words = listOf(Word(0, 4), Word(5, 7), Word(8, 10), Word(11, 15))
        val entries = listOf(WordTranslation(listOf(3), "ya"), WordTranslation(listOf(0, 2), "lo dio"))
        val lookups = Lookups(Sentence(0, "gave it up soon", 0, 1_000, words, null, entries))

        // "it" has nothing to offer.
        assertEquals(listOf("gave … up", "soon"), lookups.all.map { it.text })
        assertEquals(lookups.all[0], lookups.find(listOf(Span(0, 4), Span(8, 10))))
        assertEquals(null, lookups.find(listOf(Span(0, 4))))
    }

    @Test
    fun `a word that a damaged package places outside the text is not there`() {
        val words = listOf(Word(-5, 2), Word(900, 950, 0, 100), Word(4, 950))
        val lookups = Lookups(Sentence(0, "A 🐇 ran", 0, 1_000, words, "Corrió."))

        assertEquals(listOf("A ", "ran"), lookups.all.map { it.text })
    }

    @TestFactory
    fun `what follows a chapter`() = cases.after.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val chapters = case.contents.map {
                val audio = File("$it").takeIf { _ -> it in case.chapters }
                Chapter("$it", it, "$it", null, audio, ChapterState.UNHEARD, 0)
            }
            val book = Book("1-a", "a", emptyList(), "en", null, null, chapters, 0, false)
            val follows = when (val after = book.after(case.start)) {
                is After.Here -> "here ${after.chapter.start}"
                is After.Missing -> "missing ${after.chapter.start}"
                After.End -> "end"
            }
            assertEquals(case.expect, follows)
        }
    }
}
