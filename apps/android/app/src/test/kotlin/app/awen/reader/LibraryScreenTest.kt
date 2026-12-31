package app.awen.reader

import android.content.ComponentName
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.ChapterState
import org.junit.Assert.assertEquals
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

/** The layout of the Library on a narrow phone with large text. */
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

    private fun show() = compose.setContent {
        LibraryScreen(listOf(book), book, null, LibraryActions({}, {}, { _, _ -> }, { _, _ -> }, {}, {}, {}, {}, {}))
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
