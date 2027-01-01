package app.awen.reader

import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import app.awen.core.After
import app.awen.core.Library
import app.awen.core.Sentence
import app.awen.core.after
import java.io.File

/** What the reading screen shows of one chapter. */
data class Reading(
    /** The chapter's id, the same in the player and in the Library. */
    val id: String,
    val title: String,
    val bookFingerprint: String,
    val bookTitle: String,
    val language: String,
    val binding: String?,
    val durationMs: Long,
    val paragraphs: List<List<Sentence>>,
    val after: After,
    val audio: File,
    /** That of its Contextual Translations. */
    val translationLanguage: String?,
)

/** What the player is asked to play. The service looks up the rest of the chapter by its id. */
fun chapterItem(id: String, title: String, bookTitle: String): MediaItem = MediaItem.Builder()
    .setMediaId(id)
    .setMediaMetadata(MediaMetadata.Builder().setTitle(title).setArtist(bookTitle).build())
    .build()

/** Null when the chapter is not on the phone, or its text cannot be read. */
fun Library.reading(id: String): Reading? {
    val (book, chapter) = find(id) ?: return null
    val paragraphs = paragraphs(id)?.takeIf { it.isNotEmpty() } ?: return null
    return Reading(
        id,
        chapter.title,
        book.fingerprint,
        book.title,
        book.language,
        book.binding,
        chapter.durationMs ?: return null,
        paragraphs,
        book.after(chapter.start),
        chapter.audio ?: return null,
        chapter.translationLanguage,
    )
}
