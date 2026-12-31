package app.awen.reader

import app.awen.core.After
import app.awen.core.Library
import app.awen.core.Sentence
import app.awen.core.after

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
)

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
    )
}
