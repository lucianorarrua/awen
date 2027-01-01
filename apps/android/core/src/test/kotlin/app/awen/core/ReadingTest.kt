package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import java.io.File
import kotlin.test.assertEquals

/** Runs the cases every awen reader shares: docs/spec/cases/reading.json. */
class ReadingTest {
    @Serializable
    private data class Cases(
        val spoken: List<Spoken>,
        val characters: List<Character>,
        val repeat: List<Repeat>,
        val wayBack: List<Jumps>,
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
    private data class Repeat(val name: String, val taps: List<Tap>)

    @Serializable
    private data class Tap(val ms: Long, val spoken: Int, val expect: Int)

    @Serializable
    private data class Jumps(val name: String, val jumps: List<Jump>, val atMs: Long, val expect: Int?)

    @Serializable
    private data class Jump(val ms: Long, val from: Int, val to: Int)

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
            for (jump in case.jumps) offer = WayBack.after(offer, jump.from, jump.to, jump.ms)
            assertEquals(case.expect, offer?.takeIf { case.atMs < it.until }?.to)
        }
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
