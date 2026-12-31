package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

private val cases = File(System.getProperty("awen.spec.cases"))

/** Runs the cases every awen reader shares: docs/spec/cases/library.json. */
class LibraryTest {
    @TempDir
    lateinit var temp: File

    @Serializable
    private data class Case(val name: String, val steps: List<Step>, val books: List<ExpectedBook>)

    @Serializable
    private data class Step(
        val `do`: String,
        val book: String,
        val title: String? = null,
        val chapters: List<Int> = emptyList(),
        val contents: List<Int> = listOf(10, 20, 30),
        val sentenceMs: Int = 5000,
        val damage: String? = null,
        val chapter: Int = 0,
        val ms: Long = 0,
        val expect: ExpectedResult? = null,
    )

    @Serializable
    private data class ExpectedResult(
        val result: String,
        val added: Int = 0,
        val replaced: Int = 0,
        val newBook: Boolean = false,
    )

    @Serializable
    private data class ExpectedBook(
        val book: String,
        val title: String,
        val heard: Int,
        val chapters: List<String>,
        val place: Target? = null,
        val `continue`: Target? = null,
    )

    @Serializable
    private data class Target(val chapter: Int, val ms: Long)

    @TestFactory
    fun `shared cases`(): List<DynamicTest> =
        Json.decodeFromString<List<Case>>(File(cases, "library.json").readText()).mapIndexed { index, case ->
            DynamicTest.dynamicTest(case.name) { check(case, File(temp, "$index")) }
        }

    private fun check(case: Case, folder: File) {
        var library = Library(folder)
        for (step in case.steps) {
            when (step.`do`) {
                "import" -> {
                    val result = library.import(ByteArrayInputStream(packageOf(step)))
                    step.expect?.let { assertEquals(it, describe(result)) }
                }
                "reach", "finish" -> {
                    val chapter = library.book(fingerprint(step.book))!!.chapter(step.chapter)!!
                    library.reach(chapter.id, chapter.audio!!, step.ms, ended = step.`do` == "finish")
                }
                else -> error("Unknown step: ${step.`do`}")
            }
        }
        library = Library(folder) // Everything survives a restart.
        val books = library.books()
        assertEquals(case.books.map { fingerprint(it.book) }.toSet(), books.map { it.fingerprint }.toSet())
        // The order of Books that were never read is not part of the case.
        val read = case.books.takeWhile { it.place != null || it.chapters.any { c -> c.endsWith("current") || c.endsWith("heard") && !c.endsWith("unheard") } }
        assertEquals(read.map { fingerprint(it.book) }, books.take(read.size).map { it.fingerprint })
        for (expected in case.books) {
            val book = books.single { it.fingerprint == fingerprint(expected.book) }
            assertEquals(expected.title, book.title)
            assertEquals(expected.heard, book.percentHeard)
            assertEquals(
                expected.chapters,
                book.chapters.map { "${it.start} ${it.state.name.lowercase()}" },
            )
            expected.place?.let {
                val chapter = book.chapter(it.chapter)!!
                assertEquals(it.ms, library.resumeAt(chapter.id))
            }
            expected.`continue`?.let {
                assertEquals(it, book.next()!!.let { next -> Target(next.chapter.start, next.positionMs) })
            }
        }
    }

    private fun describe(result: ImportResult) = when (result) {
        is ImportResult.Imported -> ExpectedResult("imported", result.added, result.replaced, result.newBook)
        ImportResult.Newer -> ExpectedResult("newer")
        ImportResult.Damaged -> ExpectedResult("damaged")
        is ImportResult.NoSpace -> ExpectedResult("no space")
        ImportResult.Cancelled -> ExpectedResult("cancelled")
    }

    private fun fingerprint(book: String) = "1-" + book.repeat(64)

    /** A package as the step describes it. Its chapters have two sentences and last twice sentenceMs. */
    private fun packageOf(step: Step): ByteArray {
        if (step.damage == "not a zip") return "not a zip".toByteArray()
        val sections = step.contents.joinToString(",") { start ->
            val chapter = if (start in step.chapters) {
                ""","chapter":{"text":"chapters/$start.json","audio":"chapters/$start.opus","durationMs":${step.sentenceMs * 2}}"""
            } else {
                ""
            }
            """{"title":"Chapter $start","start":$start,"end":${start + 10},"words":100,"narrated":true$chapter}"""
        }
        val version = if (step.damage == "newer version") 2 else 1
        val fingerprint = if (step.damage == "bad fingerprint") "../${step.book}" else fingerprint(step.book)
        val index = """{"version":$version,"translationLanguage":"es","contents":[$sections],"book":
            {"fingerprint":"$fingerprint","title":"${step.title ?: "Title ${step.book}"}","authors":["An Author"],"language":"en"}}"""
        val files = buildMap {
            for (start in step.chapters) {
                val text = """{"blocks":[{"type":"text","sentences":[
                    {"at":$start,"text":"One.","startMs":0,"endMs":${step.sentenceMs},"words":[]},
                    {"at":${start + 5},"text":"Two.","startMs":${step.sentenceMs},"endMs":${step.sentenceMs * 2},"words":[]}]}]}"""
                put("chapters/$start.json", if (step.damage == "bad chapter") "{".toByteArray() else text.toByteArray())
                if (step.damage != "missing audio") put("chapters/$start.opus", ByteArray(2000) { it.toByte() })
            }
            if (step.damage == "extra file") put("README", ByteArray(1))
            if (step.damage == "path outside") put("../outside", ByteArray(1))
            if (step.damage != "no index") put("awen.json", index.toByteArray())
        }
        val zip = zipOf(files)
        return if (step.damage == "truncated") zip.copyOf(zip.size / 3) else zip
    }

    private fun zipOf(files: Map<String, ByteArray>): ByteArray {
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes).use { zip ->
            for ((name, content) in files) {
                val entry = ZipEntry(name)
                if (name.endsWith(".opus")) {
                    entry.method = ZipEntry.STORED
                    entry.size = content.size.toLong()
                    entry.crc = CRC32().apply { update(content) }.value
                }
                zip.putNextEntry(entry)
                zip.write(content)
                zip.closeEntry()
            }
        }
        return bytes.toByteArray()
    }

    private val sample = File(cases, "sample.awen")

    private fun folderContents(): List<String> =
        temp.walk().filter { it.isFile }.map { it.relativeTo(temp).path }.sorted().toList()

    @Test
    fun `the shared sample imports`() {
        val library = Library(temp)
        var read = 0L

        val result = sample.inputStream().use { library.import(it, sample.length(), onProgress = { bytes -> read = bytes }) }

        val book = assertIs<ImportResult.Imported>(result).book
        assertEquals("Alice’s Adventures in Wonderland", book.title)
        assertEquals(listOf("Lewis Carroll"), book.authors)
        assertEquals("woven", book.binding)
        assertEquals(1110L, book.cover!!.length())
        assertEquals(listOf(43, 440, 642), book.chapters.map { it.start })
        assertEquals(7678L, book.chapters.first().audio!!.length())
        assertEquals(33_100L, book.chapters.first().durationMs)
        assertTrue(read > 0 && read <= sample.length())
    }

    @Test
    fun `a cancelled import leaves nothing behind`() {
        val library = Library(temp)
        sample.inputStream().use { library.import(it) }
        val before = folderContents()
        var chunks = 0

        val result = sample.inputStream().use { library.import(it, isCancelled = { chunks++ > 1 }) }

        assertEquals(ImportResult.Cancelled, result)
        assertEquals(before, folderContents())
    }

    @Test
    fun `a package larger than the free space is refused before it is read`() {
        val library = Library(temp, freeSpace = { 1_000 })

        val result = library.import(object : InputStream() {
            override fun read(): Int = throw AssertionError("read")
        }, size = 5_000)

        assertEquals(ImportResult.NoSpace(needed = 5_000, free = 1_000), result)
    }

    @Test
    fun `running out of space halfway leaves the Library as it was`() {
        // A file where the staging folder goes, so that the first write fails as on a full disk.
        File(temp, ".staging").writeText("")
        val library = Library(temp, freeSpace = { 0 })

        val result = sample.inputStream().use { library.import(it) }

        assertEquals(ImportResult.NoSpace(needed = null, free = 0), result)
        assertEquals(emptyList(), library.books())
    }

    @Test
    fun `what an app closed halfway left behind is removed, and the Library is as it was`() {
        sample.inputStream().use { Library(temp).import(it) }
        val before = folderContents()
        val dying = object : FilterInputStream(sample.inputStream()) {
            var left = 3

            override fun read(b: ByteArray, off: Int, len: Int): Int {
                // An Error is not handled, so the import stops as if the process had died.
                if (left-- == 0) throw StackOverflowError()
                return super.read(b, off, len.coerceAtMost(4_000))
            }
        }
        runCatching { Library(temp).import(dying) }

        val library = Library(temp)
        library.cleanUp()

        assertEquals(before, folderContents())
        assertEquals(1, library.books().size)
    }

    @Test
    fun `a source that fails halfway is refused`() {
        val failing = object : InputStream() {
            override fun read(): Int = throw IOException("gone")
        }

        assertEquals(ImportResult.Damaged, Library(temp).import(failing))
    }

    @Test
    fun `replaced files are deleted`() {
        val library = Library(temp)
        sample.inputStream().use { library.import(it) }
        val once = folderContents().size

        sample.inputStream().use { library.import(it) }

        assertEquals(once, folderContents().size)
    }

    @Test
    fun `listing the Library again does not read the records again`() {
        val library = Library(temp)
        sample.inputStream().use { library.import(it) }
        val before = library.books()

        // The screen lists the Books every few seconds, so what only an import changes is kept.
        temp.walk().single { it.name == "book.json" }.writeText("")

        assertEquals(before, library.books())
    }

    /** The tests run with a heap much smaller than this package. */
    @Test
    fun `a package of several hundred megabytes imports without loading it in memory`() {
        val file = File(temp, "large.awen")
        val chunk = ByteArray(1 shl 20)
        val size = 300
        val crc = CRC32().apply { repeat(size) { update(chunk) } }.value
        ZipOutputStream(file.outputStream()).use { zip ->
            val entry = ZipEntry("chapters/1.opus")
            entry.method = ZipEntry.STORED
            entry.size = size.toLong() * chunk.size
            entry.crc = crc
            zip.putNextEntry(entry)
            repeat(size) { zip.write(chunk) }
            zip.putNextEntry(ZipEntry("chapters/1.json"))
            zip.write("""{"blocks":[]}""".toByteArray())
            zip.putNextEntry(ZipEntry("awen.json"))
            zip.write(
                """{"version":1,"translationLanguage":"es","book":{"fingerprint":"${fingerprint("a")}","title":"Large",
                "authors":[],"language":"en"},"contents":[{"title":"One","start":1,"end":2,"words":1,"narrated":true,
                "chapter":{"text":"chapters/1.json","audio":"chapters/1.opus","durationMs":1}}]}""".toByteArray(),
            )
        }
        assertTrue(Runtime.getRuntime().maxMemory() < 200L shl 20)

        val result = file.inputStream().use { Library(File(temp, "library")).import(it, file.length()) }

        val book = assertIs<ImportResult.Imported>(result).book
        assertEquals(size.toLong() * chunk.size, book.chapters.single().audio!!.length())
    }
}
