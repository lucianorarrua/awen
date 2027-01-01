package app.awen.reader

import android.content.ComponentName
import android.net.Uri
import android.view.WindowInsets
import androidx.activity.ComponentActivity
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.Deletion
import app.awen.core.ImportResult
import app.awen.core.Settings
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.rules.RuleChain
import org.junit.rules.TestRule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The Library, on a narrow phone with large text unless a test says otherwise. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h1600dp-xhdpi", fontScale = 2f)
class LibraryScreenTest {
    private val compose = createAndroidComposeRule<ComponentActivity>()

    // The activity the screen is shown in is not one of the app's.
    private val activity = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
        }
    }

    @get:Rule
    val rules: TestRule = RuleChain.outerRule(activity).around(compose)

    private val missing = Chapter("awen:a/1", 1, "A Caucus-Race and a Long Tale", null, null, ChapterState.UNHEARD, 0)
    private val book =
        Book("1-a", "Alice’s Adventures in Wonderland", listOf("Lewis Carroll"), "en", null, null, listOf(missing), 0, false)

    private var picks = 0
    private var cancels = 0
    private var settings by mutableStateOf(Settings())
    private var importing by mutableStateOf<ImportState?>(null)
    private lateinit var input: InputModeManager

    private fun show(book: Book = this.book, onBook: Boolean = true) = compose.setContent {
        input = LocalInputModeManager.current
        shown = remember { mutableStateOf(listOf(book)) }
        opened = remember { mutableStateOf(book.fingerprint.takeIf { onBook }) }
        val actions = LibraryActions(
            { opened.value = it.fingerprint }, { opened.value = null }, { _, _ -> }, { _, _ -> },
            { picks++ }, { cancels++ }, { importing = null }, {}, {}, ::delete,
        )
        LibraryScreen(shown.value, shown.value.find { it.fingerprint == opened.value }, importing, settings, actions, sounding)
    }

    private lateinit var shown: MutableState<List<Book>>
    private lateinit var opened: MutableState<String?>
    private var sounding by mutableStateOf<String?>(null)
    private val deleted = mutableListOf<Deletion>()
    private var canDelete = true

    /** As the Library does. */
    private fun delete(deletion: Deletion): Boolean {
        if (!canDelete) return false
        deleted += deletion
        val rest = shown.value.filter { it.fingerprint != deletion.book.fingerprint }
        val chapter = deletion.chapter
        shown.value = if (chapter == null) {
            rest
        } else {
            listOf(deletion.book.copy(chapters = deletion.book.chapters.map { if (it == chapter) missing(it.start, it.state) else it })) + rest
        }
        return true
    }

    private fun chapter(start: Int, state: ChapterState) = Chapter(
        "awen:a/$start", start, "Chapter $start",
        60_000, File("$start.opus"), state, 0, bytes = start * 1_000_000L,
    )

    private fun missing(start: Int, state: ChapterState = ChapterState.UNHEARD) =
        chapter(start, state).copy(durationMs = null, audio = null, bytes = 0)

    private val waiting =
        book.copy(chapters = listOf(chapter(1, ChapterState.HEARD), missing(2), chapter(3, ChapterState.UNHEARD)), read = true)

    private fun says(text: String) = compose.onNode(hasText(text, substring = true))

    @Test
    fun `the dock offers to import the next chapter when it is missing`() {
        show(waiting, onBook = false)

        says("Next chapter not on this phone").assert(hasText("Chapter 2")).performSemanticsAction(SemanticsActions.OnClick)

        assertEquals(1, picks)
    }

    @Test
    fun `the minutes left are those of the voice at its speed, and the length of a chapter is not`() {
        val current = chapter(1, ChapterState.CURRENT).copy(durationMs = 600_000, positionMs = 120_000)
        show(book.copy(chapters = listOf(current, chapter(2, ChapterState.UNHEARD).copy(durationMs = 600_000)), read = true))
        says("You are here · 8 of 10 min left").assertExists()

        settings = settings.withSpeed(0.5f)
        compose.waitForIdle()

        says("You are here · 16 min left").assertExists()
        compose.onNode(hasText("Chapter 2") and hasText("10 min")).assertExists()
    }

    @Test
    fun `nothing offers to import while one runs`() {
        importing = ImportState.Running("a.awen", 1, 2)
        show(waiting)

        compose.onAllNodes(hasText("Import")).assertCountEquals(0)
        compose.onAllNodes(hasText("· Import", substring = true)).assertCountEquals(0)
        val absent = compose.onAllNodes(hasText("Not on this phone", substring = true))
        absent.assertCountEquals(2) // The row and the dock.
        absent.assertAll(hasClickAction().not())
    }

    @Test
    fun `a finished Book says so and starts again, and its edition tells it from another`() {
        show(book.copy(chapters = listOf(chapter(1, ChapterState.HEARD)), read = true, percentHeard = 100, edition = 2), onBook = false)

        says("Finished · 1 chapter here").assert(hasText("Edition 2"))
        says("Start again").assert(hasText("Finished · Edition 2"))
    }

    @Test
    fun `an interrupted import is told until it is closed`() {
        importing = ImportState.Interrupted("a.awen")
        show()

        says("a.awen was not imported").assertExists()
        says("Close").performSemanticsAction(SemanticsActions.OnClick)
        compose.onAllNodes(hasText("a.awen", substring = true)).assertCountEquals(0)
    }

    @Test
    fun `the focus of a keyboard follows an import and goes back to what started it`() {
        show(waiting)
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }
        val row = compose.onNode(hasText("Chapter 2") and hasText("Not on this phone", substring = true) and hasText("Next chapter").not())
        row.performSemanticsAction(SemanticsActions.OnClick)

        compose.runOnIdle { importing = ImportState.Running("a.awen", 1, 2) }
        says("Cancel").assertIsFocused()
        compose.runOnIdle { importing = ImportState.Finished(Uri.EMPTY, "a.awen", ImportResult.Damaged) }
        says("a.awen could not be imported").assertIsFocused()
        compose.runOnIdle { importing = null }
        row.assertIsFocused()
    }

    @Test
    fun `Cancel answers at once and only once, and keeps its place and the focus`() {
        importing = ImportState.Running("a.awen", 1, 2)
        show(waiting)
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }
        val cancel = says("Cancel")
        cancel.performSemanticsAction(SemanticsActions.RequestFocus)
        val place = cancel.getUnclippedBoundsInRoot()

        cancel.performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle { importing = ImportState.Running("a.awen", 1, 2, cancelling = true) }
        cancel.assertIsNotEnabled().assertIsFocused().performSemanticsAction(SemanticsActions.OnClick)

        assertEquals(1, cancels)
        assertEquals(place, cancel.getUnclippedBoundsInRoot())
        compose.runOnIdle { importing = ImportState.Finished(Uri.EMPTY, "a.awen", ImportResult.Damaged) }
        says("a.awen could not be imported").assertIsFocused()
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi", fontScale = 1f)
    fun `on its side the last chapter can be scrolled clear of the panel`() {
        importing = ImportState.Finished(Uri.EMPTY, "a.awen", ImportResult.Damaged)
        show(book.copy(chapters = List(20) { chapter(it, ChapterState.UNHEARD) }))

        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(20)
        compose.onNode(hasScrollToIndexAction()).performTouchInput { swipeUp() }

        val row = compose.onNode(hasText("Chapter 19")).getUnclippedBoundsInRoot()
        val panel = says("a.awen could not be imported").getUnclippedBoundsInRoot()
        assertTrue("${row.bottom} and ${panel.top}", row.bottom + 16.dp <= panel.top)
    }

    @Test
    fun `the Import of a missing chapter is not broken in two`() {
        show()

        // The row and what says it are one node each, unmerged. The top bar has an Import of its own.
        val note = compose.onAllNodes(hasText("Import", substring = true) and !hasText("Import a book"), useUnmergedTree = true)
        val layout = note[note.fetchSemanticsNodes().lastIndex].layout()
        val text = layout.layoutInput.text.text
        val start = text.lastIndexOf("Import")

        assertEquals(layout.getLineForOffset(start), layout.getLineForOffset(start + "Import".length - 1))
    }

    @Test
    fun `with no room beside the cover, the title of a Book goes under it`() {
        show()

        val title = compose.onNode(hasText(book.title)).getUnclippedBoundsInRoot()

        assertEquals(16.dp.value, title.left.value, 1f)
    }

    private val several = book.copy(
        chapters = listOf(chapter(1, ChapterState.HEARD), chapter(2, ChapterState.CURRENT), chapter(3, ChapterState.UNHEARD), missing(4)),
        read = true,
        bytes = 6_000_000,
    )

    private fun press(text: String) = says(text).performSemanticsAction(SemanticsActions.OnClick)

    private fun row(chapter: Int) = compose.onNode(hasText("Chapter $chapter") and hasText("· Delete", substring = true))

    private fun SemanticsNodeInteraction.press() = performSemanticsAction(SemanticsActions.OnClick)

    private fun keyboard() = compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }

    private fun back() = compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }

    private fun button(name: String) = compose.onAllNodes(hasText(name) and hasClickAction())

    private fun told(words: String) = compose.onNode(hasContentDescription(words))

    private fun choose() {
        // At the end of the page, which can be out of sight.
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(shown.value.first { it.fingerprint == opened.value }.chapters.size + 1)
        press("Delete from this phone")
        follow()
    }

    /** The focus moves a moment after what was pressed. */
    private fun follow() {
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(TOLD_MS + 100)
        compose.waitForIdle()
    }

    @Test
    fun `the page turns into the choice of what to delete, each chapter with its size`() {
        show(several)

        choose()

        row(3).assert(hasText("1 min · 3.0 MB · Delete"))
        button("Import").assertCountEquals(0)
        compose.onAllNodes(hasText("· Import", substring = true)).assertCountEquals(0)
        compose.onNode(hasText("Chapter 4")).assert(hasText("Not on this phone")).assert(hasClickAction().not())
        says("All chapters").assert(hasText(book.title)).assert(hasText("6.0 MB")).assert(hasClickAction().not())
        button("Delete").assertCountEquals(1)
        compose.onAllNodes(hasText("Delete from this phone")).assertCountEquals(0)

        press("Done")
        compose.onNode(hasText("Delete from this phone")).assertExists()
        button("Import").assertCountEquals(1)
    }

    @Test
    fun `nothing offers to delete while an import runs, and its room stays`() {
        show(several)
        val at = compose.onNode(hasText("Delete from this phone")).getUnclippedBoundsInRoot()
        val end = compose.onNode(hasScrollToIndexAction()).fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue()

        importing = ImportState.Running("a.awen", 1, 2)
        compose.waitForIdle()

        compose.onAllNodes(hasText("Delete from this phone")).assertCountEquals(0)
        assertTrue("${at.height}", at.height >= 64.dp)
        val now = compose.onNode(hasScrollToIndexAction()).fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue()
        assertEquals(end, now)
    }

    @Test
    fun `nothing is deleted without a yes, and meanwhile the dock has no Delete of its own`() {
        show(several)
        choose()

        row(3).press()
        says("Delete “Chapter 3”?").assert(hasText("It frees 3.0 MB. You can import it again."))
        button("Delete").assertCountEquals(1)
        says("All chapters").assertExists()
        press("Keep")
        compose.onAllNodes(hasText("Delete “", substring = true)).assertCountEquals(0)
        assertEquals(emptyList<Deletion>(), deleted)

        row(3).press()
        button("Delete")[0].press()
        assertEquals("Chapter 3", deleted.single().chapter?.title)
        compose.onNode(hasText("Chapter 3")).assert(hasText("Not on this phone"))
        compose.onAllNodes(hasText("Delete “", substring = true)).assertCountEquals(0)
    }

    @Test
    fun `the question says that the place is kept and that the voice will stop, while that is so`() {
        show(several)
        choose()
        row(2).press()
        says("Delete “Chapter 2”?").assert(hasText("It frees 2.0 MB. You can import it again. Your place is kept."))

        sounding = "awen:a/2"
        says("Delete “Chapter 2”?").assert(hasText("Your place is kept. The voice will stop.", substring = true))
        // It can go on by itself to the next chapter meanwhile.
        sounding = "awen:a/3"
        compose.onAllNodes(hasText("The voice will stop.", substring = true)).assertCountEquals(0)
    }

    @Test
    fun `the whole Book is asked about by its edition, and for one not started no place is promised`() {
        show(several.copy(edition = 2))
        choose()
        says("All chapters · Edition 2").assertExists()
        button("Delete")[0].press()
        says("Delete “${book.title}”, Edition 2?").assert(hasText("It frees 6.0 MB. Your place is kept if you import it again."))

        compose.runOnIdle { shown.value = shown.value.map { it.copy(read = false, edition = null) } }
        says("Delete “${book.title}”?").assert(hasText("It frees 6.0 MB. You can import it again."))
    }

    @Test
    fun `the last chapter on the phone is asked about as the whole Book, and the empty Library shows after it`() {
        show(several.copy(chapters = listOf(missing(1), chapter(2, ChapterState.UNHEARD)), read = false))
        keyboard()
        choose()

        row(2).press()
        says("Delete “${book.title}”?").assertExists()
        button("Delete")[0].press()

        follow()
        says("No books yet").assertExists()
        says("Import a book").assertIsFocused()
        told("${book.title} was deleted from this phone.").assertExists()
    }

    @Test
    fun `Back closes the question, then the choice`() {
        show(several)
        choose()
        row(3).press()

        back()
        follow()
        compose.onAllNodes(hasText("Delete “", substring = true)).assertCountEquals(0)
        row(3).assertExists()
        back()
        follow()
        compose.onNode(hasText("Delete from this phone")).assertExists()
    }

    @Test
    fun `the focus opens on Keep and goes back to what asked`() {
        show(several)
        keyboard()
        choose()
        says("Done").assertIsFocused()

        row(3).press()
        follow()
        says("Keep").assertIsFocused()
        // Another question from behind the panel takes the focus too.
        row(1).performSemanticsAction(SemanticsActions.RequestFocus)
        row(1).press()
        follow()
        says("Keep").assertIsFocused()
        press("Keep")
        follow()
        row(1).assertIsFocused()

        button("Delete")[0].press()
        follow()
        says("Keep").assertIsFocused()
        back()
        follow()
        button("Delete")[0].assertIsFocused()
        back()
        follow()
        compose.onNode(hasText("Delete from this phone")).assertIsFocused()
    }

    @Test
    @Config(qualifiers = "w360dp-h640dp-xhdpi", fontScale = 1f)
    fun `after a chapter the focus goes to the next one that can be deleted, in sight, and it is told`() {
        show(several.copy(chapters = List(20) { if (it in 3..16) missing(it) else chapter(it, ChapterState.UNHEARD) }))
        keyboard()
        choose()

        for ((gone, next) in listOf(2 to 17, 19 to 18)) {
            compose.onNode(hasScrollToIndexAction()).performScrollToIndex(gone + 1)
            row(gone).press()
            button("Delete")[0].press()
            follow()

            row(next).assertIsFocused().assertIsDisplayed()
            told("Chapter $gone was deleted from this phone.").assertExists()
        }
        compose.mainClock.advanceTimeBy(6_000)
        compose.onAllNodes(hasContentDescription("was deleted", substring = true)).assertCountEquals(0)
    }

    @Test
    fun `after a Book the focus goes to the one that took its place`() {
        show(several)
        keyboard()
        val others = listOf("b", "c").map { several.copy(fingerprint = "1-$it", title = "Title $it") }
        compose.runOnIdle { shown.value = listOf(others[0], several, others[1]) }
        choose()
        button("Delete")[0].press()
        button("Delete")[0].press()
        follow()

        compose.onNode(hasText("Title c") and hasText("chapters here", substring = true)).assertIsFocused()
        assertEquals(null, deleted.single().chapter)
    }

    @Test
    fun `the Book waits for the chapter of the place once it is deleted, which is not the next one`() {
        show(several.copy(chapters = listOf(missing(1, ChapterState.HEARD), missing(2, ChapterState.CURRENT), chapter(3, ChapterState.UNHEARD)), edition = 1))

        compose.onNode(hasText("Chapter 1")).assert(hasText("Heard · Not on this phone · Import"))
        compose.onNode(hasText("Your chapter")).assert(hasText("Chapter 2")).assert(hasText("Not on this phone")).press()
        assertEquals(1, picks)
        press("Library")
        says("Your chapter is not on this phone · Edition 1").assert(hasText(book.title)).assert(hasText("Chapter 2"))
    }

    @Test
    fun `importing a deleted Book again says that its place was kept`() {
        importing = ImportState.Finished(Uri.EMPTY, "a.awen", ImportResult.Imported(several, added = 3, replaced = 0, newBook = true, twin = false))
        show(several)

        says("is in your Library").assert(hasText("You are still at your place.", substring = true))
    }

    @Test
    fun `what could not be deleted is told where it was asked, and can be tried again`() {
        show(several)
        keyboard()
        choose()
        row(3).press()
        canDelete = false
        button("Delete")[0].press()
        follow()

        says("Chapter 3 could not be deleted").assert(hasText("It is still on this phone."))
        button("Keep").assertCountEquals(0)
        says("Close").assertIsFocused()
        // The same words do not change when it fails again, so a screen reader is told apart.
        repeat(2) {
            press("Try again")
            compose.waitForIdle()
            told("Chapter 3 could not be deleted. It is still on this phone.").assertExists()
            compose.mainClock.advanceTimeBy(6_000)
            compose.onAllNodes(hasContentDescription("could not be deleted", substring = true)).assertCountEquals(0)
        }
        press("Close")
        follow()
        row(3).assertIsFocused()

        // Asked about again, it is a question again.
        row(3).press()
        says("Delete “Chapter 3”?").assertExists()
        button("Delete")[0].press()
        canDelete = true
        press("Try again")
        follow()
        told("Chapter 3 was deleted from this phone.").assertExists()
        compose.onAllNodes(hasText("could not be deleted", substring = true)).assertCountEquals(0)
    }

    private fun statusBarShown() = compose.runOnIdle { compose.activity.window.decorView.rootWindowInsets.isVisible(WindowInsets.Type.statusBars()) }

    @Test
    fun `the status bar is there with the phone upright`() {
        show()

        assertTrue(statusBarShown())
    }

    /** It would be over the page and over the dock at once, and no color of its icons can be seen on both. */
    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi", fontScale = 1f)
    fun `on its side there is no status bar`() {
        show()

        assertFalse(statusBarShown())
    }

    private fun SemanticsNodeInteraction.layout(): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        return layouts.single()
    }
}
