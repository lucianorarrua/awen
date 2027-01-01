package app.awen.core

import kotlinx.serialization.Serializable
import java.io.File
import java.io.IOException
import java.util.UUID

// The words the reader keeps to practice, as docs/spec/saved-words.md describes them. Every reader has the same rules,
// which docs/spec/cases/saved-words.json checks.

/** What a Saved Word is known by: its Book, the position of its sentence, and the place of each of its words in it. */
data class SavedWordId(val book: String, val at: Int, val words: List<Span>)

/** A copy of all that there is to practice with, which nothing that happens to its Book changes. */
@Serializable
data class SavedWord(
    val book: String,
    val bookTitle: String,
    val authors: List<String>,
    val chapterTitle: String,
    val language: String,
    val translationLanguage: String,
    val at: Int,
    val sentence: String,
    val sentenceTranslation: String?,
    /** One, or those of an expression. Their times are from the start of its own [audio]. */
    val words: List<Word>,
    val text: String,
    val translation: String,
    val pronunciation: String?,
    /** The name of a file, which [SavedWords.audio] finds. */
    val audio: String,
    /** In milliseconds since 1970. */
    val savedAt: Long,
    /** The pieces of [sentence] that are raised or lowered. */
    val scripts: List<Script> = emptyList(),
) {
    val id get() = SavedWordId(book, at, words.map { Span(it.from, it.to) })
}

/** A word in the sentence where it was looked up. [book] is a fingerprint, and [chapter] a [Chapter.id]. */
class LookedUpWord(val book: String, val chapter: String, val sentence: Sentence, val lookup: Lookup) {
    val id = SavedWordId(book, sentence.at, lookup.words)

    val canBeSaved get() = lookup.meaning is Meaning.Here
}

/** What came of a tap on Save. */
enum class Toggled { SAVED, TAKEN_BACK, NOT_SAVED, NOT_TAKEN_BACK }

/**
 * The Saved Words, kept in one folder: a list, and a clip for each with the audio of its sentence.
 *
 * A clip is written before the list names it, and deleted after the list forgets it, so stopping at any point leaves
 * a whole word or none. [folder] is not inside that of the [library], which deletes what it does not know.
 */
class SavedWords(
    private val folder: File,
    private val library: Library,
    private val now: () -> Long = System::currentTimeMillis,
    private val flush: (File) -> Unit = ::flushNames,
) {
    private val listFile = File(folder, "saved-words.json")
    private val clips = File(folder, "audio")

    /** In the order they were saved. It can be read while a word is being saved. */
    @Volatile
    var all: List<SavedWord>
        private set

    private var unreadable: Boolean

    init {
        val stored = readStored<SavedList>(listFile)?.takeIf { it.version <= VERSION }
        all = stored?.words.orEmpty()
        unreadable = stored == null && listFile.exists()
    }

    fun audio(word: SavedWord) = File(clips, word.audio)

    /** Saves the word, or takes it back if it is saved. It takes a moment, and is done once it is on disk. */
    @Synchronized
    fun toggle(word: LookedUpWord): Toggled {
        val saved = all.find { it.id == word.id }
        return if (saved != null) {
            if (takeBack(saved)) Toggled.TAKEN_BACK else Toggled.NOT_TAKEN_BACK
        } else {
            if (save(word)) Toggled.SAVED else Toggled.NOT_SAVED
        }
    }

    /** Deletes the clips that the list does not name. Only when it was read, now and always: others may be in one set aside. */
    @Synchronized
    fun cleanUp() {
        if (unreadable || hasAside(listFile)) return
        val named = all.map { it.audio }.toSet()
        val unnamed = clips.listFiles().orEmpty().filter { it.name !in named }
        if (unnamed.isNotEmpty() && flushed()) unnamed.forEach { it.delete() }
    }

    private fun save(word: LookedUpWord): Boolean {
        val meaning = word.lookup.meaning as? Meaning.Here ?: return false
        val source = library.openSentence(word.chapter, word.sentence) ?: return false
        val clip = File(clips, "${UUID.randomUUID()}.opus")
        try {
            source.audio.use { audio ->
                clips.mkdirs()
                clip.outputStream().use {
                    cutOpus(audio, source.clip, it)
                    it.fd.sync()
                }
                flush(clips)
            }
            val start = source.clip.startMs
            val spans = word.lookup.words.toSet()
            write(
                all + SavedWord(
                    book = word.book,
                    bookTitle = source.bookTitle,
                    authors = source.authors,
                    chapterTitle = source.chapterTitle,
                    language = source.language,
                    translationLanguage = source.translationLanguage,
                    at = word.sentence.at,
                    sentence = word.sentence.text,
                    sentenceTranslation = word.sentence.translation,
                    words = word.sentence.words.filter { Span(it.from, it.to) in spans }
                        .map { it.copy(startMs = it.startMs?.minus(start), endMs = it.endMs?.minus(start)) },
                    text = word.lookup.text,
                    translation = meaning.translation,
                    pronunciation = meaning.pronunciation,
                    audio = clip.name,
                    savedAt = now(),
                    scripts = word.sentence.scripts,
                ),
            )
        } catch (_: IOException) {
            clip.delete()
            return false
        }
        flushed()
        return true
    }

    private fun takeBack(word: SavedWord): Boolean {
        try {
            write(all - word)
        } catch (_: IOException) {
            return false
        }
        // Otherwise the next start deletes it, since the list that names it could still come back.
        if (flushed()) audio(word).delete()
        return true
    }

    private fun write(words: List<SavedWord>) {
        if (unreadable) {
            setAside(listFile)
            unreadable = false
        }
        writeStored(listFile, SavedList(words = words))
        all = words
    }

    /** Waits until the list is on disk. When that fails the list is the new one already, so the tap did not fail. */
    private fun flushed(): Boolean = try {
        flush(folder)
        true
    } catch (_: IOException) {
        false
    }

    @Serializable
    private data class SavedList(val version: Int = VERSION, val words: List<SavedWord>)

    private companion object {
        const val VERSION = 1
    }
}

/** The piece of the chapter's audio to keep of a sentence: a little more than it, and nothing of those beside it. */
internal fun List<Sentence>.clipOf(index: Int, durationMs: Long): Times {
    val (start, end) = this[index].run { startMs to endMs }
    val before = getOrNull(index - 1)?.endMs ?: 0
    val after = getOrNull(index + 1)?.startMs ?: durationMs
    // A damaged package can have sentences that overlap.
    return Times(maxOf(start - MARGIN_MS, before).coerceAtMost(start), minOf(end + MARGIN_MS, after).coerceAtLeast(end))
}

/** How far the times of a sentence can be from where it is heard. */
private const val MARGIN_MS = 100L
