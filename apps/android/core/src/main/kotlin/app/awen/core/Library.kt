package app.awen.core

import kotlinx.serialization.Serializable
import java.io.File
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.util.UUID
import java.util.zip.ZipInputStream

/** A Book in the Library. */
data class Book(
    val fingerprint: String,
    val title: String,
    val authors: List<String>,
    val language: String,
    /** The Binding its packages suggest, if any. */
    val binding: String?,
    val cover: File?,
    /** In reading order. Sections that were left out are not chapters. */
    val chapters: List<Chapter>,
    /** How much of its words was heard. */
    val percentHeard: Int,
    /** Whether it has a reading position. */
    val read: Boolean,
) {
    val chaptersHere: Int get() = chapters.count { it.audio != null }

    fun chapter(start: Int): Chapter? = chapters.find { it.start == start }

    /** Where to go on: at the place, or else at the first chapter on the phone. */
    fun next(): Next? {
        val current = chapters.find { it.state == ChapterState.CURRENT }
        if (current != null) return Next(current, current.positionMs)
        val heard = chapters.indexOfLast { it.state == ChapterState.HEARD }
        val chapter = if (heard < 0) {
            chapters.firstOrNull { it.audio != null }
        } else {
            // The one after the last heard. A missing one is not skipped over, so the last is heard again.
            chapters.getOrNull(heard + 1)?.takeIf { it.audio != null } ?: chapters[heard]
        }
        return chapter?.takeIf { it.audio != null }?.let { Next(it, 0) }
    }
}

data class Next(val chapter: Chapter, val positionMs: Long)

data class Chapter(
    /** What identifies it wherever it is played. It stays when the chapter is replaced. */
    val id: String,
    val start: Int,
    val title: String,
    /** Null, like the audio, when the chapter is not on the phone. */
    val durationMs: Long?,
    val audio: File?,
    val state: ChapterState,
    /** The place reached in the current chapter, and 0 in any other. */
    val positionMs: Long,
)

enum class ChapterState { MISSING, UNHEARD, CURRENT, HEARD }

sealed interface ImportResult {
    data class Imported(val book: Book, val added: Int, val replaced: Int, val newBook: Boolean) : ImportResult

    /** Not a Book Package, or a damaged one. */
    data object Damaged : ImportResult

    /** Made by a newer awen. */
    data object Newer : ImportResult

    /** [needed] is null when the size of the package is not known. */
    data class NoSpace(val needed: Long?, val free: Long) : ImportResult

    data object Cancelled : ImportResult
}

/**
 * The Books on the phone, kept in one folder.
 *
 * A Book is a folder with `book.json` and, for each import, a folder with the files of that package.
 * An import adds its folder and then replaces `book.json` in one move, so one that stops at any
 * point changes nothing. What no `book.json` names is removed by [cleanUp].
 *
 * One import runs at a time. It can run while the rest is used from another thread.
 */
class Library(
    private val folder: File,
    private val freeSpace: () -> Long = { folder.apply { mkdirs() }.usableSpace },
) {
    private val staging = File(folder, ".staging")
    private val placesFile = File(folder, "places.json")

    // Parsed once: the screen lists the Books every few seconds, on the main thread.
    private val parsed = mutableMapOf<String, Record>()

    // Newest first.
    private var places: List<Place> = read<List<Place>>(placesFile).orEmpty()

    /** The last Book read comes first. Those never read follow, in the order they were added. */
    @Synchronized
    fun books(): List<Book> {
        val records = folder.listFiles().orEmpty().mapNotNull { record(it.name) }
        val read = places.map { it.book }
        return records
            .sortedWith(compareBy<Record> { read.indexOf(it.fingerprint).takeIf { i -> i >= 0 } ?: read.size }.thenBy { it.order })
            .map(::bookOf)
    }

    @Synchronized
    fun book(fingerprint: String): Book? = record(fingerprint)?.let(::bookOf)

    /** The Book and chapter with this [Chapter.id], when it is on the phone. */
    @Synchronized
    fun find(id: String): Pair<Book, Chapter>? {
        val (fingerprint, start) = parse(id) ?: return null
        val book = book(fingerprint) ?: return null
        val chapter = book.chapter(start)?.takeIf { it.audio != null } ?: return null
        return book to chapter
    }

    /**
     * Where the chapter goes on in its current audio: the place reached if the Book is in it, and
     * otherwise null.
     */
    @Synchronized
    fun resumeAt(id: String): Long? {
        val (_, chapter) = find(id) ?: return null
        return chapter.positionMs.takeIf { chapter.state == ChapterState.CURRENT }
    }

    /**
     * Records that [audio] of the chapter was heard up to [positionMs]. Audio that an import has
     * replaced is ignored, since its times mean nothing in the new one.
     */
    @Synchronized
    fun reach(id: String, audio: File, positionMs: Long, ended: Boolean = false) {
        val (fingerprint, start) = parse(id) ?: return
        val record = record(fingerprint) ?: return
        val chapter = record.contents.find { it.start == start }?.chapter ?: return
        val folder = File(this.folder, fingerprint)
        if (File(folder, chapter.audio) != audio) return
        val position = if (ended) chapter.durationMs else positionMs.coerceIn(0, chapter.durationMs)
        // The sentence is what survives a new narration: ADR 0005.
        val at = sentencesOf(File(folder, chapter.text)).lastOrNull { it.startMs <= position }?.at ?: start
        val place = Place(fingerprint, start, at, position, chapter.audio, ended)
        places = listOf(place) + places.filterNot { it.book == fingerprint }
        write(placesFile, places)
    }

    /**
     * Adds the Book Package read from [input], which is read once, from start to end.
     *
     * [size] is its length in bytes, when it is known. [onProgress] gets how much of it was read.
     */
    fun import(
        input: InputStream,
        size: Long? = null,
        onProgress: (Long) -> Unit = {},
        isCancelled: () -> Boolean = { false },
    ): ImportResult {
        val free = freeSpace()
        if (size != null && size > free) return ImportResult.NoSpace(size, free)
        val generation = UUID.randomUUID().toString()
        val extracted = File(staging, generation)
        return try {
            extract(Counting(input, onProgress), extracted, isCancelled)
            commit(extracted, generation)
        } catch (_: Cancel) {
            ImportResult.Cancelled
        } catch (_: NewerFormat) {
            ImportResult.Newer
        } catch (failure: WriteFailure) {
            extracted.deleteRecursively()
            val left = freeSpace()
            if (left < SPARE_BYTES || failure.cause?.message?.contains("ENOSPC") == true) {
                ImportResult.NoSpace(size, left)
            } else {
                ImportResult.Damaged
            }
        } catch (_: IOException) {
            ImportResult.Damaged
        } catch (_: DamagedPackage) {
            ImportResult.Damaged
        } catch (_: IllegalArgumentException) {
            // JSON that does not parse or lacks a field, and a ZIP name that is not UTF-8.
            ImportResult.Damaged
        } finally {
            extracted.deleteRecursively()
        }
    }

    /** Removes what an import that did not finish left behind. Not to be called during an import. */
    @Synchronized
    fun cleanUp() {
        staging.deleteRecursively()
        for (book in folder.listFiles().orEmpty().filter { it.isDirectory }) {
            val record = record(book.name)
            // Only a Book whose first import did not finish has no record. One whose record cannot
            // be read is left alone.
            if (record != null) prune(book, record) else if (!File(book, RECORD).exists()) book.deleteRecursively()
        }
    }

    private fun extract(input: InputStream, into: File, isCancelled: () -> Boolean) {
        val zip = ZipInputStream(input)
        val buffer = ByteArray(BUFFER_BYTES)
        while (true) {
            if (isCancelled()) throw Cancel()
            val entry = zip.nextEntry ?: break
            if (entry.isDirectory) continue
            // Anything else could write outside the folder.
            if (leavesTheFolder(entry.name)) throw DamagedPackage()
            val file = File(into, entry.name)
            val output = writing {
                file.parentFile!!.mkdirs()
                file.outputStream()
            }
            output.use {
                while (true) {
                    if (isCancelled()) throw Cancel()
                    val count = zip.read(buffer)
                    if (count < 0) break
                    writing { output.write(buffer, 0, count) }
                }
                // So that a phone that loses power does not keep an empty file.
                writing { output.fd.sync() }
            }
        }
    }

    private fun commit(extracted: File, generation: String): ImportResult {
        fun file(path: String) = File(extracted, path).also { if (!it.isFile) throw DamagedPackage() }

        val index = readIndex(file("awen.json").readText())
        val incoming = index.contents.map { section ->
            val chapter = section.chapter?.let { chapter ->
                val images = packageJson.decodeFromString<ChapterText>(file(chapter.text).readText()).images
                images.forEach { if (!isPackagePath(it)) throw DamagedPackage() else file(it) }
                file(chapter.audio)
                StoredChapter(
                    "$generation/${chapter.text}",
                    "$generation/${chapter.audio}",
                    chapter.durationMs,
                    index.translationLanguage,
                    images.map { "$generation/$it" },
                )
            }
            StoredSection(section.title, section.start, section.end, section.words, section.narrated, chapter)
        }
        val cover = index.book.cover?.let { file(it); "$generation/$it" }

        synchronized(this) {
            val fingerprint = index.book.fingerprint
            val old = record(fingerprint)
            val had = old?.contents.orEmpty().filter { it.chapter != null }.associateBy { it.start }
            val brought = incoming.filter { it.chapter != null }.map { it.start }.toSet()
            // A chapter that is on the phone is never lost, whatever the new contents say.
            val listed = incoming.filter { it.narrated }.map { it.start }.toSet()
            val contents = incoming
                .filterNot { !it.narrated && it.start in had }
                .map { if (it.narrated && it.chapter == null) it.copy(chapter = had[it.start]?.chapter) else it }
                .plus(had.values.filter { it.start !in listed })
                .sortedBy { it.start }
            val record = Record(
                fingerprint,
                index.book.title,
                index.book.authors,
                index.book.language,
                index.book.binding,
                cover ?: old?.cover,
                contents,
                old?.order ?: (folder.listFiles().orEmpty().mapNotNull { record(it.name)?.order }.maxOrNull() ?: 0) + 1,
            )
            val book = File(folder, fingerprint)
            writing {
                book.mkdirs()
                move(extracted, File(book, generation))
                write(File(book, RECORD), record)
            }
            parsed[fingerprint] = record
            prune(book, record)
            return ImportResult.Imported(
                bookOf(record),
                added = (brought - had.keys).size,
                replaced = (brought intersect had.keys).size,
                newBook = old == null,
            )
        }
    }

    /** Deletes the files of a Book that its record does not name. */
    private fun prune(book: File, record: Record) {
        val named = buildSet {
            add(RECORD)
            record.cover?.let(::add)
            for (chapter in record.contents.mapNotNull { it.chapter }) {
                add(chapter.text)
                add(chapter.audio)
                addAll(chapter.images)
            }
        }.map { File(book, it) }.toSet()
        book.walkBottomUp().forEach {
            // A folder that still has files stays.
            if (it != book && (it.isDirectory || it !in named)) it.delete()
        }
    }

    private fun bookOf(record: Record): Book {
        val book = File(folder, record.fingerprint)
        val sections = record.contents.filter { it.narrated }
        val place = places.find { it.book == record.fingerprint }
        val current = sections.indexOfFirst { it.start == place?.chapter && it.chapter != null }
        var positionMs = 0L
        var finished = false
        if (place != null && current >= 0) {
            val chapter = sections[current].chapter!!
            finished = place.ended
            positionMs = if (finished) {
                chapter.durationMs
            } else if (place.audio == chapter.audio) {
                place.positionMs
            } else {
                // Narrated again: the same sentence, at its new time.
                sentencesOf(File(book, chapter.text)).lastOrNull { it.at <= place.at }?.startMs ?: 0
            }
        }
        val words = sections.sumOf { it.words.toLong() }
        var heard = sections.take(current.coerceAtLeast(0)).sumOf { it.words.toLong() }
        if (current >= 0) heard += sections[current].words * positionMs / sections[current].chapter!!.durationMs
        val chapters = sections.mapIndexed { i, section ->
            val chapter = section.chapter
            val state = when {
                chapter == null -> ChapterState.MISSING
                i < current || (i == current && finished) -> ChapterState.HEARD
                i == current -> ChapterState.CURRENT
                else -> ChapterState.UNHEARD
            }
            Chapter(
                "$ID_PREFIX${record.fingerprint}/${section.start}",
                section.start,
                section.title,
                chapter?.durationMs,
                chapter?.let { File(book, it.audio) },
                state,
                if (state == ChapterState.CURRENT) positionMs else 0,
            )
        }
        return Book(
            record.fingerprint,
            record.title,
            record.authors,
            record.language,
            record.binding,
            record.cover?.let { File(book, it) },
            chapters,
            percentHeard = if (words == 0L) 0 else (heard * 100 / words).toInt(),
            read = place != null,
        )
    }

    private var lastRead: Pair<File, List<ChapterText.Sentence>>? = null

    // The place is saved every few seconds, so the chapter being heard is kept at hand.
    private fun sentencesOf(text: File): List<ChapterText.Sentence> =
        lastRead?.takeIf { it.first == text }?.second
            ?: read<ChapterText>(text)?.sentences.orEmpty().also { lastRead = text to it }

    private fun record(fingerprint: String): Record? =
        parsed[fingerprint] ?: read<Record>(File(File(folder, fingerprint), RECORD))?.also { parsed[fingerprint] = it }

    private inline fun <reified T> read(file: File): T? = try {
        if (file.isFile) packageJson.decodeFromString<T>(file.readText()) else null
    } catch (_: IllegalArgumentException) {
        null
    }

    private inline fun <reified T> write(file: File, value: T) {
        file.parentFile!!.mkdirs()
        val next = File(file.path + ".new")
        next.outputStream().use {
            it.write(packageJson.encodeToString(value).toByteArray())
            it.fd.sync()
        }
        move(next, file)
    }

    private fun move(from: File, to: File) {
        Files.move(from.toPath(), to.toPath(), ATOMIC_MOVE)
    }

    private fun parse(id: String): Pair<String, Int>? {
        if (!id.startsWith(ID_PREFIX)) return null
        val parts = id.removePrefix(ID_PREFIX).split('/')
        val start = parts.getOrNull(1)?.toIntOrNull() ?: return null
        return parts[0] to start
    }

    private inline fun <T> writing(block: () -> T): T = try {
        block()
    } catch (failure: IOException) {
        throw WriteFailure(failure)
    }

    private fun leavesTheFolder(name: String): Boolean =
        name.startsWith('/') || '\\' in name || name.split('/').any { it == ".." }

    private class Cancel : RuntimeException()

    private class WriteFailure(cause: IOException) : RuntimeException(cause)

    private class Counting(input: InputStream, private val onRead: (Long) -> Unit) : FilterInputStream(input) {
        private var total = 0L

        override fun read(): Int = super.read().also { if (it >= 0) count(1) }

        override fun read(b: ByteArray, off: Int, len: Int): Int =
            super.read(b, off, len).also { if (it > 0) count(it) }

        private fun count(bytes: Int) {
            total += bytes
            onRead(total)
        }
    }

    @Serializable
    private data class Record(
        val fingerprint: String,
        val title: String,
        val authors: List<String>,
        val language: String,
        val binding: String?,
        val cover: String?,
        val contents: List<StoredSection>,
        val order: Int,
    )

    @Serializable
    private data class StoredSection(
        val title: String,
        val start: Int,
        val end: Int,
        val words: Int,
        val narrated: Boolean,
        val chapter: StoredChapter?,
    )

    @Serializable
    private data class StoredChapter(
        val text: String,
        val audio: String,
        val durationMs: Long,
        val translationLanguage: String,
        val images: List<String>,
    )

    @Serializable
    private data class Place(
        val book: String,
        val chapter: Int,
        val at: Int,
        val positionMs: Long,
        val audio: String,
        val ended: Boolean,
    )

    private companion object {
        const val ID_PREFIX = "awen:"
        const val RECORD = "book.json"
        const val BUFFER_BYTES = 64 * 1024

        /** Below this, a write that failed is taken to have run out of space. */
        const val SPARE_BYTES = 16L * 1024 * 1024
    }
}
