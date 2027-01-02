package app.awen.core

import kotlinx.serialization.Serializable
import java.io.File
import java.io.FileInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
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
    /** Its place among the Books with its title and authors, from 1, in the order they were imported. Null with no other. */
    val edition: Int? = null,
    /** What the brightness of its cover is multiplied by in the dark. Null when it is not known. */
    val coverDim: Float? = null,
    /** The space it takes on the phone. */
    val bytes: Long = 0,
) {
    val chaptersHere: Int get() = chapters.count { it.here }

    /** Whether its last chapter was heard to the end. */
    val finished: Boolean get() = chapters.lastOrNull()?.state == ChapterState.HEARD

    fun chapter(start: Int): Chapter? = chapters.find { it.start == start }

    /**
     * Where the voice goes from here: on from the place, or from the first chapter on the phone when
     * the Book was not started or is finished.
     */
    fun next(): Next? {
        val current = chapters.find { it.state == ChapterState.CURRENT }
        if (current != null) return if (current.here) Next.Here(current, current.positionMs) else Next.Missing(current)
        val heard = chapters.indexOfLast { it.state == ChapterState.HEARD }
        if (heard < 0 || finished) return chapters.firstOrNull { it.here }?.let { Next.Here(it, 0) }
        return when (val after = after(chapters[heard].start)) {
            is After.Here -> Next.Here(after.chapter, 0)
            is After.Missing -> Next.Missing(after.chapter)
            After.End -> null
        }
    }

    /**
     * What is deleted when the chapter that starts at [start] is, or with null the whole Book. A Book is never left
     * without chapters, so the last one on the phone is the whole Book. Null for a chapter that is not on the phone.
     */
    fun deletion(start: Int?): Deletion? {
        val chapter = chapters.find { it.start == start && it.here }
        if (chapter == null && start != null) return null
        if (chapter == null || chaptersHere == 1) return Deletion(this, null, bytes, read)
        // The chapters before the one of the place count as heard, so it is the last that is not unheard.
        val placed = chapters.lastOrNull { it.state != ChapterState.UNHEARD }
        return Deletion(this, chapter, chapter.bytes, keepsPlace = chapter == placed)
    }
}

/** What is asked before it is deleted from the phone. */
data class Deletion(
    val book: Book,
    /** Null for the whole Book. */
    val chapter: Chapter?,
    /** The space it frees. */
    val bytes: Long,
    /** Whether it holds a reading position, which is kept. */
    val keepsPlace: Boolean,
) {
    /** The chapters that go, by their [Chapter.id]. */
    val ids: Set<String> = (if (chapter != null) listOf(chapter) else book.chapters.filter { it.here }).map { it.id }.toSet()
}

sealed interface Next {
    val chapter: Chapter

    data class Here(override val chapter: Chapter, val positionMs: Long) : Next

    /** A chapter that is not on the phone is never skipped over. It is the current one when it was deleted before its end. */
    data class Missing(override val chapter: Chapter) : Next
}

data class Chapter(
    /** What identifies it wherever it is played. It stays when the chapter is replaced. */
    val id: String,
    val start: Int,
    val title: String,
    /** Null, like the audio, when the chapter is not on the phone. */
    val durationMs: Long?,
    val audio: File?,
    val state: ChapterState,
    /** The place reached in the current chapter when it is on the phone, and otherwise 0. */
    val positionMs: Long,
    /** That of its Contextual Translations. Null when the chapter is not on the phone. */
    val translationLanguage: String? = null,
    /** The space it takes on the phone, and that deleting it frees. */
    val bytes: Long = 0,
) {
    /** Whether it is on the phone. What was heard of it does not depend on that. */
    val here: Boolean get() = audio != null
}

enum class ChapterState { UNHEARD, CURRENT, HEARD }

sealed interface ImportResult {
    data class Imported(
        val book: Book,
        val added: Int,
        val replaced: Int,
        val newBook: Boolean,
        /** Whether it is a new Book with the title and authors of another one. */
        val twin: Boolean,
    ) : ImportResult

    /** Not a Book Package, or a damaged one. */
    data object Damaged : ImportResult

    /** Made by a newer awen. */
    data object Newer : ImportResult

    /** What the Library keeps about this Book cannot be read. Going on would delete its chapters. */
    data object UnreadableBook : ImportResult

    /** [needed] is null when it is not known, or the package alone would fit. */
    data class NoSpace(val needed: Long?, val free: Long) : ImportResult

    data object Cancelled : ImportResult
}

/** What is known of a sentence besides its text. [clip] is the piece of [audio], the chapter's, to keep of it. */
internal class OpenSentence(
    val bookTitle: String,
    val authors: List<String>,
    val language: String,
    val chapterTitle: String,
    val translationLanguage: String,
    val clip: Times,
    val audio: FileInputStream,
)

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
    /** Works out [Book.coverDim] of an image, once for each import, since only the app can decode it. */
    private val dimOf: (File) -> Float? = { null },
) {
    private val staging = File(folder, ".staging")
    private val placesFile = File(folder, "places.json")

    /** Names the import that is running, so that the next start can tell when it was cut short. */
    private val runningFile = File(folder, "importing.json")

    // Parsed once: the screen lists the Books every few seconds, on the main thread.
    private val parsed = mutableMapOf<String, Record>()

    // Measured once for each record, for the same reason.
    private val sizes = mutableMapOf<String, Sizes>()

    // Newest first.
    private var places: List<Place>

    /** Whether there are places on disk that could not be read. They are set aside, not overwritten. */
    private var placesUnreadable: Boolean

    init {
        val saved = readPlaces()
        places = saved.orEmpty()
        placesUnreadable = saved == null && placesFile.exists()
    }

    /** The last Book read comes first. Those never read follow, in the order they were added. */
    @Synchronized
    fun books(): List<Book> {
        val records = records()
        val editions = editions(records)
        return records
            .sortedWith(compareBy<Record> { record -> placeIn(record)?.let(places::indexOf) ?: places.size }.thenBy { it.order })
            .map { bookOf(it, editions[it.fingerprint]) }
    }

    @Synchronized
    fun book(fingerprint: String): Book? = record(fingerprint)?.let { bookOf(it, editions(records())[fingerprint]) }

    /** The Book and chapter with this [Chapter.id], when it is on the phone. */
    @Synchronized
    fun find(id: String): Pair<Book, Chapter>? {
        val (fingerprint, start) = parse(id) ?: return null
        val book = book(fingerprint) ?: return null
        val chapter = book.chapter(start)?.takeIf { it.here } ?: return null
        return book to chapter
    }

    /** Whether [id] is that of a chapter of a Book, and it is not on the phone. */
    fun lacks(id: String): Boolean = parse(id) != null && find(id) == null

    /** What the chapter has on the page. Null when it is not on the phone or cannot be read. */
    @Synchronized
    fun page(id: String): ChapterPage? {
        val (fingerprint, start) = parse(id) ?: return null
        val chapter = record(fingerprint)?.contents?.find { it.start == start }?.chapter ?: return null
        val book = File(folder, fingerprint)
        // The first folder of a stored path is that of the import which brought it.
        return readStored<ChapterText>(File(book, chapter.text))?.let { ChapterPage(it.shown, File(book, chapter.text.substringBefore('/'))) }
    }

    /**
     * A sentence of the chapter with its audio, open so that an import cannot take it away meanwhile. Null when the
     * chapter does not have [sentence] any more, just as it is, or its audio cannot be opened.
     */
    @Synchronized
    internal fun openSentence(id: String, sentence: Sentence): OpenSentence? {
        val (fingerprint, start) = parse(id) ?: return null
        val record = record(fingerprint) ?: return null
        val section = record.contents.find { it.start == start && it.chapter != null } ?: return null
        val chapter = section.chapter!!
        val folder = File(folder, fingerprint)
        val text = File(folder, chapter.text)
        // The chapter being heard stays at hand, although this is another one.
        val sentences = atHand(text) ?: readStored<ChapterText>(text)?.sentences.orEmpty()
        val index = sentences.indexOf(sentence)
        if (index < 0) return null
        val audio = try {
            FileInputStream(File(folder, chapter.audio))
        } catch (_: IOException) {
            return null
        }
        return OpenSentence(
            bookTitle = record.title,
            authors = record.authors,
            language = record.language,
            chapterTitle = section.title,
            translationLanguage = chapter.translationLanguage,
            clip = sentences.clipOf(index, chapter.durationMs),
            audio = audio,
        )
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
     *
     * When it cannot be saved, as on a full disk, it is kept in memory and saved with the next one.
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
        val place = Place(fingerprint, start, at, position, chapter.audio, ended, chapter.durationMs)
        places = listOf(place) + places.filterNot { it.book == fingerprint }
        try {
            savePlaces()
        } catch (_: IOException) {
            // The next save writes every place, this one included.
        }
    }

    /**
     * Deletes the chapter that starts at [start], or with null the whole Book: what [Book.deletion] says. Whenever the app
     * stops, what was being deleted is there or gone. The reading position stays.
     *
     * Once it returns it is out of the Library. Its files go in what [later] is given, which can run on another thread,
     * and what is left of them goes at the next start. Returns false when nothing could be deleted.
     */
    @Synchronized
    fun delete(fingerprint: String, start: Int? = null, later: (() -> Unit) -> Unit = { it() }): Boolean {
        val record = record(fingerprint) ?: return false
        // What is asked before is worked out here again, by the same rule.
        val deletion = book(fingerprint)?.deletion(start) ?: return false
        val before = places
        settlePlace(record)
        val leftover = deletion.chapter.let { chapter ->
            if (chapter == null) takeOut(fingerprint) else takeOut(record, record.contents.first { it.start == chapter.start })
        }
        if (leftover == null) {
            places = before
            return false
        }
        later {
            leftover()
            saveKeptPlaces()
        }
        return true
    }

    /** Takes a chapter out of its Book, and returns what removes its files. Null when that cannot be done. */
    private fun takeOut(record: Record, section: StoredSection): (() -> Unit)? {
        val book = File(folder, record.fingerprint)
        val next = record.copy(contents = record.contents.map { if (it === section) it.copy(chapter = null) else it })
        try {
            writeStored(File(book, RECORD), next)
        } catch (_: IOException) {
            // A full phone is when things are deleted. Without its audio the next start takes the chapter for deleted,
            // whether or not the space that this frees is enough to write that it is.
            if (!File(book, section.chapter!!.audio).delete()) return null
            try {
                writeStored(File(book, RECORD), next)
            } catch (_: IOException) {
            }
        }
        parsed[record.fingerprint] = next
        val files = (record.files - next.files).map { File(book, it) }
        return {
            // Only its own, one by one: an import can be adding others.
            for (file in files) {
                file.delete()
                // A folder that still has files stays.
                generateSequence(file.parentFile) { it.parentFile }.takeWhile { it != book && it.delete() }.count()
            }
        }
    }

    /** Takes a whole Book out of the Library, and returns what removes its files. Null when that cannot be done. */
    private fun takeOut(fingerprint: String): (() -> Unit)? {
        val book = File(folder, fingerprint)
        val name = UUID.randomUUID().toString()
        fun movedTo(gone: File): File? = try {
            gone.parentFile!!.mkdirs()
            moveStored(book, gone)
            gone
        } catch (_: IOException) {
            null
        }
        var gone = movedTo(File(staging, name))
        if (gone == null) {
            // With no room for the other folder. Without its record it is no Book, so it can wait beside the rest.
            if (!File(book, RECORD).delete()) return null
            gone = movedTo(File(folder, name))
            // Nothing may be in its place when it is imported again.
            if (gone == null) book.deleteRecursively()
        }
        parsed -= fingerprint
        sizes -= fingerprint
        return { gone?.deleteRecursively() }
    }

    /** Keeps with the place how far it is into its chapter, which could not be told without the chapter. */
    private fun settlePlace(record: Record) {
        val place = places.find { it.book == record.fingerprint } ?: return
        val chapter = record.contents.find { it.start == place.chapter }?.chapter ?: return
        val settled = place.copy(positionMs = reached(place, chapter, File(folder, place.book)), audio = chapter.audio, durationMs = chapter.durationMs)
        places = places.map { if (it === place) settled else it }
    }

    /** Also those that could not be saved before, now that there is room. */
    @Synchronized
    private fun saveKeptPlaces() {
        if (places.isEmpty()) return
        try {
            savePlaces()
        } catch (_: IOException) {
            // As in [reach].
        }
    }

    private fun savePlaces() {
        if (placesUnreadable) {
            setAside(placesFile)
            placesUnreadable = false
        }
        writeStored(placesFile, Places(places = places))
    }

    /**
     * Adds the Book Package read from [input], which is read once, from start to end.
     *
     * [size] is its length in bytes, when it is known. [onProgress] gets how much of it was read.
     * [name] is what [interrupted] tells after the app was closed in the middle.
     */
    fun import(
        input: InputStream,
        size: Long? = null,
        onProgress: (Long) -> Unit = {},
        isCancelled: () -> Boolean = { false },
        name: String? = null,
    ): ImportResult {
        forgetInterrupted()
        val free = freeSpace()
        if (size != null && size > free) return ImportResult.NoSpace(size, free)
        val generation = UUID.randomUUID().toString()
        val extracted = File(staging, generation)
        return try {
            if (name != null) writing { writeStored(runningFile, Running(name, generation)) }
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
                // The size is that of the package, compressed. When that much is free it explains nothing.
                ImportResult.NoSpace(size?.takeIf { it > left }, left)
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
            runningFile.delete()
        }
    }

    /**
     * The name of the package whose import the app was closed in the middle of, until
     * [forgetInterrupted] or another import. Not to be called during an import.
     */
    @Synchronized
    fun interrupted(): String? {
        val cut = readStored<Running>(runningFile) ?: return null
        // It may have been closed just after the Book was all in.
        val landed = records().any { record -> record.contents.any { it.chapter?.audio?.startsWith("${cut.generation}/") == true } }
        if (landed) forgetInterrupted()
        return cut.name.takeUnless { landed }
    }

    fun forgetInterrupted() {
        runningFile.delete()
    }

    /** Removes what an import or a deletion that did not finish left behind. Not to be called during an import. */
    @Synchronized
    fun cleanUp() {
        staging.deleteRecursively()
        for (book in folder.listFiles().orEmpty().filter { it.isDirectory }) {
            val record = record(book.name)
            // A folder with no record is a first import that did not finish, or a Book that was being deleted.
            // One whose record cannot be read is left alone.
            if (record != null && record.contents.any { it.chapter != null }) {
                prune(book, record)
            } else if (record != null || !File(book, RECORD).exists()) {
                // A Book has at least one chapter. One that lost them all was being deleted.
                parsed -= book.name
                book.deleteRecursively()
            }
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

        val index = readIndex(textOf(file("awen.json")))
        val incoming = index.contents.map { section ->
            val chapter = section.chapter?.let { chapter ->
                val text = packageJson.decodeFromString<ChapterText>(textOf(file(chapter.text)))
                if (!text.isInOrder(section.start, section.end)) throw DamagedPackage()
                val images = text.images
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
        val cover = index.book.cover?.let { "$generation/$it" to dimOf(file(it)) }

        synchronized(this) {
            val fingerprint = index.book.fingerprint
            val old = record(fingerprint)
            val book = File(folder, fingerprint)
            if (old == null && File(book, RECORD).exists()) return ImportResult.UnreadableBook
            val had = old?.contents.orEmpty().filter { it.chapter != null }.associateBy { it.start }
            val placed = places.find { it.book == fingerprint }?.chapter
            val kept = old?.contents.orEmpty().filter { it.chapter != null || (it.narrated && it.start == placed) }.associateBy { it.start }
            val brought = incoming.filter { it.chapter != null }.map { it.start }.toSet()
            // A chapter that is on the phone is never lost, whatever the new contents say, nor is the one of the place.
            val listed = incoming.filter { it.narrated }.map { it.start }.toSet()
            val contents = incoming
                .filterNot { !it.narrated && it.start in kept }
                .map { if (it.narrated && it.chapter == null) it.copy(chapter = had[it.start]?.chapter) else it }
                .plus(kept.values.filter { it.start !in listed })
                .sortedBy { it.start }
            val record = Record(
                fingerprint = fingerprint,
                title = index.book.title,
                authors = index.book.authors,
                language = index.book.language,
                binding = index.book.binding,
                cover = if (cover != null) cover.first else old?.cover,
                coverDim = if (cover != null) cover.second else old?.coverDim,
                contents = contents,
                order = old?.order ?: ((records().maxOfOrNull { it.order } ?: 0) + 1),
            )
            try {
                writing {
                    book.mkdirs()
                    moveStored(extracted, File(book, generation))
                    writeStored(File(book, RECORD), record)
                }
            } catch (failure: WriteFailure) {
                // With no record that names them, the files would stay until the next start.
                if (old == null) book.deleteRecursively() else File(book, generation).deleteRecursively()
                throw failure
            }
            parsed[fingerprint] = record
            prune(book, record)
            val imported = bookOf(record, editions(records())[fingerprint])
            return ImportResult.Imported(
                imported,
                added = (brought - had.keys).size,
                replaced = (brought intersect had.keys).size,
                newBook = old == null,
                twin = old == null && imported.edition != null,
            )
        }
    }

    /** The text of a JSON file of the package. A small package can hold one that would fill the memory. */
    private fun textOf(file: File): String {
        if (file.length() > MAX_JSON_BYTES) throw DamagedPackage()
        return file.readText()
    }

    /** Deletes the files of a Book that its record does not name. */
    private fun prune(book: File, record: Record) {
        val named = (record.files + RECORD).map { File(book, it) }.toSet()
        book.walkBottomUp().forEach {
            // A folder that still has files stays.
            if (it != book && (it.isDirectory || it !in named)) it.delete()
        }
    }

    private fun records(): List<Record> = folder.listFiles().orEmpty().mapNotNull { record(it.name) }

    /** The [Book.edition] of each Book that shares its title and authors with another. */
    private fun editions(records: List<Record>): Map<String, Int> =
        records.groupBy { it.title to it.authors }.values.filter { it.size > 1 }
            .flatMap { same -> same.sortedBy { it.order }.mapIndexed { i, record -> record.fingerprint to i + 1 } }
            .toMap()

    private fun bookOf(record: Record, edition: Int?): Book {
        val book = File(folder, record.fingerprint)
        val sections = record.contents.filter { it.narrated }
        val place = placeIn(record)
        val sizes = sizesOf(record)
        val current = sections.indexOfFirst { it.start == place?.chapter }
        val positionMs = if (current < 0) 0 else sections[current].chapter?.let { reached(place!!, it, book) } ?: 0
        val words = sections.sumOf { it.words.toLong() }
        var heard = sections.take(current.coerceAtLeast(0)).sumOf { it.words.toLong() }
        if (current >= 0) heard += heardOf(sections[current], place!!, positionMs)
        val chapters = sections.mapIndexed { i, section ->
            val chapter = section.chapter
            val state = when {
                i < current || (i == current && place!!.ended) -> ChapterState.HEARD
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
                chapter?.translationLanguage,
                sizes.chapters[section.start] ?: 0,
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
            edition = edition,
            coverDim = record.coverDim,
            bytes = sizes.whole,
        )
    }

    /** Where [place] is in the audio that its chapter has now. */
    private fun reached(place: Place, chapter: StoredChapter, book: File): Long = when {
        place.ended -> chapter.durationMs
        place.audio == chapter.audio -> place.positionMs
        // Narrated again: the same sentence, at its new time.
        else -> sentencesOf(File(book, chapter.text)).lastOrNull { it.at <= place.at }?.startMs ?: 0
    }

    /** How many words of the chapter of [place] were heard, also when it is not on the phone any more. */
    private fun heardOf(section: StoredSection, place: Place, positionMs: Long): Long {
        val chapter = section.chapter
        return when {
            chapter != null -> section.words * positionMs / chapter.durationMs
            place.ended -> section.words.toLong()
            place.durationMs != null -> section.words * place.positionMs / place.durationMs
            // Saved before the length was kept with it. What is known is the sentence.
            else -> section.words.toLong() * (place.at - section.start) / (section.end - section.start).coerceAtLeast(1)
        }
    }

    /** The reading position of a Book. One in a chapter that it does not list counts as none. */
    private fun placeIn(record: Record): Place? =
        places.find { it.book == record.fingerprint }?.takeIf { place -> record.contents.any { it.narrated && it.start == place.chapter } }

    /**
     * The space that the files of [record] take: those of each chapter, by where it starts, and all of them. One of two
     * chapters counts for neither, since it stays when one is deleted.
     */
    private class Sizes(val record: Record, val chapters: Map<Int, Long>, val whole: Long)

    private fun sizesOf(record: Record): Sizes {
        sizes[record.fingerprint]?.takeIf { it.record === record }?.let { return it }
        val book = File(folder, record.fingerprint)
        val lengths = record.files.associateWith { File(book, it).length() }
        val uses = record.contents.flatMap { it.chapter?.files.orEmpty() }.groupingBy { it }.eachCount()
        val chapters = record.contents.associate { section ->
            section.start to section.chapter?.files.orEmpty().filter { uses[it] == 1 }.sumOf(lengths::getValue)
        }
        return Sizes(record, chapters, lengths.values.sum()).also { sizes[record.fingerprint] = it }
    }

    private var lastRead: Pair<File, List<Sentence>>? = null

    // The place is saved every few seconds, so the chapter being heard is kept at hand.
    private fun sentencesOf(text: File): List<Sentence> =
        atHand(text) ?: readStored<ChapterText>(text)?.sentences.orEmpty().also { lastRead = text to it }

    private fun atHand(text: File): List<Sentence>? = lastRead?.takeIf { it.first == text }?.second

    /** Null when there is none, and also when it cannot be read or a newer awen wrote it. */
    private fun record(fingerprint: String): Record? =
        parsed[fingerprint] ?: readStored<Record>(File(File(folder, fingerprint), RECORD))
            ?.takeIf { it.version <= STORED_VERSION }
            ?.let { withoutLost(it) }
            ?.also { parsed[fingerprint] = it }

    /** A chapter whose files are not there was being deleted when the app stopped. */
    private fun withoutLost(record: Record): Record {
        val book = File(folder, record.fingerprint)
        fun StoredChapter.isWhole() = File(book, audio).isFile && File(book, text).isFile
        return record.copy(contents = record.contents.map { if (it.chapter?.isWhole() == false) it.copy(chapter = null) else it })
    }

    /** Null when they cannot be read. Before they had a version, the file was only the list. */
    private fun readPlaces(): List<Place>? =
        readStored<Places>(placesFile)?.takeIf { it.version <= STORED_VERSION }?.places ?: readStored<List<Place>>(placesFile)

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

    // A file with no version is from before it was written, and is of version 1.
    @Serializable
    private data class Record(
        val version: Int = STORED_VERSION,
        val fingerprint: String,
        val title: String,
        val authors: List<String>,
        val language: String,
        val binding: String?,
        val cover: String?,
        val contents: List<StoredSection>,
        val order: Int,
        val coverDim: Float? = null,
    ) {
        /** All that belongs to the Book, but its record. */
        val files: Set<String> get() = contents.flatMap { it.chapter?.files.orEmpty() }.toSet() + setOfNotNull(cover)
    }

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
    ) {
        /** All that belongs to the chapter. */
        val files: Set<String> get() = setOf(text, audio) + images
    }

    @Serializable
    private data class Places(val version: Int = STORED_VERSION, val places: List<Place>)

    @Serializable
    private data class Running(val name: String, val generation: String)

    @Serializable
    private data class Place(
        val book: String,
        val chapter: Int,
        val at: Int,
        val positionMs: Long,
        val audio: String,
        val ended: Boolean,
        /** The length of [audio], to tell how much was heard once it is not there. */
        val durationMs: Long? = null,
    )

    private companion object {
        const val ID_PREFIX = "awen:"
        const val RECORD = "book.json"
        const val BUFFER_BYTES = 64 * 1024

        /** The version of `book.json` and `places.json`. */
        const val STORED_VERSION = 1

        /** The text of a whole book is about 1 MB, and a chapter with its times several times its text. */
        const val MAX_JSON_BYTES = 16L * 1024 * 1024

        /** Below this, a write that failed is taken to have run out of space. */
        const val SPARE_BYTES = 16L * 1024 * 1024
    }
}
