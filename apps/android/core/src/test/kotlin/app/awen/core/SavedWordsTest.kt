package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** Runs the cases every awen reader shares, docs/spec/cases/saved-words.json, and what a phone can do to the files. */
class SavedWordsTest {
    @TempDir
    lateinit var temp: File

    @Serializable
    private data class Cases(val clip: List<Clip>, val packages: Map<String, JsonElement>, val saved: List<Case>)

    @Serializable
    private data class Clip(val name: String, val sentences: List<List<Long>>, val durationMs: Long, val sentence: Int, val expect: List<Long>)

    @Serializable
    private data class Case(val name: String, val steps: List<Step>, val words: List<Kept>, val cards: List<Card>)

    @Serializable
    private data class Step(val `do`: String, val `package`: String = "", val book: String = "a", val at: Int = 0, val word: Int = 0)

    @Serializable
    private data class Kept(
        val text: String,
        val translation: String,
        val pronunciation: String? = null,
        val sentence: String,
        val sentenceTranslation: String? = null,
        val scripts: List<Script> = emptyList(),
    )

    @Serializable
    private data class Card(val book: String = "a", val at: Int, val word: Int, val says: String?)

    private val cases = Json.decodeFromString<Cases>(File(System.getProperty("awen.spec.cases"), "saved-words.json").readText())

    /** A phone with the app on it, as it is started again and again. */
    private inner class Phone(name: String = "phone") {
        val books = File(temp, "$name/library")
        val kept = File(temp, "$name/saved-words")
        lateinit var library: Library
        lateinit var words: SavedWords

        /** What waits for a folder to be on disk. */
        var flush: (File) -> Unit = {}

        init {
            restart()
        }

        fun restart() {
            library = Library(books).apply { cleanUp() }
            words = SavedWords(kept, library, now = { 1_234 }, flush = { flush(it) }).apply { cleanUp() }
        }

        fun import(name: String, book: String = "a", audio: ByteArray = NumberedOpus.file(packets = 201)) {
            val index = """{"version":1,"translationLanguage":"es","book":{"fingerprint":"${fingerprint(book)}","title":"Title $book",
                "authors":["An Author"],"language":"en"},"contents":[{"title":"One","start":10,"end":100,"words":1,"narrated":true,
                "chapter":{"text":"chapters/10.json","audio":"chapters/10.opus","durationMs":4000}}]}"""
            val text = """{"blocks":[{"type":"text","sentences":${cases.packages.getValue(name)}}]}"""
            val bytes = ByteArrayOutputStream()
            ZipOutputStream(bytes).use { zip ->
                for ((path, content) in mapOf("awen.json" to index.toByteArray(), "chapters/10.json" to text.toByteArray(), "chapters/10.opus" to audio, "images/10-1.png" to ByteArray(9))) {
                    zip.putNextEntry(ZipEntry(path))
                    zip.write(content)
                }
            }
            assertIs<ImportResult.Imported>(library.import(ByteArrayInputStream(bytes.toByteArray())))
        }

        /** What the card of a word is about. */
        fun card(at: Int, word: Int, book: String = "a"): LookedUpWord {
            val chapter = library.book(fingerprint(book))!!.chapters.single().id
            val sentence = library.page(chapter)!!.blocks.paragraphs().flatten().single { it.at == at }
            return LookedUpWord(fingerprint(book), chapter, sentence, Lookups(sentence).of(word)!!)
        }

        fun tap(at: Int, word: Int, book: String = "a") = words.toggle(card(at, word, book))

        fun clip(word: SavedWord = words.all.single()) = OpusFile(words.audio(word).readBytes())

        fun clips() = kept.walk().filter { it.extension == "opus" }.toList()
    }

    private fun fingerprint(book: String) = "1-" + book.repeat(64)

    @TestFactory
    fun `which piece of audio is kept`(): List<DynamicTest> = cases.clip.map { case ->
        DynamicTest.dynamicTest(case.name) {
            val sentences = case.sentences.mapIndexed { i, (start, end) -> Sentence(i, startMs = start, endMs = end) }
            val (from, to) = sentences.clipOf(case.sentence, case.durationMs)
            assertEquals(case.expect, listOf(from, to))
        }
    }

    @TestFactory
    fun `what is saved`(): List<DynamicTest> = cases.saved.mapIndexed { i, case ->
        DynamicTest.dynamicTest(case.name) {
            val phone = Phone("$i")
            for (step in case.steps) {
                when (step.`do`) {
                    "import" -> phone.import(step.`package`, step.book)
                    "tap" -> phone.tap(step.at, step.word)
                    "restart" -> phone.restart()
                    else -> error("Unknown step: ${step.`do`}")
                }
            }
            repeat(2) {
                assertEquals(case.words, phone.words.all.map { Kept(it.text, it.translation, it.pronunciation, it.sentence, it.sentenceTranslation, it.scripts) })
                for (card in case.cards) {
                    val word = phone.card(card.at, card.word, card.book)
                    val says = if (!word.canBeSaved) null else if (word.id in phone.words.all.map { it.id }) "Saved" else "Save"
                    assertEquals(card.says, says, "the word ${card.word} of ${card.at}")
                }
                phone.restart() // And it is all the same after it.
            }
            assertEquals(case.words.size, phone.clips().size)
        }
    }

    @Test
    fun `it keeps its sentence and its audio when its Book is deleted`() {
        val phone = Phone()
        phone.import("first")
        phone.tap(10, 1)
        val before = phone.words.all.single()
        val sound = phone.words.audio(before).readBytes()

        assertTrue(phone.library.delete(fingerprint("a"), 10))
        phone.restart()

        assertEquals(emptyList(), phone.library.books())
        assertEquals(before, phone.words.all.single())
        assertContentEquals(sound, phone.words.audio(before).readBytes())
    }

    @Test
    fun `it keeps the sound of its sentence and all that an import could change`() {
        val phone = Phone()
        phone.import("first")

        assertEquals(Toggled.SAVED, phone.tap(10, 1))

        val word = phone.words.all.single()
        assertEquals(
            SavedWord(
                book = fingerprint("a"), bookTitle = "Title a", authors = listOf("An Author"), chapterTitle = "One",
                language = "en", translationLanguage = "es",
                at = 10, sentence = "He gave it up.", sentenceTranslation = "Se dio por vencido.",
                // The clip starts 100 ms before the sentence, at 100.
                words = listOf(Word(3, 7, 400, 800), Word(11, 13, 1_100, 1_600)),
                text = "gave … up", translation = "se dio por vencido", pronunciation = "ɡeɪv ʌp",
                audio = word.audio, savedAt = 1_234,
            ),
            word,
        )
        // From 100 to 1900 ms: samples 5112 to 91512, and the packets from 3840 samples before.
        assertEquals((1..95).toList(), phone.clip().numbers)
        assertEquals(1_800 * 48L, phone.clip().samples)
    }

    @Test
    fun `importing the chapter again leaves the sound that was kept`() {
        val phone = Phone()
        phone.import("first")
        phone.tap(10, 1)
        val before = phone.words.audio(phone.words.all.single()).readBytes()

        phone.import("narrated and translated again", audio = NumberedOpus.file(packets = 201) { NumberedOpus.packet(it + 1_000) })
        phone.restart()

        assertContentEquals(before, phone.words.audio(phone.words.all.single()).readBytes())
    }

    @Test
    fun `words outlive their Book and the whole Library`() {
        val phone = Phone()
        phone.import("first")
        phone.tap(30, 1)

        phone.books.deleteRecursively()
        phone.restart()

        assertEquals("left", phone.words.all.single().text)
        // From 1900 to 3100 ms.
        assertEquals(1_200 * 48L, phone.clip().samples)
    }

    @Test
    fun `a card that an import left behind saves nothing`() {
        val phone = Phone()
        phone.import("first")
        val old = phone.card(10, 1)
        phone.import("narrated and translated again")

        assertEquals(Toggled.NOT_SAVED, phone.words.toggle(old))

        assertEquals(emptyList(), phone.words.all)
    }

    @Test
    fun `a word whose audio cannot be cut is not saved`() {
        val phone = Phone()
        phone.import("first", audio = NumberedOpus.file(packets = 100)) // It ends in the second sentence.

        assertEquals(Toggled.NOT_SAVED, phone.tap(30, 1))
        assertEquals(emptyList(), phone.words.all)
        assertEquals(emptyList(), phone.clips())

        phone.library.books().single().chapters.single().audio!!.delete()
        assertEquals(Toggled.NOT_SAVED, phone.tap(10, 1))
    }

    @Test
    fun `when the list cannot be written nothing changes, and the next tap tries again`() {
        val phone = Phone()
        phone.import("first")
        // A folder where the next file is written, so that writing fails as on a full disk.
        val obstacle = File(phone.kept, "saved-words.json.new").apply { mkdirs() }
        assertEquals(Toggled.NOT_SAVED, phone.tap(10, 1))
        assertEquals(emptyList(), phone.words.all)
        assertEquals(emptyList(), phone.clips())

        obstacle.delete()
        assertEquals(Toggled.SAVED, phone.tap(10, 1))
        obstacle.mkdirs()
        assertEquals(Toggled.NOT_TAKEN_BACK, phone.tap(10, 1))
        assertEquals(1, phone.words.all.size)
        assertTrue(phone.clip().samples > 0)

        obstacle.delete()
        assertEquals(Toggled.TAKEN_BACK, phone.tap(10, 1))
        assertEquals(emptyList(), phone.clips())
    }

    @Test
    fun `a clip stays until the list without it is on disk`() {
        val phone = Phone()
        phone.import("first")
        phone.tap(10, 1)
        phone.flush = { throw IOException("The disk fails") }

        assertEquals(Toggled.TAKEN_BACK, phone.tap(10, 1))
        assertEquals(1, phone.clips().size)
        phone.restart()
        assertEquals(1, phone.clips().size)

        phone.flush = {}
        phone.restart()
        assertEquals(emptyList(), phone.clips())
    }

    @Test
    fun `a word whose clip may not be on disk is not saved`() {
        val phone = Phone()
        phone.import("first")
        phone.flush = { throw IOException("The disk fails") }

        assertEquals(Toggled.NOT_SAVED, phone.tap(10, 1))

        assertEquals(emptyList(), phone.words.all)
        assertEquals(emptyList(), phone.clips())
    }

    @Test
    fun `saving a word of another chapter leaves the one being heard at hand`() {
        val phone = Phone()
        phone.import("first")
        phone.import("first", book = "b")
        val heard = phone.library.book(fingerprint("a"))!!.chapters.single()
        phone.library.reach(heard.id, heard.audio!!, 2_500)
        // Without its text, only what is at hand knows which sentence this is.
        phone.books.resolve(fingerprint("a")).walk().single { it.name == "10.json" }.delete()

        assertEquals(Toggled.SAVED, phone.tap(10, 1, book = "b"))

        phone.library.reach(heard.id, heard.audio!!, 3_500)
        assertTrue("\"at\":50" in File(phone.books, "places.json").readText())
    }

    @Test
    fun `a clip that no word has is deleted at the next start`() {
        val phone = Phone()
        phone.import("first")
        phone.tap(10, 1)
        val (clip) = phone.clips()
        // As when the app is closed after writing the clip and before the list, or after taking it out of the list.
        clip.copyTo(File(clip.parentFile, "left-behind.opus"))

        phone.restart()

        assertEquals(listOf(clip), phone.clips())
    }

    @Test
    fun `a list that cannot be read is set aside, and its clips stay`() {
        for (bad in listOf("{ damaged", """{"version":2,"words":[]}""")) {
            val phone = Phone("phone ${bad.length}")
            phone.import("first")
            phone.tap(10, 1)
            val list = File(phone.kept, "saved-words.json")
            list.writeText(bad)

            phone.restart()
            assertEquals(emptyList(), phone.words.all)
            assertEquals(bad, list.readText())
            assertEquals(1, phone.clips().size)

            assertEquals(Toggled.SAVED, phone.tap(30, 1))
            phone.restart()
            assertEquals(bad, File(phone.kept, "saved-words-unreadable-1.json").readText())
            assertEquals(listOf("left"), phone.words.all.map { it.text })
            assertEquals(2, phone.clips().size)
        }
    }
}
