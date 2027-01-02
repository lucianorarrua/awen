package app.awen.reader

import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.Deletion
import java.io.Serializable
import kotlinx.coroutines.delay

/** What is on the page of a Book while it is chosen what to delete from it. */
internal class DeleteChoice(
    val open: Boolean,
    /** What is asked about, before it is deleted. */
    val question: Deletion?,
    /** Whether that was tried and could not be done. */
    val failed: Boolean,
    /** What a screen reader is told once it is. */
    val says: String,
    val focus: DeleteFocus,
    val start: () -> Unit,
    /** Asks about the chapter that starts there, or with null about the whole Book. */
    val ask: (Int?) -> Unit,
    val keep: () -> Unit,
    val delete: () -> Unit,
    val close: () -> Unit,
) {
    /** The state of the list on the page, where what takes the focus is brought into view. */
    @Composable
    fun rememberList(): LazyListState = rememberLazyListState().also { SideEffect { focus.list = it } }
}

/** What the question is about: the chapter that starts at [chapter], or with null the whole Book. */
private data class Asked(val chapter: Int?) : Serializable

/** [book] is the one on the page, and null when nothing can be deleted there. Another one starts with nothing chosen. */
@Composable
internal fun rememberDeleteChoice(books: List<Book>, book: Book?, controls: Controls, actions: LibraryActions): DeleteChoice {
    val fingerprint = book?.fingerprint
    var choosing by rememberSaveable(fingerprint) { mutableStateOf(false) }
    var asked by rememberSaveable(fingerprint) { mutableStateOf<Asked?>(null) }
    var failed by rememberSaveable(fingerprint) { mutableStateOf(false) }
    var says by remember { mutableStateOf("") }
    var failedAgain by remember { mutableIntStateOf(0) }
    val focus = remember { DeleteFocus() }
    val open = choosing && book != null
    val question = if (open) asked?.let { book.deletion(it.chapter) } else null
    val resources = LocalResources.current

    fun target(control: String, item: Int? = null, told: String? = null) {
        focus.target = DeleteFocus.Target(control, item, told)
    }

    /** The first item of the page is what the Book is. */
    fun rowOf(chapter: Chapter, told: String? = null) =
        target(Controls.chapter(book!!.fingerprint, chapter.start), book.chapters.indexOf(chapter) + 1, told)

    fun start() {
        actions.closeImport()
        choosing = true
        target(Controls.BAR)
    }

    fun close() {
        choosing = false
        asked = null
        target(Controls.DELETE, item = book!!.chapters.size + 1)
    }

    fun ask(chapter: Int?) {
        // What was to take the focus gives way to the question.
        focus.target = null
        asked = Asked(chapter)
        failed = false
    }

    fun keep() {
        val chapter = book!!.chapters.find { it.start == asked?.chapter }
        asked = null
        if (chapter != null) rowOf(chapter) else target(Controls.DOCK)
    }

    fun delete() {
        // A second tap can come before the question is off the screen.
        val deletion = question.takeIf { asked != null } ?: return
        if (!actions.delete(deletion)) {
            if (failed) failedAgain++
            failed = true
            return
        }
        failed = false
        asked = null
        val chapter = deletion.chapter
        val edition = deletion.book.edition
        val told = when {
            chapter != null -> resources.getString(R.string.deleted, chapter.title)
            edition != null -> resources.getString(R.string.edition_deleted, deletion.book.title, resources.getString(R.string.edition, edition))
            else -> resources.getString(R.string.deleted, deletion.book.title)
        }
        if (chapter != null) {
            val rest = book!!.chapters.filter { it.here && it.start != chapter.start }
            rowOf(rest.find { it.start > chapter.start } ?: rest.last(), told)
            return
        }
        choosing = false
        val place = books.indexOfFirst { it.fingerprint == fingerprint }
        val rest = books.filter { it.fingerprint != fingerprint }
        val near = place.coerceAtMost(rest.lastIndex)
        if (near < 0) target(Controls.DOCK, told = told) else target(Controls.book(rest[near].fingerprint), near, told)
        actions.openLibrary()
    }

    BackHandler(open) { if (question != null) keep() else close() }
    val given = givesFocus()
    val manager = LocalFocusManager.current
    LaunchedEffect(asked) {
        if (asked == null) return@LaunchedEffect
        // It may be there already, from a question before this one, and a screen reader is told only of a focus that changes.
        manager.clearFocus()
        // And only of one on something that Android knew of before.
        delay(TOLD_MS)
        focus.keep.focus()
    }
    /** So that the same words are said again the next time, and nobody finds them afterwards, they go. */
    suspend fun say(words: String) {
        try {
            says = words
            delay(SAID_MS)
        } finally {
            says = ""
        }
    }
    LaunchedEffect(failedAgain) {
        // The panel says it the first time. After that its words do not change, and nothing would be said.
        val name = question?.let { it.chapter?.title ?: it.book.title }
        if (failedAgain > 0 && name != null) {
            say(resources.getString(R.string.not_deleted, name) + ". " + resources.getString(R.string.still_on_phone))
        }
    }
    LaunchedEffect(focus.target) {
        val target = focus.target ?: return@LaunchedEffect
        manager.clearFocus()
        delay(TOLD_MS)
        if (given()) {
            target.item?.let { focus.list?.show(it) }
            controls.of(target.control).focus()
        }
        target.says?.let { say(it) }
    }
    return DeleteChoice(open, question, failed, says, focus, ::start, ::ask, ::keep, ::delete, ::close)
}

/** Says [words] to a screen reader. It is always there, since only a change in something known is said. Nothing is seen. */
@Composable
internal fun Told(words: String) = Spacer(
    Modifier.size(1.dp).semantics {
        liveRegion = LiveRegionMode.Polite
        contentDescription = words
    },
)

@Composable
private fun sizeOf(bytes: Long): String = Formatter.formatShortFileSize(LocalContext.current, bytes)

/** The last row of a Book's page. While it is not [shown] its room stays empty. */
@Composable
internal fun DeleteRow(shown: Boolean, controls: Controls, onClick: () -> Unit) {
    val palette = LocalPalette.current
    val name = stringResource(R.string.delete_from_phone)
    val pressed = if (shown) Modifier.takesFocus(controls.of(Controls.DELETE)).press(palette.ink, onClick = onClick) else Modifier.clearAndSetSemantics {}
    Column(
        Modifier.fillMaxWidth().then(pressed),
    ) {
        if (shown) Rule() else Spacer(Modifier.size(1.dp))
        Column(Modifier.heightIn(min = 64.dp).padding(horizontal = 28.dp, vertical = 12.dp), verticalArrangement = Arrangement.Center) {
            Text(
                buildAnnotatedString { withStyle(OFFER) { append(name) } },
                color = if (shown) palette.ink else Color.Transparent,
                style = words(14f, 20f),
            )
        }
    }
}

/** A chapter with the space it takes. One that is not on the phone does not answer. */
@Composable
internal fun ChapterToDelete(book: Book, chapter: Chapter, choice: DeleteChoice, controls: Controls) {
    val pressed: @Composable (Color) -> Modifier = { ink ->
        if (chapter.here) Modifier.press(ink) { choice.ask(chapter.start) } else Modifier.semantics(mergeDescendants = true) {}
    }
    ChapterFrame(book, chapter, controls.of(Controls.chapter(book.fingerprint, chapter.start)), pressed) { ink ->
        if (chapter.here) {
            val says = stringResource(R.string.minutes_and_size, minutes(chapter.durationMs ?: 0), sizeOf(chapter.bytes))
            OfferNote(says, stringResource(R.string.delete_action), ink)
        } else {
            Ink(stringResource(R.string.not_on_phone), words(14f, 20f), Modifier.padding(top = 2.dp), color = ink)
        }
    }
}

/** What the dock says of the whole Book. */
@Composable
internal fun allChapters(book: Book) =
    Triple(stringResource(R.string.all_chapters) + editionAfter(book), book.title, sizeOf(book.bytes))

/** The button in the dock. It goes while something is asked, so that there is one "Delete" to press. */
@Composable
internal fun DeleteAll(choice: DeleteChoice, controls: Controls, modifier: Modifier) {
    if (choice.question != null) return Spacer(modifier)
    val palette = LocalPalette.current
    DockButton(modifier, Modifier.takesFocus(controls.of(Controls.DOCK)).press(palette.pressInk) { choice.ask(null) }) {
        DockAction(stringResource(R.string.delete_action))
    }
}

/** Asks before anything is deleted, and says when it could not be. [stopsVoice] tells that the voice is speaking there. */
@Composable
internal fun DeletePanel(deletion: Deletion, stopsVoice: Boolean, choice: DeleteChoice, sideways: Boolean, maxWords: Dp, modifier: Modifier) {
    val book = deletion.book
    val chapter = deletion.chapter
    val edition = book.edition
    val title = when {
        choice.failed -> stringResource(R.string.not_deleted, chapter?.title ?: book.title)
        chapter != null -> stringResource(R.string.delete_question, chapter.title)
        edition != null -> stringResource(R.string.delete_edition_question, book.title, edition)
        else -> stringResource(R.string.delete_question, book.title)
    }
    val text = if (choice.failed) stringResource(R.string.still_on_phone) else listOfNotNull(
        stringResource(R.string.frees, sizeOf(deletion.bytes)),
        stringResource(if (chapter == null && deletion.keepsPlace) R.string.place_kept_if_imported else R.string.import_again),
        if (chapter != null && deletion.keepsPlace) stringResource(R.string.place_kept) else null,
        if (stopsVoice) stringResource(R.string.voice_will_stop) else null,
    ).joinToString(" ")
    Panel(title, text, sideways, maxWords, remember { FocusRequester() }, modifier) {
        PanelKey(stringResource(if (choice.failed) R.string.close else R.string.keep), Modifier.takesFocus(choice.focus.keep), onClick = choice.keep)
        PanelKey(stringResource(if (choice.failed) R.string.try_again else R.string.delete_action), Modifier, onClick = choice.delete)
    }
}

/** Long enough to be read aloud. */
private const val SAID_MS = 5_000L
