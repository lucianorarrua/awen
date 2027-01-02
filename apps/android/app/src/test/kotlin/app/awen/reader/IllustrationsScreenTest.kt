package app.awen.reader

import android.content.ComponentName
import android.graphics.Bitmap
import android.os.Looper
import android.view.accessibility.AccessibilityManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PixelMap
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasStateDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import androidx.core.graphics.set
import app.awen.core.After
import app.awen.core.Block
import app.awen.core.Cell
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.PaletteName
import app.awen.core.Row
import app.awen.core.Script
import app.awen.core.Sentence
import app.awen.core.SentenceImage
import app.awen.core.Word
import app.awen.core.WordTranslation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.rules.RuleChain
import org.junit.rules.TemporaryFolder
import org.junit.rules.TestRule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

/** What a chapter shows between its sentences and inside them. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class IllustrationsScreenTest {
    private val compose = createAndroidComposeRule<ComponentActivity>()
    private val activity = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
        }
    }

    @get:Rule
    val rules: TestRule = RuleChain.outerRule(activity).around(compose)

    @get:Rule
    val folder = TemporaryFolder()

    private val player = FakePlayer()
    private val restoration = StateRestorationTester(compose)
    private lateinit var input: InputModeManager
    private var shown: Reading? by mutableStateOf(null)
    private var version by mutableStateOf(0)

    /** Another chapter on the phone. */
    private var other: Reading? by mutableStateOf(null)

    /** Ink all over, so that where it is drawn can be told. */
    private fun draw(name: String, width: Int, height: Int, to: File = folder.root) {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(android.graphics.Color.BLACK)
        File(to, name).outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Before
    fun drawings() {
        draw("figure.png", 600, 300)
        draw("formula.png", 480, 96)
        draw("root.png", 96, 48)
    }

    private val figure = Block.Picture("figure.png", 600, 300, drawing = true, caption = "The pool", description = "A wide pool")
    private val formula = Block.Picture("formula.png", 480, 96, formula = true, drawing = true, pixelsPerEm = 48f)
    private val root = SentenceImage(8, "root.png", 96, 48, "the root of two", formula = true, drawing = true, pixelsPerEm = 48f)

    private fun sentence(number: Int, text: String = "Sentence $number.", vararg images: SentenceImage) = Sentence(
        at = number,
        text = text,
        startMs = number * 2_000L,
        endMs = number * 2_000L + 2_000,
        words = Regex("\\p{L}+").findAll(text).map { Word(it.range.first, it.range.last + 1) }.toList(),
        translation = "Oración $number.",
        wordTranslations = listOf(WordTranslation(listOf(0), "algo", "sʌm")),
        images = images.toList(),
    )

    private fun text(vararg sentences: Sentence) = Block.Text(sentences.toList())

    private fun reading(vararg blocks: Block) = Reading(
        "awen:a/0", "One", "1-a", "A Book", "en", null, 200_000, blocks.toList(), After.End, File("/0.opus"), "es", folder.root,
    )

    private fun show(vararg blocks: Block) {
        shown = reading(*blocks)
        restoration.setContent {
            input = LocalInputModeManager.current
            ReadingScreen(
                player,
                { id -> listOfNotNull(shown, other).find { it.id == id } },
                version,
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

    /** The images are opened on other threads. */
    private fun settle() = repeat(6) {
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(300)
        compose.waitForIdle()
        Thread.sleep(15)
    }

    private fun back() {
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        settle()
    }

    private fun bounds(says: String) = compose.onNode(hasText(says)).getUnclippedBoundsInRoot()

    private fun pixels(): PixelMap = compose.onRoot().captureToImage().toPixelMap()

    /** Two pixels for each dp. */
    private fun PixelMap.at(x: Dp, y: Dp) = this[(x.value * 2).toInt(), (y.value * 2).toInt()]

    private fun DpRect.middle() = (left + right) / 2 to (top + bottom) / 2

    private val light = paletteOf(PaletteName.OXBLOOD, dark = false)
    private val ink = light.ink
    private val ground = light.ground

    private fun near(a: Color, b: Color) = abs(a.red - b.red) + abs(a.green - b.green) + abs(a.blue - b.blue) < 0.03f

    private val enlarged = SemanticsMatcher("is enlarged") { "Enlarged" in it.config.getOrElse(SemanticsProperties.StateDescription) { "" } }

    private fun isEnlarged() = compose.onAllNodes(enlarged).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun `a figure is between the sentences, in the ink of the page, with its caption under it`() {
        show(text(sentence(0)), figure, text(sentence(1)))

        val before = bounds("Sentence 0.")
        val picture = bounds("A wide pool. The pool")
        val after = bounds("Sentence 1.")
        assertTrue(before.bottom <= picture.top && picture.bottom < after.top)
        // As wide as the page without its margins, with the room around it.
        assertEquals(328f, picture.width.value, 1f)
        assertEquals(164f + 12, picture.height.value, 1.5f)
        val screen = pixels()
        val (x, y) = picture.middle()
        assertTrue(near(ink, screen.at(x, y)))
        assertTrue(near(ground, screen.at(8.dp, y)))
        assertEquals("one element, caption and all", 1, compose.onAllNodes(hasText("The pool", substring = true)).fetchSemanticsNodes().size)
    }

    @Test
    fun `a formula is as tall as its em in the text, and says that it has no description`() {
        show(text(sentence(0)), formula, text(sentence(1)))

        val its = bounds("Formula, no description")
        // 96 pixels at 48 for each em of 20dp, or what the text is.
        val em = with(SettingsStore(InMemory()).current) { textSize }
        val screen = pixels()
        val (x, y) = its.middle()
        assertTrue(near(ink, screen.at(x, y)))
        assertTrue(near(ground, screen.at(x - (em * 5 + 4).dp, y)))
        assertTrue(near(ink, screen.at(x - (em * 5 - 4).dp, y)))
    }

    @Test
    fun `an image that cannot be opened says so where it would be`() {
        show(text(sentence(0)), figure.copy(image = "gone.png"), text(sentence(1)))

        // To the eye: a screen reader has its description.
        val its = bounds("A wide pool. The pool")
        assertEquals("its room stays", 176f, its.height.value, 2f)
        assertTrue("the words", inked(pixels(), its)!!.let { it.height < 20.dp && it.width > 150.dp })
    }

    private fun inked(screen: PixelMap, within: DpRect): DpRect? {
        val at = buildList {
            for (x in (within.left.value * 2).toInt() until (within.right.value * 2).toInt()) {
                for (y in (within.top.value * 2).toInt() until (within.bottom.value * 2).toInt()) if (near(ink, screen[x, y])) add(x to y)
            }
        }
        if (at.isEmpty()) return null
        return DpRect((at.minOf { it.first } / 2f).dp, (at.minOf { it.second } / 2f).dp, (at.maxOf { it.first } / 2f).dp, (at.maxOf { it.second } / 2f).dp)
    }

    @Test
    fun `an image inside a sentence is among its words, and its line is as tall as the others`() {
        val said = "This is , and it goes on for some lines of words that are long enough to fill three of them or more."
        show(text(sentence(0, said), sentence(1, said, root)))

        val its = bounds("This is the root of two, and it goes on for some lines of words that are long enough to fill three of them or more.")
        val plain = bounds(said)
        assertEquals(plain.height.value % 28f, its.height.value % 28f, 1f)
        // Solid ink as tall as one em somewhere in the first line.
        val screen = pixels()
        val columns = (0 until 720).filter { x ->
            (((its.top + 24.dp).value * 2).toInt()..((its.top + 36.dp).value * 2).toInt()).all { y -> near(ink, screen[x, y]) }
        }
        assertTrue("$columns", columns.size > 50)
    }

    @Test
    fun `raised and lowered characters do not make a line taller`() {
        val plain = sentence(0, "x2 is there and y2")
        show(text(plain, plain.copy(at = 1, scripts = listOf(Script(1, 2, "sup"), Script(17, 18, "sub")))))

        assertEquals(bounds("x2 is there and y2").height, bounds("x² is there and y₂").height)
    }

    @Test
    fun `on the block of the voice an image takes the ink of the voice`() {
        player.playing = true
        show(text(sentence(0, "This is  twice.", root.copy(offset = 8)), sentence(1)))

        val its = bounds("This is the root of two twice.")
        val screen = pixels()
        val y = ((its.top + 12.dp + 15.dp).value * 2).toInt()
        val lit = (0 until 720).count { near(light.voiceInk, screen[it, y]) }
        assertTrue("$lit", lit > 50)
    }

    @Test
    fun `a touch inside a sentence counts for the nearer of a word and an image`() {
        player.playing = true
        show(text(sentence(0, "This is , so.", root)), text(sentence(1)))
        val its = bounds("This is the root of two, so.")
        val screen = pixels()
        val y = ((its.top + 12.dp + 15.dp).value * 2).toInt()
        val solid = (0 until 720).filter { x -> (y - 12..y + 4).all { near(light.voiceInk, screen[x, it]) } }

        compose.onRoot().performTouchInput { click(Offset(solid.average().toFloat(), y.toFloat())) }
        settle()
        assertTrue(isEnlarged())
        assertFalse(player.playing)
        back()
        assertFalse(isEnlarged())
        assertTrue(player.playing)

        compose.onRoot().performTouchInput { click(Offset(55.dp.toPx(), y.toFloat())) }
        settle()
        assertFalse(isEnlarged())
        compose.onNode(hasText("This: algo")).assertIsDisplayed()
    }

    private fun enlarge(says: String = "A wide pool. The pool") {
        compose.onNode(hasText(says)).performTouchInput { click() }
        settle()
    }

    @Test
    fun `an image opens whole over the screen and the voice waits for it`() {
        player.playing = true
        show(text(sentence(0)), figure, text(sentence(1)))

        enlarge()

        assertTrue(isEnlarged())
        assertFalse(player.playing)
        // What is behind is there for nobody.
        compose.onNode(hasText("Sentence 0.")).assertDoesNotExist()
        compose.onNode(hasContentDescription("Play")).assertDoesNotExist()
        compose.onNode(hasText("Close")).performClick()
        settle()
        assertFalse(isEnlarged())
        assertTrue(player.playing)
    }

    @Test
    fun `a voice that was paused stays so, and one that starts from outside closes the image`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        enlarge()
        back()
        assertFalse(player.playing)

        enlarge()
        compose.runOnIdle { player.change { playing = true } }
        settle()

        assertFalse(isEnlarged())
        assertTrue(player.playing)
    }

    @Test
    fun `it is zoomed with two fingers or two touches, moved with one, and never past its edge`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        enlarge()
        val image = compose.onNode(hasText("A wide pool. The pool"))
        fun zoomed(times: String) = compose.onNode(hasStateDescription("Enlarged, $times")).assertExists()
        zoomed("1x")

        image.performTouchInput { doubleClick() }
        settle()
        zoomed("3x")
        // It is wider than the screen now, and its left edge cannot leave the left of it.
        image.performTouchInput { swipe(center, center + Offset(3_000f, 0f), 300) }
        settle()
        val middle = (bounds("A wide pool. The pool").middle()).second
        val screen = pixels()
        assertTrue(near(ink, screen.at(2.dp, middle)))
        assertTrue(near(ink, screen.at(357.dp, middle)))
        image.performTouchInput { doubleClick() }
        settle()
        zoomed("1x")
        assertTrue(near(ground, pixels().at(4.dp, middle)))

        image.performTouchInput { pinch(center - Offset(40f, 0f), center - Offset(90f, 0f), center + Offset(40f, 0f), center + Offset(90f, 0f)) }
        settle()
        compose.onNode(hasStateDescription("Enlarged, 1x")).assertDoesNotExist()
    }

    private fun act(name: String) {
        val action = compose.onNode(SemanticsMatcher("offers $name") { node ->
            node.config.getOrElse(SemanticsActions.CustomActions) { emptyList() }.any { it.label == name }
        }).fetchSemanticsNode().config[SemanticsActions.CustomActions].first { it.label == name }
        compose.runOnIdle { action.action() }
        settle()
    }

    private fun exploreByTouch() {
        val manager = RuntimeEnvironment.getApplication().getSystemService(AccessibilityManager::class.java)
        shadowOf(manager).setTouchExplorationEnabled(true)
    }

    @Test
    fun `a screen reader opens an image, zooms it, and goes back to where it was`() {
        exploreByTouch()
        show(text(sentence(0)), figure, text(sentence(1, "This is , so.", root)))
        val picture = compose.onNode(hasText("A wide pool. The pool"))
        assertEquals("Enlarge", picture.fetchSemanticsNode().config[SemanticsActions.OnClick].label)

        picture.performSemanticsAction(SemanticsActions.OnClick)
        settle()
        compose.onNode(hasStateDescription("Enlarged, 1x")).assertIsFocused()
        act("Zoom in")
        compose.onNode(hasStateDescription("Enlarged, 2x")).assertExists()
        act("Zoom out")
        compose.onNode(hasStateDescription("Enlarged, 1x")).assertExists()
        back()
        compose.onNode(hasText("A wide pool. The pool")).assertIsFocused()

        act("Enlarge image")
        compose.onNode(hasText("the root of two")).assertIsFocused()
        back()
        compose.onNode(hasText("This is the root of two, so.")).assertIsFocused()
    }

    @Test
    fun `with a keyboard the focus stays in the image, which moves and zooms`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }
        compose.onNode(hasText("A wide pool. The pool")).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        compose.onNode(hasText("A wide pool. The pool")).performKeyInput { pressKey(Key.Enter) }
        settle()
        val image = compose.onNode(hasStateDescription("Enlarged, 1x"))
        image.assertIsFocused()

        repeat(3) {
            compose.onRoot().performKeyInput { pressKey(Key.Tab) }
            settle()
            val focused = compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)).fetchSemanticsNodes()
            assertEquals(1, focused.size)
        }
        compose.onNode(hasText("Close")).assertIsFocused()
        compose.onNode(hasText("Close")).performKeyInput { pressKey(Key.Enter) }
        settle()
        compose.onNode(hasText("A wide pool. The pool")).assertIsFocused()
    }

    @Test
    fun `with a card open a touch on an image only closes it`() {
        player.playing = true
        show(text(sentence(0)), figure, text(sentence(1)))
        val its = bounds("Sentence 0.")
        compose.onRoot().performTouchInput { click(Offset(70.dp.toPx(), (its.top + 26.dp).toPx())) }
        settle()
        compose.onNode(hasText("Sentence: algo")).assertIsDisplayed()

        enlarge()

        compose.onNode(hasText("Sentence: algo")).assertDoesNotExist()
        assertFalse(isEnlarged())
        assertTrue(player.playing)
    }

    @Test
    fun `it stays after a rotation, and closes when an import changes its chapter`() {
        player.playing = true
        show(text(sentence(0)), figure, text(sentence(1)))
        enlarge()

        restoration.emulateSavedInstanceStateRestore()
        settle()
        assertTrue(isEnlarged())

        compose.runOnIdle {
            shown = reading(text(sentence(0)), text(sentence(1)))
            version++
        }
        settle()
        assertFalse(isEnlarged())
    }

    @Test
    fun `it closes when its chapter is taken off the phone`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        enlarge()

        compose.runOnIdle {
            shown = null
            version++
        }
        settle()

        assertFalse(isEnlarged())
    }

    @Test
    fun `an import that only moves the files keeps the page and opens the new ones`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        val other = folder.newFolder("other")
        draw("figure.png", 600, 300, other)
        folder.root.listFiles()!!.filter { it.isFile }.forEach { it.delete() }

        compose.runOnIdle {
            shown = shown!!.copy(folder = other)
            version++
        }
        settle()
        enlarge()

        val (x, y) = bounds("A wide pool. The pool").middle()
        assertTrue(near(ink, pixels().at(x, y)))
    }

    private val two = Chapter("awen:a/10", 10, "Two", 200_000, File("/10.opus"), ChapterState.UNHEARD, 0)

    /** Shows [first], and then has the voice go on to [second]. */
    private fun goOnTo(vararg second: Block, first: List<Block>, last: Int = 0) {
        player.position = 2_000L * last + 100
        show(*first.toTypedArray())
        compose.runOnIdle {
            shown = shown!!.copy(after = After.Here(two))
            other = reading(*second).copy(id = two.id, title = "Two")
            version++
        }
        settle()
        compose.runOnIdle {
            player.change {
                id = two.id
                position = 0
            }
        }
        settle()
    }

    @Test
    fun `an import moves the files of a chapter that was read before, too`() {
        goOnTo(text(sentence(10, "The second chapter.")), first = listOf(text(sentence(0)), figure))
        val moved = folder.newFolder("moved")
        draw("figure.png", 600, 300, moved)
        folder.root.listFiles()!!.filter { it.isFile }.forEach { it.delete() }

        compose.runOnIdle {
            shown = shown!!.copy(folder = moved)
            version++
        }
        settle()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("A wide pool. The pool"))
        settle()
        enlarge()

        val (x, y) = bounds("A wide pool. The pool").middle()
        assertTrue(near(ink, pixels().at(x, y)))
    }

    private val long = Array(30) { sentence(10 + it) }

    @Test
    fun `a chapter read before that an import changed leaves the page, which stays where it is`() {
        goOnTo(text(*long), first = listOf(text(sentence(0)), figure))
        player.position = 2_000L * 30 + 100
        settle()
        val before = bounds("Sentence 30.")

        compose.runOnIdle {
            shown = shown!!.copy(blocks = listOf(text(sentence(0, "Another one.")), figure))
            version++
        }
        settle()

        assertEquals(before.top.value, bounds("Sentence 30.").top.value, 1f)
        compose.onRoot().performTouchInput { click(Offset(70.dp.toPx(), (before.top + 26.dp).toPx())) }
        settle()
        compose.onNode(hasText("Sentence: algo")).assertIsDisplayed()
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(0)
        settle()
        compose.onNode(hasText("Two") and isHeading()).assertIsDisplayed()
        compose.onNode(hasText("Sentence 10.")).assertIsDisplayed()
    }

    private fun changeTheFirst() = compose.runOnIdle {
        shown = shown!!.copy(blocks = listOf(text(sentence(0, "Another one.")), figure))
        version++
    }

    @Test
    fun `with a card open the page stays where the reader took it when a chapter before leaves`() {
        goOnTo(text(*Array(60) { sentence(10 + it) }), first = listOf(text(sentence(0)), figure))
        val its = bounds("Sentence 10.")
        compose.onRoot().performTouchInput { click(Offset(70.dp.toPx(), (its.top + 26.dp).toPx())) }
        settle()
        compose.onNode(hasText("Sentence: algo")).assertExists()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Sentence 50."))
        settle()
        val before = bounds("Sentence 50.")

        changeTheFirst()
        settle()

        assertEquals(before.top.value, bounds("Sentence 50.").top.value, 1f)
        compose.onNode(hasText("Sentence: algo")).assertExists()
    }

    @Test
    fun `a chapter can leave the page while a translation of another opens`() {
        goOnTo(text(*long), first = listOf(text(*Array(60) { sentence(it) })))
        val translate = compose.onNode(hasText("Sentence 12.")).fetchSemanticsNode().config[SemanticsActions.CustomActions].first { it.label == "Translate" }
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { translate.action() }
        compose.mainClock.advanceTimeBy(64)

        compose.runOnUiThread {
            shown = shown!!.copy(blocks = listOf(figure))
            version++
        }
        repeat(20) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.mainClock.advanceTimeBy(32)
        }
        compose.mainClock.autoAdvance = true
        settle()

        compose.onNode(hasText("Oración 12.")).assertIsDisplayed()
    }

    @Test
    fun `a second touch on Repeat does not count the sentences of a chapter that left the page`() {
        goOnTo(text(*long), first = listOf(text(*Array(20) { sentence(it) })))
        player.position = 2_000L * 15 + 100
        settle()
        /** Less than the two seconds that the second touch has. */
        fun soon() = repeat(8) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.mainClock.advanceTimeBy(32)
        }
        val repeat = compose.onNode(hasContentDescription("Repeat") or hasText("Repeat")).fetchSemanticsNode().config[SemanticsActions.OnClick].action!!
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { repeat() }
        soon()
        assertEquals(30_000L, player.position)
        compose.runOnUiThread {
            shown = shown!!.copy(blocks = listOf(figure))
            version++
        }
        soon()
        val again = compose.onNode(hasContentDescription("Repeat") or hasText("Repeat") or hasText("Previous")).fetchSemanticsNode().config[SemanticsActions.OnClick].action!!
        compose.runOnUiThread { again() }
        soon()

        assertEquals("the sentence being spoken", 30_000L, player.position)
        compose.mainClock.autoAdvance = true
    }

    @Test
    fun `an image closes when its chapter leaves the page`() {
        player.playing = true
        goOnTo(text(*long), first = listOf(text(sentence(0)), figure))
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("A wide pool. The pool"))
        settle()
        enlarge()
        assertTrue(isEnlarged())

        compose.runOnIdle {
            shown = null
            version++
        }
        settle()

        assertFalse(isEnlarged())
        compose.onNode(hasText("Two") and isHeading()).assertIsDisplayed()
    }

    /** The voice goes from the last sentence of a chapter into one that starts with these, and then its text. */
    private fun goInto(vararg opening: Block): DpRect {
        player.playing = true
        goOnTo(*opening, text(*long), first = listOf(text(*Array(20) { sentence(it) })), last = 19)
        return bounds("Sentence 10.")
    }

    private fun assertInSight(its: DpRect) = assertTrue("$its", its.top > 60.dp && its.bottom < 640.dp)

    @Test
    fun `the first sentence of a chapter comes into view from behind a tall picture`() =
        assertInSight(goInto(figure.copy(width = 600, height = 900)))

    @Test
    fun `the first sentence of a chapter comes into view from behind a table`() =
        assertInSight(goInto(Block.Table(List(30) { cells("Depth", "$it inches") })))

    @Test
    fun `the first sentence of a chapter comes into view from behind several pictures`() =
        assertInSight(goInto(figure, figure, formula))

    @Test
    fun `a small picture that opens a chapter comes in with its title`() {
        assertInSight(goInto(figure.copy(width = 300, height = 60)))
        compose.onNode(hasText("Two") and isHeading()).assertIsDisplayed()
    }

    @Test
    fun `an image inside a word can be touched`() {
        show(text(sentence(0, "kilogram", root.copy(offset = 4))), text(sentence(1)))
        val its = bounds("kilo the root of two gram")
        val y = ((its.top + 12.dp + 15.dp).value * 2).toInt()
        val screen = pixels()
        val solid = (0 until 720).filter { x -> (y - 12..y + 4).all { near(ink, screen[x, it]) } }

        compose.onRoot().performTouchInput { click(Offset(solid.average().toFloat(), y.toFloat())) }
        settle()

        assertTrue(isEnlarged())
    }

    @Test
    fun `a screen reader says a caption and a formula in the language of the Book`() {
        val note = Block.Formula("x2 = 9", caption = "Squared")
        show(text(sentence(0)), note, Block.Table(listOf(cells("Mouse", "4 inches")), caption = "Depths"), text(sentence(1)))

        for (says in listOf("x2 = 9. Squared", "Depths")) {
            val its = compose.onNode(hasText(says)).fetchSemanticsNode().config[SemanticsProperties.Text].single()
            assertEquals(says, "en", its.spanStyles.single { it.start == 0 && it.end == says.length }.item.localeList!!.single().language)
        }
    }

    @Test
    fun `a screen reader hears that an image cannot be shown, and is not offered to zoom it`() {
        exploreByTouch()
        show(text(sentence(0)), figure.copy(image = "gone.png"), text(sentence(1)))
        val cannot = hasText("A wide pool. The pool") and hasStateDescription("This image cannot be shown")

        compose.onNode(cannot).performSemanticsAction(SemanticsActions.OnClick)
        settle()

        compose.onNode(hasText("Close")).assertExists()
        assertFalse(SemanticsActions.CustomActions in compose.onNode(cannot).fetchSemanticsNode().config)
    }

    @Test
    fun `the focus goes back once Android knows again of what was under the image`() {
        exploreByTouch()
        show(text(sentence(0)), figure, text(sentence(1, "This is , so.", root)))
        val picture = compose.onNode(hasText("A wide pool. The pool"))
        fun focused() = compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)).fetchSemanticsNodes().size
        picture.performSemanticsAction(SemanticsActions.OnClick)
        settle()

        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.mainClock.advanceTimeBy(100)
        assertFalse(isEnlarged())
        assertEquals(0, focused())
        compose.mainClock.autoAdvance = true
        settle()

        picture.assertIsFocused()
    }

    @Test
    fun `an image that was opened by touch leaves no focus behind`() {
        show(text(sentence(0, "This is , so.", root)), text(sentence(1)))
        val its = bounds("This is the root of two, so.")
        val y = ((its.top + 12.dp + 15.dp).value * 2).toInt()
        val screen = pixels()
        val solid = (0 until 720).filter { x -> (y - 12..y + 4).all { near(ink, screen[x, it]) } }
        compose.onRoot().performTouchInput { click(Offset(solid.average().toFloat(), y.toFloat())) }
        settle()
        assertTrue(isEnlarged())

        back()

        assertEquals(0, compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)).fetchSemanticsNodes().size)
    }

    @Test
    fun `back closes the image before the settings under it`() {
        exploreByTouch()
        show(text(sentence(0)), figure, text(sentence(1)))
        compose.onNode(hasContentDescription("Settings")).performSemanticsAction(SemanticsActions.OnClick)
        settle()
        compose.onNode(hasText("A wide pool. The pool")).performSemanticsAction(SemanticsActions.OnClick)
        settle()
        assertTrue(isEnlarged())

        back()

        assertFalse(isEnlarged())
        compose.onNode(hasText("Done")).assertExists()
    }

    @Test
    fun `steps asked for while it still zooms add up`() {
        show(text(sentence(0)), figure, text(sentence(1)))
        enlarge()
        val action = compose.onNode(hasStateDescription("Enlarged, 1x")).fetchSemanticsNode().config[SemanticsActions.CustomActions].first { it.label == "Zoom in" }
        compose.runOnIdle { repeat(2) { action.action() } }
        settle()
        compose.onNode(hasStateDescription("Enlarged, 4x")).assertExists()
    }

    private fun cells(vararg texts: String, header: Boolean = false) = Row(texts.map { Cell(it, header = header) })

    @Test
    fun `a table that fits is as it is, and a wide one moves sideways whole`() {
        val narrow = Block.Table(listOf(cells("Who", "Depth", header = true), cells("Mouse", "4 inches")), caption = "Depths")
        val columns = (1..10).map { "Column $it" }.toTypedArray()
        val wide = Block.Table(listOf(cells(*columns, header = true), cells(*Array(10) { "value $it" }), cells(*Array(10) { "other $it" })))
        show(text(sentence(0)), narrow, wide, text(sentence(1)))

        compose.onNode(hasText("Who, Depth")).assertIsDisplayed()
        compose.onNode(hasText("Who: Mouse, Depth: 4 inches")).assertIsDisplayed()
        compose.onNode(hasText("Depths")).assertIsDisplayed()
        val row = compose.onNode(hasText("Column 1: value 0", substring = true))
        fun line(says: String) = bounds(says).let { its -> DpRect(0.dp, its.top + 4.dp, 360.dp, its.bottom - 4.dp) }
        fun look(says: String): List<Int> = pixels().let { screen ->
            val its = line(says)
            val y = its.bottom - 14.dp
            (0 until 720).filter { near(ink, screen[it, (y.value * 2).toInt()]) }
        }
        val first = compose.onNode(hasText("Column 1, Column 2", substring = true)).fetchSemanticsNode().config[SemanticsProperties.Text].single().text
        val second = compose.onNode(hasText("other 0", substring = true)).fetchSemanticsNode().config[SemanticsProperties.Text].single().text
        val before = look(first) to look(second)

        row.performTouchInput { swipe(center, center - Offset(200f, 0f), 400) }
        settle()

        val after = look(first) to look(second)
        assertTrue("the heading moved", before.first != after.first)
        assertTrue("the other row moved", before.second != after.second)
    }

    @Test
    fun `a sideways drag in a table does not stop the page from following`() {
        player.playing = true
        val columns = (1..10).map { "Column $it" }.toTypedArray()
        show(text(sentence(0)), Block.Table(listOf(cells(*columns, header = true), cells(*Array(10) { "value $it" }))), text(*Array(40) { sentence(it + 1) }))

        compose.onNode(hasText("Column 1, Column 2", substring = true)).performTouchInput { swipe(center, center - Offset(200f, 0f), 300) }
        settle()
        player.position = 2_000L * 25 + 100
        settle()

        compose.onNode(hasText("Sentence 25.")).assertIsDisplayed()
        compose.onNode(hasText("Back to the voice")).assertDoesNotExist()
    }

    @Test
    fun `the formula after a sentence comes into view with it`() {
        player.playing = true
        val many = Array(30) { sentence(it) }
        show(text(*many), formula, text(sentence(30), sentence(31)))

        player.position = 2_000L * 29 + 100
        settle()

        val its = compose.onNode(hasText("Formula, no description"))
        its.assertIsDisplayed()
        assertTrue("${its.getUnclippedBoundsInRoot()}", its.getUnclippedBoundsInRoot().bottom < 640.dp)
    }

    @Test
    fun `a screen reader hears raised digits as such`() {
        val note = Block.Formula("x2 = 9", listOf(Script(1, 2, "sup")), caption = "Squared")
        show(text(sentence(0, "In 103 feet.").copy(scripts = listOf(Script(5, 6, "sup")))), note, text(sentence(1)))

        compose.onNode(hasText("In 10³ feet.")).assertIsDisplayed()
        compose.onNode(hasText("x² = 9. Squared")).assertIsDisplayed()
    }

    @Test
    fun `hundreds of pictures are not laid out at once`() {
        show(text(sentence(0)), *Array(300) { figure.copy(caption = "Picture $it", description = null) }, text(sentence(1)))

        assertTrue(compose.onAllNodes(hasText("Picture", substring = true)).fetchSemanticsNodes().size < 10)
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(250)
        settle()
        compose.onNode(hasText("Picture 249")).assertExists()
    }
}
