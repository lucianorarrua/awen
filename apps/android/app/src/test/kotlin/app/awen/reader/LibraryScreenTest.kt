package app.awen.reader

import android.content.ComponentName
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.ImportResult
import app.awen.core.Settings
import java.io.File
import org.junit.Assert.assertEquals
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

    private val missing = Chapter("awen:a/1", 1, "A Caucus-Race and a Long Tale", null, null, ChapterState.MISSING, 0)
    private val book =
        Book("1-a", "Alice’s Adventures in Wonderland", listOf("Lewis Carroll"), "en", null, null, listOf(missing), 0, false)

    private var picks = 0
    private var cancels = 0
    private var settings by mutableStateOf(Settings())
    private var importing by mutableStateOf<ImportState?>(null)
    private lateinit var input: InputModeManager

    private fun show(book: Book = this.book, onBook: Boolean = true) = compose.setContent {
        input = LocalInputModeManager.current
        val actions = LibraryActions({}, {}, { _, _ -> }, { _, _ -> }, { picks++ }, { cancels++ }, { importing = null }, {}, {})
        LibraryScreen(listOf(book), book.takeIf { onBook }, importing, settings, actions)
    }

    private fun chapter(start: Int, state: ChapterState) = Chapter(
        "awen:a/$start", start, "Chapter $start",
        60_000L.takeIf { state != ChapterState.MISSING }, File("$start.opus").takeIf { state != ChapterState.MISSING }, state, 0,
    )

    private val waiting =
        book.copy(chapters = listOf(chapter(1, ChapterState.HEARD), chapter(2, ChapterState.MISSING), chapter(3, ChapterState.UNHEARD)), read = true)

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

    private fun SemanticsNodeInteraction.layout(): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        return layouts.single()
    }
}
