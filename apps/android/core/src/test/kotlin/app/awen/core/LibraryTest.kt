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

/** Blank space that is valid in JSON, compresses to almost nothing and takes a file over the limit. */
private fun blank() = " ".repeat(16 * 1024 * 1024)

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
        val chapter: Int? = null,
        val ms: Long = 0,
        val expect: ExpectedResult? = null,
        val question: Question? = null,
    )

    @Serializable
    private data class Question(val whole: Boolean, val keepsPlace: Boolean)

    @Serializable
    private data class ExpectedResult(
        val result: String,
        val added: Int = 0,
        val replaced: Int = 0,
        val newBook: Boolean = false,
        val twin: Boolean = false,
    )

    @Serializable
    private data class ExpectedBook(
        val book: String,
        val title: String,
        val heard: Int,
        val chapters: List<String>,
        val place: Target? = null,
        val `continue`: Target? = null,
        val finished: Boolean = false,
        val edition: Int? = null,
    )

    @Serializable
    private data class Target(val chapter: Int, val ms: Long = 0, val missing: Boolean = false)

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
                    val chapter = library.book(fingerprint(step.book))!!.chapter(step.chapter!!)!!
                    library.reach(chapter.id, chapter.audio!!, step.ms, ended = step.`do` == "finish")
                }
                "delete" -> {
                    val deletion = library.book(fingerprint(step.book))!!.deletion(step.chapter)!!
                    step.question?.let { assertEquals(it, Question(deletion.chapter == null, deletion.keepsPlace)) }
                    assertTrue(library.delete(fingerprint(step.book), step.chapter))
                }
                else -> error("Unknown step: ${step.`do`}")
            }
        }
        library = Library(folder) // Everything survives a restart.
        val books = library.books()
        assertEquals(case.books.map { fingerprint(it.book) }, books.map { it.fingerprint })
        for (expected in case.books) {
            val book = books.single { it.fingerprint == fingerprint(expected.book) }
            assertEquals(expected.title, book.title)
            assertEquals(expected.heard, book.percentHeard)
            assertEquals(expected.finished, book.finished)
            assertEquals(expected.edition, book.edition)
            assertEquals(
                expected.chapters,
                book.chapters.map { chapter ->
                    val missing = "missing".takeUnless { chapter.here }
                    val state = chapter.state.name.lowercase().takeUnless { missing != null && chapter.state == ChapterState.UNHEARD }
                    listOfNotNull(chapter.start, state, missing).joinToString(" ")
                },
            )
            expected.place?.let {
                val chapter = book.chapter(it.chapter)!!
                assertEquals(it.ms, library.resumeAt(chapter.id))
            }
            expected.`continue`?.let {
                val next = when (val next = book.next()!!) {
                    is Next.Here -> Target(next.chapter.start, next.positionMs)
                    is Next.Missing -> Target(next.chapter.start, missing = true)
                }
                assertEquals(it, next)
            }
        }
    }

    private fun describe(result: ImportResult) = when (result) {
        is ImportResult.Imported -> ExpectedResult("imported", result.added, result.replaced, result.newBook, result.twin)
        ImportResult.Newer -> ExpectedResult("newer")
        ImportResult.Damaged -> ExpectedResult("damaged")
        ImportResult.UnreadableBook -> ExpectedResult("unreadable book")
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
                val second = when (step.damage) {
                    "repeated sentence" -> start
                    "sentence outside" -> start + 10
                    else -> start + 5
                }
                val words = when (step.damage) {
                    "word before the start" -> """{"from":-1,"to":3}"""
                    "words that overlap" -> """{"from":0,"to":3},{"from":2,"to":4}"""
                    // Its last character is two UTF-16 units, and only code points count.
                    "word past the end" -> """{"from":4,"to":6}"""
                    else -> """{"from":0,"to":3},{"from":4,"to":5}"""
                }
                val text = """{"blocks":[{"type":"text","sentences":[
                    {"at":$start,"text":"One 😀","startMs":0,"endMs":${step.sentenceMs},"words":[$words]},
                    {"at":$second,"text":"Two.","startMs":${step.sentenceMs},"endMs":${step.sentenceMs * 2},"words":[]}]}]}"""
                put("chapters/$start.json", chapterJson(step.damage, text).toByteArray())
                if (step.damage != "missing audio") put("chapters/$start.opus", ByteArray(2000) { it.toByte() })
            }
            if (step.damage == "extra file") put("README", ByteArray(1))
            if (step.damage == "path outside") put("../outside", ByteArray(1))
            if (step.damage != "no index") put("awen.json", (if (step.damage == "huge index") index + blank() else index).toByteArray())
        }
        val zip = zipOf(files)
        return if (step.damage == "truncated") zip.copyOf(zip.size / 3) else zip
    }

    private fun chapterJson(damage: String?, text: String) = when (damage) {
        "bad chapter" -> "{"
        "huge chapter" -> text + blank()
        else -> text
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
        assertEquals(listOf(43, 440, 720), book.chapters.map { it.start })
        assertEquals(7678L, book.chapters.first().audio!!.length())
        assertEquals(33_100L, book.chapters.first().durationMs)
        assertTrue(read > 0 && read <= sample.length())
    }

    @Test
    fun `what the shared sample means is there to look up`() {
        val library = Library(temp)
        val book = assertIs<ImportResult.Imported>(sample.inputStream().use { library.import(it) }).book
        assertEquals(listOf("es", "es", null), book.chapters.map { it.translationLanguage })

        val sentences = book.chapters.take(2).flatMap { library.page(it.id)!!.blocks.paragraphs().flatten() }.associateBy { it.at }
        fun says(at: Int) = Lookups(sentences.getValue(at)).all.associate { it.text to it.meaning }
        assertEquals(Meaning.None, says(43)["the"])
        assertEquals(Meaning.Here("tan… que", "səʊ ðət"), says(454)["so … that"])
        assertEquals(Meaning.NotTranslated, says(307)["Rabbit"])
        assertEquals(null, sentences.getValue(61).translation)
    }

    @Test
    fun `what the shared sample shows and does not say is there in its place`() {
        val library = sampleLibrary()
        val page = library.page(library.books().single().chapters[1].id)!!

        val (text, figure, table) = page.blocks.takeLast(3)
        val formula = (text as Block.Text).sentences.single().images.single()
        assertEquals(15 to true, formula.offset to formula.formula)
        assertEquals("x squared", formula.description)
        assertEquals("The pool, in feet2", (figure as Block.Picture).caption)
        assertEquals(64 to 40, figure.width to figure.height)
        assertEquals("107", (table as Block.Table).rows.last().cells.last().text)
        // Their paths start in this folder, which another import changes.
        for (path in listOf(formula.image, figure.image)) assertTrue(File(page.folder, path).isFile)
    }

    @Test
    fun `a type of block that is not known is ignored, whatever it has`() {
        val library = Library(temp)
        val text = """{"blocks":[{"type":"map","rows":7,"image":{"at":1},"sentences":"none"},{"type":"text","sentences":[
            {"at":0,"text":"One.","startMs":0,"endMs":1000,"words":[]}]}]}"""

        assertIs<ImportResult.Imported>(library.import(packageOf(mapOf(0 to text)).inputStream()))

        assertEquals(1, library.page(library.books().single().chapters.single().id)!!.blocks.size)
    }

    /** A Book with a chapter for each of these texts, by where it starts, and the files that they name. */
    private fun packageOf(chapters: Map<Int, String>, images: List<String> = emptyList()): ByteArray {
        val contents = chapters.keys.joinToString { start ->
            """{"title":"$start","start":$start,"end":${start + 10},"words":1,"narrated":true,
                "chapter":{"text":"chapters/$start.json","audio":"chapters/$start.opus","durationMs":1000}}"""
        }
        val index = """{"version":1,"translationLanguage":"es","book":{"fingerprint":"1-${"d".repeat(64)}","title":"D",
            "authors":[],"language":"en"},"contents":[$contents]}"""
        return zipOf(
            mapOf("awen.json" to index.toByteArray()) + chapters.entries.associate { "chapters/${it.key}.json" to it.value.toByteArray() } +
                chapters.keys.associate { "chapters/$it.opus" to ByteArray(20) } + images.associateWith { ByteArray(30) },
        )
    }

    @Test
    fun `the images of a deleted chapter go, and those of another stay`() {
        fun text(start: Int) = """{"blocks":[{"type":"image","image":"images/$start-1.png"},{"type":"text","sentences":[
            {"at":$start,"text":"One.","startMs":0,"endMs":1000,"words":[],"images":[{"offset":0,"image":"images/$start-2.png"}]}]}]}"""
        val images = listOf("images/10-1.png", "images/10-2.png", "images/20-1.png", "images/20-2.png")
        val library = Library(temp)
        library.import(packageOf(mapOf(10 to text(10), 20 to text(20)), images).inputStream())
        val book = library.books().single()

        assertTrue(library.delete(book.fingerprint, 10))

        assertEquals(images.drop(2), folderContents().filter { it.endsWith(".png") }.map { it.substringAfter("/").substringAfter("/") })
    }

    @Test
    fun `an image of two chapters stays with either, and counts as freed only by the last one`() {
        fun text(start: Int) = """{"blocks":[{"type":"image","image":"images/both.png"},{"type":"text","sentences":[
            {"at":$start,"text":"One.","startMs":0,"endMs":1000,"words":[]}]}]}"""
        val library = Library(temp)
        library.import(packageOf(mapOf(10 to text(10), 20 to text(20)), listOf("images/both.png")).inputStream())
        fun image() = folderContents().filter { it.endsWith(".png") }

        for ((start, left) in listOf(10 to 1, 20 to 0)) {
            val (book, before) = library.books().single() to space()
            val told = book.chapters.single { it.start == start }.bytes
            assertTrue(library.delete(book.fingerprint, start))
            assertEquals(left, image().size)
            assertEquals(told, before - space())
        }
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

        // Its compressed size would fit, so it is not what it needs.
        val nearlyFull = Library(temp, freeSpace = { 1_000_000 })
        assertEquals(ImportResult.NoSpace(null, 1_000_000), sample.inputStream().use { nearlyFull.import(it, size = 700_000) })

        // Other apps can take the space that was free at the start.
        val left = mutableListOf(1_000_000L, 5_000L)
        val filling = Library(temp, freeSpace = { left.removeAt(0) })
        assertEquals(ImportResult.NoSpace(700_000, 5_000), sample.inputStream().use { filling.import(it, size = 700_000) })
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

    private fun sampleLibrary() = Library(temp).also { library -> sample.inputStream().use { library.import(it) } }

    /** What is in the folder, in bytes, but for the records. */
    private fun space() = temp.walk().filter { it.isFile && (it.extension != "json" || "chapters" in it.path) }.sumOf { it.length() }

    @Test
    fun `deleting frees the space that was told`() {
        val library = sampleLibrary()
        val before = space()
        val book = library.books().single()
        assertEquals(before, book.bytes)
        val first = book.deletion(43)!!
        // The audio, the text and the image of the chapter.
        assertTrue(first.bytes > 7678 && first.bytes == book.chapters.first().bytes)

        assertTrue(library.delete(book.fingerprint, 43))
        assertEquals(before - first.bytes, space())
        assertEquals(space(), library.books().single().bytes)
        assertEquals(0, library.books().single().chapters.first().bytes)

        assertTrue(library.delete(book.fingerprint, 440))
        assertEquals(emptyList(), library.books())
        assertEquals(emptyList(), folderContents())
    }

    @Test
    fun `every file of a chapter goes, and none of another`() {
        val library = sampleLibrary()
        val fingerprint = library.books().single().fingerprint
        val before = folderContents()

        library.delete(fingerprint, 43)

        val gone = before - folderContents().toSet()
        assertTrue(gone.any { it.endsWith(".opus") } && gone.any { it.endsWith(".json") }, "$gone")
        val kept = Library(temp)
        kept.cleanUp()
        assertEquals(before - gone.toSet(), folderContents())
        assertTrue(kept.page(kept.books().single().chapters[1].id)!!.blocks.paragraphs().isNotEmpty())
    }

    @Test
    fun `a chapter or a Book that is not there is not deleted`() {
        val library = sampleLibrary()
        val before = folderContents()

        assertEquals(null, library.books().single().deletion(642))
        assertTrue(!library.delete(library.books().single().fingerprint, 642))
        assertTrue(!library.delete(fingerprint("a")))

        assertEquals(before, folderContents())
    }

    @Test
    fun `an app closed before the files were removed leaves what was deleted out, and the next start removes them`() {
        val library = sampleLibrary()
        val fingerprint = library.books().single().fingerprint
        for (start in listOf(43, 440)) {
            // What is left for later never runs.
            assertTrue(library.delete(fingerprint, start) {})
            val next = Library(temp)
            assertEquals(library.books(), next.books())
            next.cleanUp()
            assertEquals(library.books().sumOf { it.bytes }, space())
        }
        assertEquals(emptyList(), library.books())
        assertEquals(emptyList(), folderContents())
    }

    @Test
    fun `on a full phone a chapter and a Book are deleted all the same`() {
        val library = sampleLibrary()
        val fingerprint = library.books().single().fingerprint
        // A folder where the next record is written, and a file where the Book goes, so that both fail as on a full disk.
        File(temp, "$fingerprint/book.json.new").mkdirs()
        File(temp, ".staging").apply { deleteRecursively() }.writeText("")

        assertTrue(library.delete(fingerprint, 43))
        assertTrue(!library.books().single().chapters.first().here)
        // The record could not say so, and the next start knows.
        val next = Library(temp)
        assertEquals(library.books(), next.books())

        var free = {}
        assertTrue(next.delete(fingerprint) { free = it })
        assertEquals(emptyList(), next.books())
        assertEquals(emptyList(), Library(temp).books())
        // Nothing is in the way of importing it again, and removing the files is left for later here too.
        assertTrue(!File(temp, fingerprint).exists())
        assertTrue(space() > 0)
        free()
        assertEquals(0, space())
    }

    @Test
    fun `a Book whose chapters all lost their files was being deleted`() {
        sampleLibrary()
        temp.walk().filter { it.extension == "opus" }.toList().forEach { it.delete() }

        val library = Library(temp)
        library.cleanUp()

        assertEquals(emptyList(), library.books())
        assertEquals(emptyList(), folderContents())
    }

    @Test
    fun `a place that could not be saved on a full phone is saved once something is deleted`() {
        val library = sampleLibrary()
        val (first, second) = library.books().single().chapters
        val obstacle = File(temp, "places.json.new").apply { mkdirs() }
        library.reach(first.id, first.audio!!, 2_000)

        library.delete(library.books().single().fingerprint, second.start) { free ->
            obstacle.delete()
            free()
        }

        assertEquals(2_000L, Library(temp).resumeAt(first.id))
    }

    @Test
    fun `the share heard of a deleted chapter is known for a place saved before its length was`() {
        val library = sampleLibrary()
        val chapter = chapterOf(library)
        library.reach(chapter.id, chapter.audio!!, 20_000)
        val places = File(temp, "places.json")
        val withLength = library.books().single().percentHeard
        places.writeText(places.readText().replace(Regex(""","durationMs":\d+"""), ""))
        // The audio goes first, as when there is no room to write.
        chapter.audio.delete()

        val book = Library(temp).books().single()

        assertEquals(ChapterState.CURRENT, book.chapters.first().state)
        assertTrue(book.percentHeard in 1..withLength + 15, "${book.percentHeard} and $withLength")
    }

    @Test
    fun `which ids are those of a chapter that is not on the phone`() {
        val library = sampleLibrary()
        val (first, second) = library.books().single().chapters
        library.delete(library.books().single().fingerprint, first.start)

        assertTrue(library.lacks(first.id))
        assertTrue(!library.lacks(second.id))
        assertTrue(!library.lacks("file:///tone.aac"))
    }

    private fun chapterOf(library: Library) = library.books().single().chapters.first()

    @Test
    fun `a place that cannot be saved is kept, and saved with the next one`() {
        val library = Library(temp)
        sample.inputStream().use { library.import(it) }
        val chapter = chapterOf(library)
        // A folder where the next file is written, so that writing fails as on a full disk.
        val obstacle = File(temp, "places.json.new").apply { mkdirs() }

        library.reach(chapter.id, chapter.audio!!, 2_000)
        assertEquals(2_000L, library.resumeAt(chapter.id))
        assertEquals(null, Library(temp).resumeAt(chapter.id))

        obstacle.delete()
        library.reach(chapter.id, chapter.audio!!, 3_000)
        assertEquals(3_000L, Library(temp).resumeAt(chapter.id))
    }

    @Test
    fun `an import whose record cannot be written leaves no files behind`() {
        // As above, for a new Book and then for one that is there.
        val library = Library(temp)
        val sampleBook = sample.inputStream().use { assertIs<ImportResult.Imported>(library.import(it)).book.fingerprint }
        val before = folderContents()
        File(temp, "$sampleBook/book.json.new").mkdirs()
        sample.inputStream().use { assertEquals(ImportResult.Damaged, library.import(it)) }
        assertEquals(before, folderContents())

        val other = File(temp, fingerprint("a"))
        File(other, "book.json.new").mkdirs()
        val step = Step("import", "a", chapters = listOf(10))
        assertEquals(ImportResult.Damaged, library.import(ByteArrayInputStream(packageOf(step))))
        assertEquals(before, folderContents())
        assertTrue(!other.exists())
    }

    @Test
    fun `a Book whose record cannot be read is not imported over`() {
        sample.inputStream().use { Library(temp).import(it) }
        val record = temp.walk().single { it.name == "book.json" }
        val good = record.readText()
        for (bad in listOf("{ damaged", good.replaceFirst("\"version\":1", "\"version\":2"))) {
            record.writeText(bad)
            val before = folderContents()
            val library = Library(temp)
            library.cleanUp()

            assertEquals(ImportResult.UnreadableBook, sample.inputStream().use { library.import(it) })

            assertEquals(before, folderContents())
            assertEquals(bad, record.readText())
        }
    }

    @Test
    fun `places that cannot be read are set aside, and not written over`() {
        sample.inputStream().use { Library(temp).import(it) }
        val places = File(temp, "places.json")
        for ((i, bad) in listOf("[ damaged", """{"version":2,"places":[]}""").withIndex()) {
            places.writeText(bad)
            val library = Library(temp)
            val chapter = chapterOf(library)

            library.reach(chapter.id, chapter.audio!!, 2_000)

            assertEquals(bad, File(temp, "places-unreadable-${i + 1}.json").readText())
            assertEquals(2_000L, Library(temp).resumeAt(chapter.id))
        }
    }

    @Test
    fun `what was saved before there was a version is still read`() {
        val library = Library(temp)
        sample.inputStream().use { library.import(it) }
        val chapter = chapterOf(library)
        library.reach(chapter.id, chapter.audio!!, 2_000)
        val before = library.books()
        val record = temp.walk().single { it.name == "book.json" }
        val places = File(temp, "places.json")
        assertTrue(""""version":1""" in record.readText() && """"version":1""" in places.readText())

        record.writeText(record.readText().replace(""""version":1,""", "").replace(""","coverDim":null""", ""))
        places.writeText(places.readText().removePrefix("""{"version":1,"places":""").removeSuffix("}"))

        assertEquals(before, Library(temp).books())
    }

    @Test
    fun `an import that the app was closed in the middle of is told, and one that was all in is not`() {
        val library = Library(File(temp, "library"))
        // What a phone keeps when the app dies in the middle.
        val cut = File(temp, "cut")
        sample.inputStream().use {
            library.import(it, name = "alice.awen", onProgress = {
                if (!cut.exists()) File(temp, "library").copyRecursively(cut)
            })
        }
        assertEquals(null, Library(File(temp, "library")).interrupted())

        // And when it dies with the Book in, before it could forget the import.
        val mark = File(cut, "importing.json")
        mark.copyTo(File(temp, "library/importing.json"))
        assertEquals(null, Library(File(temp, "library")).interrupted())

        val next = Library(cut)
        next.cleanUp()
        assertEquals("alice.awen", next.interrupted())
        assertEquals("alice.awen", Library(cut).interrupted()) // Until it is seen.
        next.forgetInterrupted()
        assertEquals(null, Library(cut).interrupted())
    }

    @Test
    fun `an import forgets the one that was interrupted, however it ends`() {
        val library = Library(temp)
        File(temp, "importing.json").writeText("""{"name":"old.awen","generation":"x"}""")
        assertEquals("old.awen", library.interrupted())

        library.import(ByteArrayInputStream(ByteArray(0)), name = "new.awen", isCancelled = { true })

        assertEquals(null, library.interrupted())
    }

    @Test
    fun `how much a cover is dimmed is worked out once and kept`() {
        var times = 0
        val library = Library(temp, dimOf = { cover ->
            assertEquals(1110L, cover.length())
            times++
            0.25f
        })

        sample.inputStream().use { library.import(it) }

        assertEquals(0.25f, library.books().single().coverDim)
        assertEquals(0.25f, Library(temp).books().single().coverDim)
        assertEquals(1, times)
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
