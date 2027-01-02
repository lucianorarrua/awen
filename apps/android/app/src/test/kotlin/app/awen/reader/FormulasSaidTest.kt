package app.awen.reader

import android.content.ComponentName
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.ComposeUiTestConfig
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import app.awen.core.After
import app.awen.core.Block
import app.awen.core.Cell
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.Row
import app.awen.core.Sentence
import app.awen.core.Word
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

/** The page while the voice reads the formulas that are between paragraphs, which count as part of a sentence beside them. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class FormulasSaidTest {
    /** Zero is a phone with animations removed. */
    private val motion = object : MotionDurationScale {
        override var scaleFactor by mutableFloatStateOf(1f)
    }
    private val compose = createAndroidComposeRule<ComponentActivity>(ComposeUiTestConfig(effectContext = motion))
    private val activity = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
        }
    }

    @get:Rule
    val rules: TestRule = RuleChain.outerRule(activity).around(compose)

    private val player = FakePlayer()
    private var other: Reading? = null

    private fun formula(name: String, height: Int = 480) = Block.Picture("$name.png", 480, height, name, formula = true, drawing = true, pixelsPerEm = 48f)
    private val figure = Block.Picture("figure.png", 600, 900, "a pool")

    /** Its words take the first [spokenMs] of its time, evenly. */
    private fun sentence(at: Int, text: String, startMs: Long, endMs: Long, spokenMs: Long = endMs - startMs, silentMs: Long = 0): Sentence {
        val words = Regex("[\\p{L}\\d]+").findAll(text).toList()
        val each = (spokenMs - silentMs) / words.size
        return Sentence(at, text, startMs, endMs, words.mapIndexed { i, it ->
            val from = startMs + silentMs + i * each
            Word(it.range.first, it.range.last + 1, from, if (i == words.lastIndex) startMs + spokenMs else from + each)
        })
    }

    private fun short(number: Int, startMs: Long) = sentence(number, "Sentence $number.", startMs, startMs + 2_000)

    /** Twenty short sentences, of two seconds each. */
    private val before = Block.Text(List(20) { short(it, it * 2_000L) })
    private val long = "These words go on and on. ".repeat(60).trim()

    /** It is said from 40 s to 60 s, and its formulas until [endMs]. */
    private fun tall(endMs: Long = 65_000) = Block.Text(listOf(sentence(100, long, 40_000, endMs, 20_000)))
    private fun next(startMs: Long = 65_000) = Block.Text(List(20) { short(200 + it, startMs + it * 2_000L) })

    private fun reading(vararg blocks: Block, id: String = "awen:a/0", after: After = After.End) =
        Reading(id, "One", "1-a", "A Book", "en", null, 200_000, blocks.toList(), after, File("/0.opus"), "es", File("/"))

    private fun show(reading: Reading) {
        player.playing = true
        compose.setContent {
            ReadingScreen(
                player,
                { id -> listOfNotNull(reading, other).find { it.id == id } },
                0,
                {},
                {},
                Saving(emptySet(), { error("nothing is saved") }, {}),
                SettingsStore(InMemory()),
                Sleep(InMemory()),
                { FakePlayer() },
            )
        }
        settle()
    }

    private fun settle() = repeat(6) {
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(300)
        compose.waitForIdle()
    }

    private fun at(ms: Long) {
        player.change { position = ms }
        settle()
    }

    /** The last line of the long sentence is low on the page, as when the voice has gone through it. */
    private fun toTheLastLine() {
        at(50_000)
        at(56_600)
        at(59_900)
    }

    /** Where the page is free of the dock and of the edge. */
    private val sight = 48.dp..640.dp

    private fun node(says: String) = compose.onAllNodes(hasText(says)).fetchSemanticsNodes().singleOrNull()

    private fun inSight(says: String, within: ClosedRange<Dp> = sight): Boolean {
        if (node(says) == null) return false
        val its = compose.onNode(hasText(says)).getUnclippedBoundsInRoot()
        return its.top >= within.start && its.bottom <= within.endInclusive
    }

    private fun top(says: String) = compose.onNode(hasText(says)).getUnclippedBoundsInRoot().top.value

    @Test
    fun `after a sentence that does not fit, the page goes to its formula once the voice is past the words`() {
        show(reading(before, tall(), formula("x squared"), next()))

        toTheLastLine()
        assertFalse(inSight("x squared"))
        at(60_100)
        assertTrue(inSight("x squared"))
    }

    @Test
    fun `it goes past a figure and a table that are between them`() {
        val table = Block.Table(List(4) { Row(listOf(Cell("row $it"))) })
        show(reading(before, Block.Text(listOf(sentence(100, "See this.", 40_000, 65_000, 1_000))), figure, table, figure, formula("x squared"), next()))

        at(40_500)
        assertTrue(inSight("See this."))
        assertFalse(inSight("x squared"))
        at(41_100)
        assertTrue(inSight("x squared"))
    }

    @Test
    fun `of several formulas it shows those that fit, from the first on`() {
        val many = List(4) { formula("formula $it") }
        show(reading(before, tall(), *many.toTypedArray(), next()))

        at(60_100)
        assertTrue(inSight("formula 0"))
        assertTrue(inSight("formula 1"))
        assertFalse(inSight("formula 3"))
    }

    @Test
    fun `with a jump into that time they are there too`() {
        val many = List(4) { formula("formula $it") }
        show(reading(before, tall(), *many.toTypedArray(), next()))

        at(62_000)

        assertTrue(inSight("formula 0"))
        assertTrue(inSight("formula 1"))
    }

    @Test
    fun `a few tenths of silence do not move the page`() {
        show(reading(before, tall(endMs = 60_500), formula("x squared"), next(60_500)))
        at(59_700)
        player.playing = false
        at(59_950)
        val there = top(long)

        at(60_100)

        assertEquals(there, top(long), 1f)
    }

    @Test
    fun `when all of it is in sight the page rests`() {
        show(reading(before, Block.Text(listOf(sentence(100, "See this.", 40_000, 65_000, 1_000))), formula("x squared"), next()))
        at(40_500)
        val there = top("See this.")
        assertTrue(inSight("x squared"))

        at(41_100)

        assertEquals(there, top("See this."), 1f)
    }

    @Test
    fun `the page does not leave a formula before it was said`() {
        val after = Block.Text(listOf(sentence(200, long + " End.", 62_000, 90_000)))
        player.speed = 1.5f
        show(reading(before, tall(endMs = 62_000), formula("x squared"), figure, after))
        at(60_100)
        assertTrue(inSight("x squared"))

        at(61_900)
        assertTrue(inSight("x squared"))
        at(62_100)
        assertFalse(inSight("x squared"))
    }

    @Test
    fun `Repeat goes back to the words`() {
        show(reading(before, tall(), formula("x squared"), next()))
        at(60_100)
        assertTrue(inSight("x squared"))

        compose.onNode(hasContentDescription("Repeat") or hasText("Repeat")).performSemanticsAction(SemanticsActions.OnClick)
        settle()

        assertEquals(40_000L, player.position)
        assertTrue("${top(long)}", top(long) in 48f..300f)
    }

    @Test
    fun `with animations removed it is there at once`() {
        motion.scaleFactor = 0f
        show(reading(before, tall(), formula("x squared"), next()))
        toTheLastLine()
        assertFalse(inSight("x squared"))

        at(60_100)

        assertTrue(inSight("x squared"))
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side too`() {
        show(reading(before, tall(), formula("x squared"), next()))
        toTheLastLine()
        assertFalse(inSight("x squared", 0.dp..360.dp))

        at(60_100)

        assertTrue(inSight("x squared", 24.dp..340.dp))
    }

    @Test
    fun `scrolled away from it, the way back to the voice leads to the formula`() {
        show(reading(before, tall(), formula("x squared"), next()))
        at(60_100)
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy)).performSemanticsAction(SemanticsActions.ScrollBy) { scroll -> scroll(0f, -4_000f) }
        settle()
        assertFalse(inSight("x squared"))

        compose.onNode(hasText("Back to the voice")).performSemanticsAction(SemanticsActions.OnClick)
        settle()

        assertTrue(inSight("x squared"))
        compose.onNode(hasText("Back to the voice")).assertDoesNotExist()
    }

    @Test
    fun `a chapter that opens with formulas shows them while they are said, and then its first sentence`() {
        val second = Block.Text(listOf(sentence(900, long, 0, 25_000, 25_000, silentMs = 5_000)))
        other = reading(formula("x squared"), figure, second, id = "awen:a/900").copy(title = "Two")
        show(reading(before, after = After.Here(Chapter("awen:a/900", 900, "Two", 80_000, File("/1.opus"), ChapterState.UNHEARD, 0))))

        player.change { id = "awen:a/900"; position = 1_000 }
        settle()
        assertTrue(inSight("x squared"))

        at(6_000)
        assertFalse(inSight("x squared"))
        assertTrue("${top(long)}", top(long) in 48f..300f)
    }
}
