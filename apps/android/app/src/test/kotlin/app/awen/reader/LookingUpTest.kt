package app.awen.reader

import android.content.ComponentName
import android.os.Looper
import android.text.StaticLayout
import android.text.TextPaint
import android.view.accessibility.AccessibilityManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.ComposeUiTestConfig
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import app.awen.core.After
import app.awen.core.Block
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.SavedWordId
import app.awen.core.Sentence
import app.awen.core.SleepUntil
import app.awen.core.Span
import app.awen.core.Toggled
import app.awen.core.Word
import app.awen.core.WordTranslation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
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
import java.io.File
import java.time.Duration
import kotlin.math.ceil

/** Looking up a word or a sentence on the reading screen. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class LookingUpTest {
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

    /** The one that says a word again. */
    private val wordPlayer = FakePlayer()
    private var left = false

    /** What is saved on the phone, which a full disk does not change. */
    private val kept = mutableListOf<SavedWordId>()
    private var diskFull = false

    /** What waits to be written, in order. */
    private val writing = ArrayDeque<Runnable>()
    private val saving by lazy {
        Saving(kept.toSet(), { word ->
            val saved = word.id in kept
            when {
                diskFull -> if (saved) Toggled.NOT_TAKEN_BACK else Toggled.NOT_SAVED
                saved -> Toggled.TAKEN_BACK.also { kept -= word.id }
                else -> Toggled.SAVED.also { kept += word.id }
            }
        }, writing::add)
    }

    private fun write() {
        while (writing.isNotEmpty()) writing.removeFirst().run()
        settle()
    }

    /** "He gave it up 3." for each, 2 seconds long, with "gave … up" as an expression and nothing for "it". */
    private fun sentences(count: Int) = (0 until count).map { i ->
        val at = i * 2_000L
        val spans = listOf(0 to 2, 3 to 7, 8 to 10, 11 to 13)
        Sentence(
            at = i * 20,
            text = "He gave it up $i.",
            startMs = at,
            endMs = at + 2_000,
            words = spans.mapIndexed { w, (from, to) -> Word(from, to, at + w * 400, at + w * 400 + 300) },
            translation = "Se dio por vencido $i.",
            wordTranslations = listOf(WordTranslation(listOf(0), "él", "hi"), WordTranslation(listOf(1, 3), "se dio por vencido", "ɡeɪv ʌp")),
        )
    }

    private fun reading(sentences: List<Sentence>) =
        Reading("awen:a/0", "One", "1-a", "A Book", "en", null, sentences.size * 2_000L, listOf(Block.Text(sentences)), After.End, File("/0.opus"), "es", File(""))

    private var shown by mutableStateOf(reading(sentences(40)))

    /** Chapters beside the one shown. */
    private var others = emptyList<Reading>()
    private val restoration = StateRestorationTester(compose)
    private val sleep = Sleep(InMemory())

    private lateinit var input: InputModeManager

    private val settings = SettingsStore(InMemory())

    /** With the size of the phone at its largest, and that of the app at [size]. Both make up to 48dp together. */
    private fun largest(size: Int) {
        RuntimeEnvironment.setFontScale(2f)
        settings.change { withTextSize(size) }
    }

    private fun show(reading: Reading = shown) {
        shown = reading
        restoration.setContent {
            input = LocalInputModeManager.current
            ReadingScreen(
                player,
                { id -> (others + shown).find { it.id == id } },
                shown,
                { left = true },
                { left = true },
                saving,
                settings,
                sleep,
                { wordPlayer },
            )
        }
        settle()
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(1_500)
        compose.waitForIdle()
    }

    private fun sentence(number: Int) = compose.onNode(hasText("He gave it up $number."))

    private fun translation(number: Int) = compose.onNode(hasText("Se dio por vencido $number."))

    /** What the card says, which is one element. */
    private fun card(says: String) = compose.onNode(hasText(says))

    private fun cards() = compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion))
        .fetchSemanticsNodes().map { it.config[SemanticsProperties.Text].single().text }

    /** Touches a place of a sentence, in dp from the left of the screen and the top of its words. */
    private fun touch(number: Int, x: Int, y: Int = 26) {
        sentence(number).performTouchInput { click(Offset(x.dp.toPx(), y.dp.toPx())) }
        settle()
    }

    // In the first line, from the left: "He", "gave", "it", "up".
    private val he = 72
    private val gave = 105
    private val it = 139
    private val up = 160

    private fun rightMargin(number: Int) {
        sentence(number).performTouchInput { click(centerRight.copy(x = width - 4f)) }
        settle()
    }

    private fun back() {
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        settle()
    }

    private val expression = "gave … up: se dio por vencido"

    @Test
    fun `a word stops the voice and opens its card, and touching elsewhere closes it and goes on`() {
        player.playing = true
        show()

        touch(1, he)

        card("He: él").assertIsDisplayed()
        assertFalse(player.playing)
        // Above the first sentence there is only the title.
        compose.onRoot().performTouchInput { click(Offset(180.dp.toPx(), 40.dp.toPx())) }
        settle()
        assertEquals(emptyList<String>(), cards())
        assertTrue(player.playing)
    }

    @Test
    fun `closing a card keeps what is told of a timer that ended, although the voice goes on`() {
        sleep.set(SleepUntil.Minutes(10), null)
        sleep.end()
        player.playing = true
        show()
        touch(1, he)

        touch(1, he)
        assertTrue(player.playing)
        // As the service does when the voice starts.
        sleep.started()

        assertNotNull(sleep.ended)
    }

    @Test
    fun `any word of an expression opens all of it, and the same one closes it`() {
        show()

        touch(1, gave)
        card(expression).assertIsDisplayed()
        touch(1, he)
        card("He: él").assertIsDisplayed()
        touch(1, up)
        card(expression).assertIsDisplayed()
        touch(1, gave)

        assertEquals(emptyList<String>(), cards())
        // It was paused, so it stays so.
        assertFalse(player.playing)
    }

    @Test
    fun `a touch beside a word counts for it, unless there is a card to close`() {
        show()

        touch(1, 220)
        assertEquals(emptyList<String>(), cards())
        // Above the letters.
        touch(1, he, y = 4)
        card("He: él").assertIsDisplayed()
        touch(1, he, y = 4)
        assertEquals(emptyList<String>(), cards())
    }

    @Test
    fun `a pronunciation is not split between two lines`() {
        val paint = TextPaint().apply { textSize = 40f }
        for (sound in listOf("ˈkjʊəriəsər ənd ˈkjʊəriəsə", "ˌʌndəˈstænd", "wɪˈðaʊt")) {
            val written = betweenSlashes(sound)
            val text = "Curiouser and curiouser  $written"
            val from = text.indexOf('/')
            val narrowest = ceil(paint.measureText(written)).toInt() + 1
            for (width in narrowest..narrowest + 600 step 20) {
                val lines = StaticLayout.Builder.obtain(text, 0, text.length, paint, width).build()
                assertEquals("$sound in $width", lines.getLineForOffset(from), lines.getLineForOffset(text.length - 1))
            }
        }
    }

    @Test
    fun `a word with no meaning of its own says so, and leads to its sentence without the voice going on`() {
        player.playing = true
        show()

        touch(1, it)
        card("it: No meaning of its own here").assertIsDisplayed()
        compose.onNode(hasContentDescription("Translate the sentence")).performClick()
        settle()

        translation(1).assertIsDisplayed()
        assertEquals(emptyList<String>(), cards())
        assertFalse(player.playing)
        rightMargin(1)
        translation(1).assertDoesNotExist()
        assertTrue(player.playing)
    }

    @Test
    fun `words that were not translated say so, and one with nothing to offer does not respond`() {
        val plain = sentences(4).map { it.copy(wordTranslations = null) }
        val silent = plain[2].copy(words = plain[2].words.map { it.copy(startMs = null, endMs = null) })
        player.playing = true
        show(reading(listOf(plain[0], plain[1], silent, silent.copy(at = 60, text = plain[3].text, startMs = 6_000, translation = null))))

        touch(3, he)
        assertEquals(emptyList<String>(), cards())
        assertTrue(player.playing)
        touch(2, he)
        card("He: This word is not translated").assertIsDisplayed()
        compose.onNode(hasContentDescription("Hear: He")).assertDoesNotExist()
        compose.onNode(hasContentDescription("Translate the sentence")).assertIsDisplayed()
        touch(1, he)
        compose.onNode(hasContentDescription("Hear: He")).assertIsDisplayed()
    }

    @Test
    fun `a word is heard where the Narrator says it, and the place of the voice stays`() {
        player.position = 700
        show()
        touch(1, gave)

        compose.onNode(hasContentDescription("Hear: gave … up")).performClick()
        settle()

        val piece = wordPlayer.item!!.clippingConfiguration
        assertEquals(2_400L to 3_500L, piece.startPositionMs to piece.endPositionMs)
        assertEquals("/0.opus", wordPlayer.item!!.localConfiguration!!.uri.path)
        assertTrue(wordPlayer.playing)
        assertEquals(1f, wordPlayer.speed)
        assertEquals(700L, player.position)
        assertFalse(player.playing)
        back()
        assertFalse(wordPlayer.playing)
    }

    @Test
    fun `a word is heard at the speed of the voice`() {
        player.speed = 0.5f
        show()
        touch(1, gave)

        compose.onNode(hasContentDescription("Hear: gave … up")).performClick()
        settle()

        assertEquals(0.5f, wordPlayer.speed)
    }

    @Test
    fun `the right margin shows and hides the translation, one at a time`() {
        player.playing = true
        show()

        rightMargin(2)
        translation(2).assertIsDisplayed()
        assertFalse(player.playing)
        val top = sentence(4).getUnclippedBoundsInRoot().top
        rightMargin(4)
        translation(2).assertDoesNotExist()
        translation(4).assertIsDisplayed()
        // The one above closed, and the page has nowhere to go up to: it only stays where it can.
        assertTrue(sentence(4).getUnclippedBoundsInRoot().top <= top)
        rightMargin(4)
        translation(4).assertDoesNotExist()

        assertTrue(player.playing)
    }

    @Test
    fun `the sentence that is touched stays where it is while another closes above it`() {
        player.position = 40_000
        show()
        rightMargin(20)
        val top = sentence(22).getUnclippedBoundsInRoot().top.value

        compose.mainClock.autoAdvance = false
        sentence(22).performTouchInput { click(centerRight.copy(x = width - 4f)) }
        repeat(20) {
            compose.mainClock.advanceTimeByFrame()
            assertEquals(top, sentence(22).getUnclippedBoundsInRoot().top.value, 0.6f)
        }
        compose.mainClock.autoAdvance = true
    }

    @Test
    fun `without a translation the right margin is part of the page`() {
        show(reading(sentences(6).map { if (it.at == 40) it.copy(translation = null) else it }))
        touch(1, he)

        rightMargin(2)

        assertEquals(emptyList<String>(), cards())
        compose.onAllNodes(hasText("Se dio por vencido", substring = true)).fetchSemanticsNodes().let { assertTrue(it.isEmpty()) }
    }

    @Test
    fun `with a card open a margin whose icon is out of sight only closes it`() {
        player.playing = true
        show()

        touch(1, he)
        rightMargin(3)
        assertEquals(emptyList<String>(), cards())
        translation(3).assertDoesNotExist()
        assertTrue(player.playing)

        touch(1, he)
        sentence(3).performTouchInput { click(centerLeft.copy(x = 2f)) }
        settle()
        assertTrue(player.playing)
        assertEquals(0L, player.position)

        // The spoken sentence shows its icons, so its margin does what it says.
        touch(1, he)
        rightMargin(0)
        translation(0).assertIsDisplayed()
    }

    @Test
    fun `looking something up does not bring the top bar, which a pause does`() {
        player.playing = true
        show()
        val bar = hasContentDescription("Library")

        touch(1, he)
        compose.onNode(bar).assertDoesNotExist()
        rightMargin(0)
        compose.onNode(bar).assertDoesNotExist()
        back()

        compose.onNode(hasContentDescription("Pause")).performClick()
        settle()
        touch(1, he)
        compose.onNode(bar).assertIsDisplayed()
    }

    @Test
    fun `Back closes the card, then the translation`() {
        player.playing = true
        show()
        rightMargin(1)
        touch(1, he)

        back()
        assertEquals(emptyList<String>(), cards())
        translation(1).assertIsDisplayed()
        assertFalse(player.playing)
        back()

        translation(1).assertDoesNotExist()
        assertTrue(player.playing)
    }

    @Test
    fun `a voice started from outside closes what is open, and it is not started again`() {
        player.playing = true
        show()
        rightMargin(1)
        touch(1, he)

        player.change { playing = true }
        settle()
        assertEquals(emptyList<String>(), cards())
        translation(1).assertDoesNotExist()

        player.change { playing = false }
        settle()
        touch(1, he)
        back()
        assertFalse(player.playing)
    }

    @Test
    fun `play and a jump close the card and speak`() {
        show()
        touch(1, he)
        compose.onNode(hasContentDescription("Play")).performClick()
        settle()
        assertEquals(emptyList<String>(), cards())
        assertTrue(player.playing)

        rightMargin(1)
        compose.onNode(hasText("Repeat")).performClick()
        settle()
        translation(1).assertDoesNotExist()
        assertTrue(player.playing)
    }

    @Test
    fun `the time of the way back does not run under a card`() {
        show()
        val way = hasText("Back to where you were")
        sentence(4).performTouchInput { click(centerLeft.copy(x = 2f)) }
        settle()
        compose.onNode(way).assertIsDisplayed()

        touch(4, he)
        compose.onNode(way).assertDoesNotExist()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(30))
        settle()
        back()

        compose.onNode(way).assertIsDisplayed()
    }

    private fun cardTop() = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion)).getUnclippedBoundsInRoot().top

    @Test
    fun `the bar of a ruled card ends in two lines that can be told from it`() {
        show()
        touch(1, he)

        val words = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion)).getUnclippedBoundsInRoot()
        val screen = compose.onRoot().captureToImage().toPixelMap()
        val y = ((words.top + words.bottom).value).toInt()
        val lit = Color(0xFFF2B9A4)
        val dock = Color(0xFF5A1F2B)
        // Two pixels for each dp.
        fun fromTheEnd(pixels: Int) = screen[(words.right.value * 2).toInt() - pixels, y]
        assertEquals(lit, fromTheEnd(2))
        assertEquals(dock, fromTheEnd(5))
        assertEquals(lit, fromTheEnd(9))
    }

    @Test
    fun `the page moves up when the card would cover the word`() {
        show()
        // The last one that can be touched over the dock.
        val last = (1..20).last { compose.onAllNodes(hasText("He gave it up $it.")).fetchSemanticsNodes().isNotEmpty() && sentence(it).getUnclippedBoundsInRoot().bottom < 690.dp }

        touch(last, he)

        assertTrue(sentence(last).getUnclippedBoundsInRoot().bottom <= cardTop())
    }

    @Test
    fun `the page rests when the card closes and what is spoken is in view`() {
        show()
        // Low on the page, where a card would leave it less room than it needs.
        val low = (1..20).last { compose.onAllNodes(hasText("He gave it up $it.")).fetchSemanticsNodes().isNotEmpty() && sentence(it).getUnclippedBoundsInRoot().bottom < 585.dp }
        val top = sentence(low).getUnclippedBoundsInRoot().top
        player.change {
            position = low * 2_000L
            playing = true
        }
        settle()
        assertEquals(top, sentence(low).getUnclippedBoundsInRoot().top)

        touch(low, he)
        card("He: él").assertIsDisplayed()
        // It may have moved up for the card.
        val open = sentence(low).getUnclippedBoundsInRoot().top
        back()

        assertTrue(player.playing)
        assertEquals(open, sentence(low).getUnclippedBoundsInRoot().top)
    }

    private fun touchesInLong(size: Int) {
        largest(size)
        val text = "He " + "slowly and ".repeat(40) + "left it."
        val words = Regex("[a-z]+", RegexOption.IGNORE_CASE).findAll(text).map { Word(it.range.first, it.range.last + 1) }.toList()
        val all = WordTranslation(words.indices.toList(), "significado ".repeat(60))
        show(reading(listOf(Sentence(0, text, 0, 40_000, words, null, listOf(all)))).copy(durationMs = 40_000))
        val node = compose.onNode(hasText(text))
        val y = 640f

        val before = node.getUnclippedBoundsInRoot().top.value
        compose.onRoot().performTouchInput { click(Offset(100.dp.toPx(), y.dp.toPx())) }
        settle()

        val now = y + node.getUnclippedBoundsInRoot().top.value - before
        assertTrue("$now under ${cardTop()}", now + 20 < cardTop().value)
        assertTrue("$now", now > 0)
    }

    @Test
    fun `with the largest text and a long expression the word that was touched stays in sight`() = touchesInLong(18)

    @Test
    fun `with the largest text and a long expression the word that was touched stays in sight, with the largest size of the app too`() = touchesInLong(36)

    @Test
    fun `it is all still open after a rotation, and the voice goes on once it is closed`() {
        player.playing = true
        show()
        rightMargin(1)
        touch(1, gave)

        restoration.emulateSavedInstanceStateRestore()
        settle()

        card(expression).assertIsDisplayed()
        translation(1).assertIsDisplayed()
        back()
        back()
        assertTrue(player.playing)
    }

    @Test
    fun `a word in the next chapter or in the one before is still open after a rotation`() {
        val first = reading(sentences(3)).copy(after = After.Here(Chapter("awen:a/900", 900, "Two", 80_000, File("/1.opus"), ChapterState.UNHEARD, 0)))
        val second = reading(sentences(40).map { it.copy(at = it.at + 900, text = it.text.replace("He", "We")) }).copy(id = "awen:a/900", title = "Two")
        others = listOf(second)
        player.playing = true
        show(first)
        fun lookUp() {
            act(hasText("We gave it up 0."), "Look up a word")
            restoration.emulateSavedInstanceStateRestore()
            settle()
            card("We: él").assertIsDisplayed()
        }
        lookUp()
        back()
        assertTrue(player.playing)

        player.change { id = second.id }
        settle()
        act(hasText("He gave it up 2."), "Look up a word")
        restoration.emulateSavedInstanceStateRestore()
        settle()
        card("He: él").assertIsDisplayed()
        back()
        assertTrue(player.playing)
    }

    @Test
    fun `a voice that started and stopped while nobody looked is not started again`() {
        player.playing = true
        show()
        touch(1, he)

        player.change { position = 9_000 }
        settle()

        assertEquals(emptyList<String>(), cards())
        assertFalse(player.playing)
    }

    @Test
    fun `a touch counts while the page glides`() {
        player.playing = true
        show()
        // The fourteenth is under the comfortable zone, so the page glides to it.
        fun glide(from: Int): Int {
            val next = (from..from + 15).first { sentence(it).getUnclippedBoundsInRoot().bottom > 600.dp }
            compose.mainClock.autoAdvance = false
            player.change { position = next * 2_000L }
            shadowOf(Looper.getMainLooper()).idle()
            compose.mainClock.advanceTimeBy(300)
            return next
        }
        val first = glide(3)
        sentence(first - 2).performTouchInput { click(centerRight.copy(x = width - 4f)) }
        compose.mainClock.autoAdvance = true
        settle()
        translation(first - 2).assertIsDisplayed()
        compose.onNode(hasContentDescription("Library")).assertDoesNotExist()
        back()

        val second = glide(first)
        sentence(second - 2).performTouchInput { click(Offset(he.dp.toPx(), 26.dp.toPx())) }
        compose.mainClock.autoAdvance = true
        settle()
        card("He: él").assertIsDisplayed()
    }

    @Test
    fun `a chapter whose text was replaced has nothing open`() {
        player.playing = true
        show()
        rightMargin(1)
        touch(1, gave)

        compose.runOnIdle { shown = reading(sentences(40).map { it.copy(endMs = it.endMs - 1) }) }
        settle()

        assertEquals(emptyList<String>(), cards())
        translation(1).assertDoesNotExist()
        assertFalse(player.playing)
    }

    private fun act(node: SemanticsMatcher, name: String) {
        val action = compose.onNode(node).fetchSemanticsNode().config[SemanticsActions.CustomActions].single { it.label == name }
        compose.runOnIdle { action.action() }
        settle()
    }

    private fun actions(node: SemanticsMatcher) =
        compose.onNode(node).fetchSemanticsNode().config[SemanticsActions.CustomActions].map { it.label }

    @Test
    fun `a screen reader looks up a word from its sentence, and goes from one to another`() {
        player.playing = true
        show()
        val sentence = hasText("He gave it up 1.")
        assertEquals(listOf("Play from here", "Translate", "Look up a word"), actions(sentence))

        act(sentence, "Look up a word")
        card("He: él").assertIsFocused()
        assertEquals(listOf("Next word", "Close"), actions(hasText("He: él")))
        act(hasText("He: él"), "Next word")
        card(expression).assertIsDisplayed()
        act(hasText(expression), "Next word")
        assertEquals(listOf("Previous word", "Close"), actions(hasText("it: No meaning of its own here")))
        act(hasText("it: No meaning of its own here"), "Close")

        assertEquals(emptyList<String>(), cards())
        sentence(1).assertIsFocused()
        assertTrue(player.playing)
        act(sentence, "Translate")
        translation(1).assertIsDisplayed()
        act(sentence, "Hide the translation")
        translation(1).assertDoesNotExist()
    }

    @Test
    fun `the card is told to a screen reader before it takes the focus`() {
        show()
        tellsThenTakesTheFocus(1)
        // The focus of TalkBack goes to another sentence and that of the input stays on the card, so it has to come anew.
        tellsThenTakesTheFocus(3)
    }

    private fun tellsThenTakesTheFocus(number: Int) {
        val action = compose.onNode(hasText("He gave it up $number.")).fetchSemanticsNode().config[SemanticsActions.CustomActions].single { it.label == "Look up a word" }

        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { action.action() }
        // Android tells of a focus only when it changes in something already there, every tenth of a second at most.
        var unfocused = 0
        repeat(30) {
            compose.mainClock.advanceTimeByFrame()
            val card = compose.onAllNodes(hasText("He: él")).fetchSemanticsNodes().singleOrNull()
            if (card != null && !card.config[SemanticsProperties.Focused]) unfocused++
        }
        compose.mainClock.autoAdvance = true

        assertTrue("$unfocused frames", unfocused * 16 > 100)
        card("He: él").assertIsFocused()
    }

    @Test
    fun `the touch that TalkBack makes in the middle of a sentence looks nothing up`() {
        val manager = RuntimeEnvironment.getApplication().getSystemService(AccessibilityManager::class.java)
        shadowOf(manager).setTouchExplorationEnabled(true)
        player.playing = true
        show()

        touch(1, gave)

        assertEquals(emptyList<String>(), cards())
        assertTrue(player.playing)
        act(hasText("He gave it up 1."), "Look up a word")
        touch(1, gave)
        assertEquals(emptyList<String>(), cards())
    }

    @Test
    fun `a screen reader gets to the card that a touch opened`() {
        show()
        touch(1, gave)

        act(hasText("He gave it up 1."), "Look up a word")

        card("He: él").assertIsFocused()
    }

    private fun touchesLast(size: Int) {
        largest(size)
        val long = WordTranslation(listOf(0), "significado ".repeat(12))
        show(reading(sentences(3).map { it.copy(wordTranslations = listOf(long)) }))
        repeat(3) { compose.onRoot().performTouchInput { swipeUp() } }
        settle()

        touch(2, 45, 30)

        assertEquals(1, cards().size)
        // The sentence is a single line.
        val word = sentence(2).getUnclippedBoundsInRoot().bottom
        assertTrue("$word under ${cardTop()}", word <= cardTop())
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side with the largest text the card does not cover the last words either`() = touchesLast(18)

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side with the largest text the card does not cover the last words either, with the largest size of the app too`() = touchesLast(36)

    @Test
    fun `with a keyboard a word is looked up from its sentence`() {
        show()
        sentence(1).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()

        sentence(1).performKeyInput { pressKey(Key.Enter) }
        settle()
        card("He: él").assertIsFocused()
        card("He: él").performKeyInput { pressKey(Key.DirectionRight) }
        settle()
        card(expression).assertIsFocused()
        back()

        sentence(1).assertIsFocused()
    }

    @Test
    fun `with animations removed a translation is there at once`() {
        motion.scaleFactor = 0f
        show()

        sentence(1).performTouchInput { click(centerRight.copy(x = width - 4f)) }
        compose.mainClock.advanceTimeBy(50)

        translation(1).assertIsDisplayed()
        assertTrue(translation(1).getUnclippedBoundsInRoot().let { it.bottom - it.top } > 20.dp)
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side the card does not cover the word either`() {
        show()

        touch(2, he)

        assertTrue(sentence(2).getUnclippedBoundsInRoot().bottom <= cardTop())
    }

    @Test
    fun `the margin of the open translation closes only the translation`() {
        player.playing = true
        show()
        rightMargin(1)
        touch(1, he)

        rightMargin(1)

        card("He: él").assertIsDisplayed()
        translation(1).assertDoesNotExist()
        assertFalse(player.playing)
    }

    private fun scrollAway() {
        compose.onRoot().performTouchInput {
            down(Offset(centerX, 1_000f))
            repeat(10) { moveBy(Offset(0f, -60f)) }
            // Still before it is let go, so that the page does not go on by itself.
            advanceEventTime(500)
            move()
            up()
        }
        settle()
        compose.onNode(hasContentDescription("Library")).assertIsDisplayed()
    }

    private fun inSight(number: Int) = compose.onAllNodes(hasText("He gave it up $number.")).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun `a touch on the top bar does not reach the words behind it`() {
        player.playing = true
        show()
        scrollAway()
        // Every height of the bar, so that some of them are over the words of a sentence.
        for (y in 4..52 step 8) {
            compose.onRoot().performTouchInput { click(Offset(he.dp.toPx(), y.dp.toPx())) }
            settle()
            card("He: él").assertDoesNotExist()
            assertTrue(player.playing)
        }
    }

    @Test
    fun `the way back to the voice works with a translation open`() {
        for (speaking in listOf(true, false)) {
            player.playing = speaking
            if (speaking) show() else settle()
            rightMargin(1)
            repeat(3) { scrollAway() }
            assertFalse(inSight(0))

            compose.onNode(hasText("Back to the voice")).performClick()
            settle()

            sentence(0).assertIsDisplayed()
            translation(1).assertIsDisplayed()
            rightMargin(1)
            compose.runOnIdle { player.pause() }
            settle()
        }
    }

    @Test
    fun `leaving for the Library closes what is open, and the voice goes on if it was speaking`() {
        player.playing = true
        show()
        scrollAway()
        touch(8, he)
        rightMargin(8)
        touch(8, he)
        assertFalse(player.playing)

        compose.onNode(hasContentDescription("Library")).performClick()
        settle()

        assertTrue(left)
        card("He: él").assertDoesNotExist()
        translation(8).assertDoesNotExist()
        assertTrue(player.playing)
    }

    @Test
    fun `the way to a missing chapter closes what is open too`() {
        val missing = Chapter("awen:a/90", 90, "Two", null, null, ChapterState.UNHEARD, 0)
        player.playing = true
        show(reading(sentences(3)).copy(after = After.Missing(missing)))
        touch(1, he)

        compose.onNode(hasText("Go to the Library")).performClick()
        settle()

        assertTrue(left)
        assertTrue(player.playing)
    }

    @Test
    fun `leaving while paused leaves the voice paused`() {
        show()
        touch(1, he)

        compose.onNode(hasContentDescription("Library")).performClick()
        settle()

        assertTrue(left)
        assertFalse(player.playing)
    }

    @Test
    fun `a translation whose way into view was stopped is brought there from the card`() {
        val long = "Se dio por vencido. ".repeat(20).trim()
        show(reading(sentences(40).map { if (it.at == 160) it.copy(translation = long) else it }))
        fun hidden() = compose.onNode(hasText(long)).getUnclippedBoundsInRoot().bottom - compose.onNode(hasText("Repeat")).getUnclippedBoundsInRoot().top
        compose.mainClock.autoAdvance = false
        sentence(8).performTouchInput { click(centerRight.copy(x = width - 4f)) }
        val top = sentence(8).getUnclippedBoundsInRoot().top
        repeat(60) { if (sentence(8).getUnclippedBoundsInRoot().top > top - 8.dp) compose.mainClock.advanceTimeByFrame() }
        // A finger that stops the page.
        compose.onRoot().performTouchInput {
            down(Offset(centerX, 300f))
            moveBy(Offset(0f, -30f))
            moveBy(Offset(0f, -2f))
            advanceEventTime(500)
            move()
            up()
        }
        compose.mainClock.autoAdvance = true
        settle()
        assertTrue("${hidden()}", hidden() > 60.dp)

        touch(8, it)
        compose.onNode(hasContentDescription("Translate the sentence")).performClick()
        settle()

        assertEquals(emptyList<String>(), cards())
        assertTrue("${hidden()}", hidden() < 0.dp)
    }

    @Test
    fun `each lookup without a touch takes the focus, also with a card open`() {
        show()
        act(hasText("He gave it up 1."), "Look up a word")
        card("He: él").assertIsFocused()

        for (number in listOf(1, 3)) {
            sentence(number).performSemanticsAction(SemanticsActions.RequestFocus)
            settle()
            sentence(number).assertIsFocused()
            act(hasText("He gave it up $number."), "Look up a word")
            card("He: él").assertIsFocused()
        }
    }

    @Test
    fun `the focus stays where the reader is when something else closes the card`() {
        show()
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }
        act(hasText("He gave it up 1."), "Look up a word")
        val play = hasContentDescription("Play")
        compose.onNode(play).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        compose.onNode(play).performKeyInput { pressKey(Key.Enter) }
        settle()
        assertEquals(emptyList<String>(), cards())
        assertTrue(player.playing)
        compose.onNode(hasContentDescription("Pause")).assertIsFocused()

        act(hasText("He gave it up 1."), "Look up a word")
        sentence(3).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        act(hasText("He gave it up 3."), "Translate")
        assertEquals(emptyList<String>(), cards())
        sentence(3).assertIsFocused()
    }

    @Test
    fun `the focus goes back to the sentence from the control of the card that translates it`() {
        show()
        act(hasText("He gave it up 1."), "Look up a word")

        act(hasText("He: él"), "Next word")
        act(hasText(expression), "Next word")
        compose.onNode(hasContentDescription("Translate the sentence")).performClick()
        settle()

        sentence(1).assertIsFocused()
    }

    @Test
    fun `after a rotation the card takes the focus again, and gives it back`() {
        show()
        act(hasText("He gave it up 1."), "Look up a word")

        restoration.emulateSavedInstanceStateRestore()
        settle()

        card("He: él").assertIsFocused()
        act(hasText("He: él"), "Close")
        sentence(1).assertIsFocused()
    }

    /** What the card says does not fit in it. */
    private fun showLong(binding: String? = null) {
        RuntimeEnvironment.setFontScale(2f)
        val long = WordTranslation(listOf(0), "significado ".repeat(60))
        show(reading(sentences(3).map { it.copy(wordTranslations = listOf(long)) }).copy(binding = binding))
        act(hasText("He gave it up 1."), "Look up a word")
    }

    private val words get() = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion))

    private fun pixel(x: Float, y: Float) = compose.onRoot().captureToImage().toPixelMap()[(x * 2).toInt(), (y * 2).toInt()]

    @Test
    fun `a card with more words than fit shows it, and scrolls with the keyboard`() {
        showLong()
        val box = words.getUnclippedBoundsInRoot()
        // Its mark is past the double barline, and starts at the top.
        fun mark(y: Float) = pixel(box.right.value + 3.5f, y)
        val ink = Color(0xFFD5E8E2)
        assertEquals(ink, mark(box.top.value + 4))

        repeat(20) { words.performKeyInput { pressKey(Key.PageDown) }; settle() }
        words.assertIsFocused()
        assertEquals(Color(0xFF5A1F2B), mark(box.top.value + 4))
        assertEquals(ink, mark(box.bottom.value - 4))

        repeat(20) { words.performKeyInput { pressKey(Key.PageUp) }; settle() }
        assertEquals(ink, mark(box.top.value + 4))
    }

    @Test
    fun `the outline of a woven card is outside its words`() {
        show(reading(sentences(3)).copy(binding = "woven"))
        act(hasText("He gave it up 1."), "Look up a word")

        val box = words.getUnclippedBoundsInRoot()
        val y = (box.top + box.bottom).value / 2
        val ink = pixel(box.left.value - 4, y)
        val ground = pixel(box.left.value - 10, y)
        assertNotEquals(ground, ink)
        // Where the first letters start, there is none.
        assertEquals(ground, pixel(box.left.value - 1.5f, y))
        assertEquals(ground, pixel(box.left.value + 1, box.top.value + 1))
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side what takes the focus is not behind the card`() {
        show()
        touch(1, he)
        // Of those the page has on the screen, the last one is behind the card.
        val low = (0..20).last { inSight(it) && sentence(it).getUnclippedBoundsInRoot().top < 350.dp }
        val bottom = sentence(low).getUnclippedBoundsInRoot().bottom
        assertTrue("$bottom over ${cardTop()}", bottom > cardTop())

        sentence(low).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()

        sentence(low).assertIsFocused()
        assertTrue(sentence(low).getUnclippedBoundsInRoot().bottom <= cardTop() + 1.dp)
    }

    @Test
    fun `a screen reader is told that the translation of a sentence is open`() {
        show()
        fun state(number: Int) = sentence(number).fetchSemanticsNode().config.getOrNull(SemanticsProperties.StateDescription)
        assertEquals("Being spoken" to null, state(0) to state(1))

        act(hasText("He gave it up 1."), "Translate")
        assertEquals("Being spoken" to "Translation shown", state(0) to state(1))
        act(hasText("He gave it up 0."), "Translate")

        assertEquals("Being spoken, Translation shown" to null, state(0) to state(1))
    }

    private fun save(word: String) = compose.onNode(hasContentDescription("Save: $word"))

    /** What the control tells a screen reader. */
    private fun says(word: String) = save(word).fetchSemanticsNode().config.let {
        it[SemanticsProperties.ToggleableState] to it[SemanticsProperties.StateDescription]
    }

    private val isSaved = ToggleableState.On to "Saved"
    private val isNot = ToggleableState.Off to "Not saved"

    private fun tapSave(word: String) {
        save(word).performClick()
        settle()
    }

    @Test
    fun `Save keeps the whole expression, and a second tap takes it back`() {
        player.playing = true
        show()
        touch(1, up)
        assertEquals(isNot, says("gave … up"))

        tapSave("gave … up")
        // Not before it is on disk.
        assertEquals(isNot, says("gave … up"))
        write()

        assertEquals(isSaved, says("gave … up"))
        assertEquals(listOf(SavedWordId("1-a", 20, listOf(Span(3, 7), Span(11, 13)))), kept)
        // It only saves: the card stays, and the voice waits.
        card(expression).assertIsDisplayed()
        assertFalse(player.playing)
        tapSave("gave … up")
        write()
        assertEquals(isNot, says("gave … up"))
        assertEquals(emptyList<SavedWordId>(), kept)
    }

    @Test
    fun `the card of a word that is saved in that sentence opens as Saved`() {
        kept += SavedWordId("1-a", 20, listOf(Span(3, 7), Span(11, 13)))
        show()

        touch(1, gave)
        assertEquals(isSaved, says("gave … up"))
        touch(1, he)
        assertEquals(isNot, says("He"))
        touch(2, gave)
        assertEquals(isNot, says("gave … up"))
    }

    @Test
    fun `a word with no meaning of its own, or not translated, has no Save`() {
        show(reading(sentences(4).map { if (it.at == 40) it.copy(wordTranslations = null) else it }))

        touch(1, it)
        card("it: No meaning of its own here").assertIsDisplayed()
        save("it").assertDoesNotExist()
        touch(2, he)
        card("He: This word is not translated").assertIsDisplayed()
        save("He").assertDoesNotExist()
    }

    @Test
    fun `quick taps are followed in order`() {
        show()
        touch(1, he)

        repeat(3) { tapSave("He") }
        write()

        assertEquals(isSaved, says("He"))
        assertEquals(1, kept.size)
    }

    @Test
    fun `what could not be done is said in the card, until the next tap or the card closes`() {
        val notSaved = hasText("It could not be saved. Try again.")
        val notTakenBack = hasText("It is still saved. Try again.")
        show()
        touch(1, he)
        diskFull = true
        tapSave("He")
        write()
        compose.onNode(notSaved).assertIsDisplayed()
        assertEquals(isNot, says("He"))

        diskFull = false
        tapSave("He")
        compose.onNode(notSaved).assertDoesNotExist()
        write()
        assertEquals(isSaved, says("He"))

        diskFull = true
        tapSave("He")
        write()
        compose.onNode(notTakenBack).assertIsDisplayed()
        assertEquals(isSaved, says("He"))
        back()
        touch(1, he)
        compose.onNode(notTakenBack).assertDoesNotExist()
    }

    @Test
    fun `a tap that succeeds after one that failed leaves nothing said`() {
        show()
        touch(1, he)
        repeat(2) { tapSave("He") }

        diskFull = true
        writing.removeFirst().run()
        diskFull = false
        write()

        assertEquals(isSaved, says("He"))
        compose.onNode(hasText("It could not be saved. Try again.")).assertDoesNotExist()
    }

    @Test
    fun `the card does not cover the word when it says that it could not be saved`() {
        RuntimeEnvironment.setFontScale(1.4f)
        show()
        diskFull = true
        val last = (1..20).last { compose.onAllNodes(hasText("He gave it up $it.")).fetchSemanticsNodes().isNotEmpty() && sentence(it).getUnclippedBoundsInRoot().bottom < 690.dp }
        touch(last, he)

        tapSave("He")
        write()

        compose.onNode(hasText("It could not be saved. Try again.")).assertIsDisplayed()
        val top = card("He: él").getUnclippedBoundsInRoot().top
        assertTrue("${sentence(last).getUnclippedBoundsInRoot()} under $top", sentence(last).getUnclippedBoundsInRoot().bottom <= top)
    }

    @Test
    fun `a failure known after the card closed is said when the word is looked up again`() {
        val notSaved = hasText("It could not be saved. Try again.")
        show()
        diskFull = true
        touch(1, he)
        tapSave("He")
        back()
        write()
        touch(1, he)
        compose.onNode(notSaved).assertIsDisplayed()

        // Also after the card of another word, which has nothing to say.
        tapSave("He")
        touch(1, gave)
        write()
        compose.onNode(notSaved).assertDoesNotExist()
        touch(1, he)
        compose.onNode(notSaved).assertIsDisplayed()
        back()
        touch(1, he)
        compose.onNode(notSaved).assertDoesNotExist()
    }

    @Test
    fun `a failure stays while its card does, as after a rotation or after leaving the app`() {
        show()
        diskFull = true
        touch(1, he)
        tapSave("He")
        write()

        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        settle()
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        settle()
        compose.onNode(hasText("It could not be saved. Try again.")).assertIsDisplayed()

        restoration.emulateSavedInstanceStateRestore()
        settle()
        compose.onNode(hasText("It could not be saved. Try again.")).assertIsDisplayed()
    }

    private fun failsToSave(size: Int) {
        largest(size)
        show(reading(sentences(3)))
        diskFull = true
        repeat(3) { compose.onRoot().performTouchInput { swipeUp() } }
        settle()
        touch(2, 45, 30)
        val top = card("He: él").getUnclippedBoundsInRoot().top

        tapSave("He")
        write()

        compose.onNode(hasText("It could not be saved. Try again.")).assertIsDisplayed()
        assertEquals(top, card("He: él").getUnclippedBoundsInRoot().top)
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side with the largest text the card does not grow when it says that it could not be saved`() = failsToSave(18)

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side with the largest text the card does not grow when it says that it could not be saved, with the largest size of the app too`() = failsToSave(36)

    @Test
    fun `the page moves up when the line of a failure would cover a tall expression`() {
        // The parts are on the first and the last line of a sentence that takes most of the page.
        val middle = "more ".repeat(62).trim()
        val text = "He gave $middle up."
        val words = Regex("\\w+").findAll(text).map { Word(it.range.first, it.range.last + 1) }.toList()
        show(
            reading(
                listOf(
                    Sentence(
                        at = 10, text = text, startMs = 0, endMs = 2_000,
                        words = words,
                        wordTranslations = listOf(WordTranslation(listOf(1, words.lastIndex), "se dio por vencido")),
                    ),
                ) + sentences(4).drop(1),
            ),
        )
        // The card starts 12dp above its words.
        val top = { card(expression).getUnclippedBoundsInRoot().top - 12.dp }
        diskFull = true
        compose.onNode(hasText(text)).performTouchInput { click(Offset(gave.dp.toPx(), 26.dp.toPx())) }
        settle()
        val bottom = { compose.onNode(hasText(text)).getUnclippedBoundsInRoot().bottom - 12.dp }
        assertTrue("${bottom()} under ${top()}", bottom() <= top())

        tapSave("gave … up")
        write()

        compose.onNode(hasText("It could not be saved. Try again.")).assertIsDisplayed()
        assertTrue("${bottom()} under ${top()}", bottom() <= top())
    }

    @Test
    fun `a saved word is not marked in the text`() {
        show()
        fun page() = compose.onRoot().captureToImage().toPixelMap().buffer.toList()
        val before = page()

        touch(1, he)
        tapSave("He")
        write()
        assertEquals(isSaved, says("He"))
        touch(1, he)

        assertEquals(before, page())
    }

    @Test
    fun `the bookmark fills in once the word is saved, and nothing moves`() {
        show()
        touch(1, he)
        val bounds = save("He").getUnclippedBoundsInRoot()
        // In the middle of the bookmark, which is 24dp tall and over its label.
        fun inside() = save("He").captureToImage().toPixelMap().let { it[it.width / 2, it.height / 2 - 20] }
        val empty = inside()

        tapSave("He")
        write()

        assertTrue(empty != inside())
        assertEquals(bounds, save("He").getUnclippedBoundsInRoot())
    }
}
