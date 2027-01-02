package app.awen.reader

import android.content.ComponentName
import android.os.Looper
import android.view.WindowInsets
import android.view.accessibility.AccessibilityManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ComposeUiTestConfig
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsSelected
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
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.unit.dp
import app.awen.core.After
import app.awen.core.Block
import app.awen.core.Binding
import app.awen.core.EndedTimer
import app.awen.core.Look
import app.awen.core.PaletteName
import app.awen.core.Sentence
import app.awen.core.SentencePlace
import app.awen.core.SleepUntil
import app.awen.core.Theme
import app.awen.core.Toggled
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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

/** The speed, the sleep timer and the settings on the reading screen. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class AdjustingTest {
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
    private val storage = InMemory()
    private val settings = SettingsStore(storage)
    private val sleep = Sleep(InMemory(), now = { 0 })
    private val restoration = StateRestorationTester(compose)
    private lateinit var input: InputModeManager

    /** Of 2 seconds each. */
    private val sentences = (0 until 40).map {
        Sentence(at = it, text = "Sentence $it.", startMs = it * 2_000L, endMs = it * 2_000L + 2_000, translation = "Oración $it.")
    }
    private var reading =
        Reading("awen:a/0", "One", "1-a", "A Book", "en", "woven", 80_000, listOf(Block.Text(sentences)), After.End, File("0.opus"), "es", File(""))

    private fun show() {
        restoration.setContent {
            input = LocalInputModeManager.current
            ReadingScreen(
                player,
                { reading.takeIf { r -> r.id == it } },
                null,
                onLibrary = {},
                onBook = {},
                Saving(emptySet(), { Toggled.SAVED }),
                settings,
                sleep,
            )
        }
        settle()
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(1_500)
        compose.waitForIdle()
    }

    private fun sentence(number: Int) = compose.onNode(hasText("Sentence $number."))

    private fun control(says: String) = compose.onNode(hasContentDescription(says))

    /** By what it is of and its own name, as in "Speed, 1x". */
    private fun option(says: String) = compose.onNode(
        SemanticsMatcher("is the option $says") {
            it.config.contains(SemanticsProperties.Selected) && it.config[SemanticsProperties.ContentDescription].single().endsWith(", $says")
        },
    )

    private fun press(node: SemanticsNodeInteraction) {
        node.performClick()
        settle()
    }

    private fun back() {
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        settle()
    }

    private fun drag(by: Int) {
        compose.onRoot().performTouchInput {
            swipe(Offset(centerX, 250.dp.toPx()), Offset(centerX, 250.dp.toPx() - by.dp.toPx()), durationMillis = 800)
        }
        settle()
    }

    private fun top(number: Int) = sentence(number).getUnclippedBoundsInRoot().top.value

    private fun panelTop() = compose.onNode(hasText("Settings")).getUnclippedBoundsInRoot().top.value

    @Test
    fun `a speed is chosen with two touches while the voice goes on`() {
        player.playing = true
        show()

        press(control("Speed: 1x"))
        option("1x").assertIsSelected()
        press(option("0.75x"))

        assertEquals(0.75f, player.speed)
        assertTrue(player.playing)
        control("Speed: 0.75x").assertIsDisplayed()
        option("0.75x").assertDoesNotExist()
    }

    @Test
    fun `the timer says the minutes left without opening anything, also to the end of the chapter`() {
        player.position = 4_000
        show()

        press(control("Sleep: Off"))
        press(option("20 min"))
        control("Sleep: 20 min").assertIsDisplayed()
        assertEquals(SentencePlace("awen:a/0", 2), sleep.timer!!.place)

        press(control("Sleep: 20 min"))
        option("20 min").assertIsSelected()
        press(option("End of chapter"))
        control("Sleep: 2 min").assertIsDisplayed()

        press(control("Sleep: 2 min"))
        press(option("Off"))
        control("Sleep: Off").assertIsDisplayed()
        assertNull(sleep.timer)
    }

    @Test
    fun `choices give way to others, and a second touch, Back or a scroll closes them`() {
        show()

        press(control("Speed: 1x"))
        press(control("Sleep: Off"))
        option("1x").assertDoesNotExist()
        option("Off").assertIsDisplayed()
        press(control("Sleep: Off"))
        option("Off").assertDoesNotExist()
        press(control("Sleep: Off"))
        back()
        option("Off").assertDoesNotExist()
        press(control("Speed: 1x"))
        drag(200)
        option("1x").assertDoesNotExist()
    }

    @Test
    fun `the focus goes into the choices and back to their control`() {
        show()
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }

        control("Speed: 1x").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        option("1x").assertIsFocused()
        option("1.5x").performSemanticsAction(SemanticsActions.OnClick)
        settle()

        control("Speed: 1.5x").assertIsFocused()
    }

    /** TalkBack takes its focus to the first thing on the screen when a pane with a title comes up, and not to what has the focus. */
    @Test
    fun `nothing that opens is a pane, and each option says what it is of`() {
        show()
        val panes = SemanticsMatcher.keyIsDefined(SemanticsProperties.PaneTitle)

        press(control("Speed: 1x"))
        control("Speed, 1x").assertIsSelected()
        // Or it would be said twice.
        control("Speed, 1x").assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Text))
        compose.onAllNodes(panes).assertCountEquals(0)
        press(control("Sleep: Off"))
        control("Sleep, Off").assertIsSelected()
        back()
        press(control("Settings"))
        control("Theme, Phone").assertIsSelected()
        compose.onAllNodes(panes).assertCountEquals(0)
    }

    @Test
    fun `that the timer ended is told, and leads back to where it was set`() {
        sleep.set(SleepUntil.Minutes(10), SentencePlace("awen:a/0", 3))
        sleep.end()
        player.position = 40_000
        show()

        compose.onNode(hasText("The timer ended")).assertIsDisplayed()
        press(compose.onNode(hasText("Back to where you set it")))

        assertEquals(6_000L, player.position)
        assertTrue(player.playing)
        compose.onNode(hasText("The timer ended")).assertDoesNotExist()
    }

    @Test
    fun `while the voice plays, the way back to it comes before the timer that ended, which is told once`() {
        sleep.set(SleepUntil.Minutes(10), SentencePlace("awen:a/0", 3))
        sleep.end()
        player.playing = true
        show()
        val told = compose.onNode(hasText("The timer ended"))
        told.assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion))

        repeat(3) { drag(200) }
        told.assertDoesNotExist()
        press(compose.onNode(hasText("Back to the voice")))

        sentence(0).assertIsDisplayed()
        told.assertIsDisplayed()
        told.assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.LiveRegion))
    }

    @Test
    fun `it leads nowhere when the voice did not leave that sentence, or it is not there any more`() {
        sleep.set(SleepUntil.Minutes(10), SentencePlace("awen:a/0", 3))
        sleep.end()
        player.position = 6_500
        show()
        compose.onNode(hasText("The timer ended")).assertIsDisplayed()
        compose.onNode(hasText("Back to where you set it")).assertDoesNotExist()

        sleep.set(SleepUntil.Minutes(10), SentencePlace("awen:gone/0", 3))
        sleep.end()
        settle()
        assertEquals(EndedTimer(SentencePlace("awen:gone/0", 3)), sleep.ended)
        compose.onNode(hasText("The timer ended")).assertIsDisplayed()
        compose.onNode(hasText("Back to where you set it")).assertDoesNotExist()
    }

    @Test
    fun `the settings take the dock and the bar away, and a touch on the page only closes them`() {
        show()

        press(control("Settings"))
        control("Library").assertDoesNotExist()
        control("Play").assertDoesNotExist()
        // On the margin that plays a sentence.
        compose.onRoot().performTouchInput { click(Offset(6.dp.toPx(), 150.dp.toPx())) }
        settle()

        compose.onNode(hasText("Done")).assertDoesNotExist()
        assertFalse(player.playing)
        assertEquals(0L, player.position)
        control("Play").assertIsDisplayed()
        control("Library").assertIsDisplayed()
    }

    @Test
    fun `what is chosen is remembered, and the look is of this Book`() {
        show()
        press(control("Settings"))

        press(control("Larger text"))
        control("Larger text").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "20"))
        press(option("Dark"))
        press(option("Ruled").performScrollTo())
        press(option("Heather").performScrollTo())

        val saved = SettingsStore(storage).current
        assertEquals(20, saved.textSize)
        assertEquals(Theme.DARK, saved.theme)
        assertEquals(Look(Binding.RULED, PaletteName.HEATHER), saved.look("1-a", "woven"))
        assertEquals(Look.suggested("woven"), saved.look("2-b", "woven"))
        press(compose.onNode(hasText("Book’s own look")).performScrollTo())
        assertEquals(Look.suggested("woven"), settings.current.look("1-a", "woven"))
        compose.onNode(hasText("Book’s own look")).assertDoesNotExist()
    }

    @Test
    fun `the size goes from end to end with the slider, and its ends are said`() {
        show()
        press(control("Settings"))
        val slider = SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)

        compose.onNode(slider).performSemanticsAction(SemanticsActions.SetProgress) { it(36f) }
        settle()
        assertEquals(36, settings.current.textSize)
        control("Larger text").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Disabled))
        compose.onNode(slider).performTouchInput { click(centerLeft) }
        settle()

        assertEquals(18, settings.current.textSize)
        control("Smaller text").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Disabled))
    }

    @Test
    fun `a double tap of TalkBack on the slider leaves the size as it is`() {
        val manager = RuntimeEnvironment.getApplication().getSystemService(AccessibilityManager::class.java)
        shadowOf(manager).setTouchExplorationEnabled(true)
        show()
        press(control("Settings"))

        press(compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)))

        assertEquals(18, settings.current.textSize)
    }

    @Test
    fun `the minutes of a long chapter fit in the dock with the largest letters`() {
        RuntimeEnvironment.setFontScale(2f)
        sleep.set(SleepUntil.EndOfChapter, null)
        reading = reading.copy(durationMs = 7_200_000)
        show()

        // The value is the upper part of its control. Without its "min" it would take half of this.
        val image = control("Sleep: 120 min").captureToImage().toPixelMap()
        val ground = image[0, 0]
        val inked = (0 until image.width).filter { x -> (0 until image.height / 2).any { y -> image[x, y] != ground } }
        assertTrue("$inked of ${image.width}", inked.last() - inked.first() > image.width * 0.7f)
        assertTrue("$inked of ${image.width}", inked.first() > 0 && inked.last() < image.width - 1)
    }

    @Test
    fun `from 26 up the controls of a sentence are under it, and it uses the width`() {
        show()
        fun pitch() = top(2) - top(1)
        settings.change { withTextSize(24) }
        settle()
        val before = pitch()

        settings.change { withTextSize(26) }
        settle()

        // The row of the controls, and no room for them beside the words.
        assertTrue("$before ${pitch()}", pitch() - before > 30)
        assertTrue(sentence(1).getUnclippedBoundsInRoot().left.value < 20)
    }

    @Test
    fun `the page follows the voice over the settings`() {
        player.position = 20_000
        show()
        press(control("Settings"))
        player.change { playing = true }
        settle()

        for (next in 11..24) {
            player.position = next * 2_000L
            settle()
            assertTrue("$next", top(next) >= 0 && sentence(next).getUnclippedBoundsInRoot().bottom.value <= panelTop())
        }
        press(compose.onNode(hasText("Done")))
        control("Library").assertDoesNotExist()
        sentence(24).assertIsDisplayed()
    }

    @Test
    fun `a page that was scrolled away stays there with the settings open and after them`() {
        player.playing = true
        show()
        drag(200)
        drag(200)
        drag(200)
        val settings = control("Settings")
        val first = (0 until 40).first { compose.onAllNodes(hasText("Sentence $it.")).fetchSemanticsNodes().isNotEmpty() && top(it) > 60 }
        val at = top(first)

        press(settings)
        assertEquals(at, top(first), 1f)
        player.position = 2_000
        settle()
        press(compose.onNode(hasText("Done")))

        assertEquals(at, top(first), 1f)
        compose.onNode(hasText("Back to the voice")).assertIsDisplayed()
    }

    @Test
    fun `a new size keeps the spoken sentence over the settings`() {
        player.position = 40_000
        show()
        press(control("Settings"))

        for (size in listOf(24, 30, 36, 18)) {
            settings.change { withTextSize(size) }
            settle()
            assertTrue("$size ${top(20)}", top(20) >= 0 && sentence(20).getUnclippedBoundsInRoot().bottom.value <= panelTop())
        }
        press(compose.onNode(hasText("Done")))
        // Clear of the top bar.
        assertTrue("${top(20)}", top(20) >= 56)
    }

    @Test
    fun `Tab stays in the settings, and closing them gives the focus back`() {
        show()
        compose.runOnIdle { input.requestInputMode(InputMode.Keyboard) }
        control("Settings").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        compose.onNode(hasText("Settings")).assertIsFocused()

        val focused = SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)
        val seen = List(16) {
            compose.onRoot().performKeyInput { pressKey(Key.Tab) }
            settle()
            compose.onNode(focused).fetchSemanticsNode().config.run {
                (getOrElse(SemanticsProperties.ContentDescription) { get(SemanticsProperties.Text).map { it.text } }).first()
            }
        }
        val all = listOf("Done", "Smaller text", "Text size", "Larger text", "Theme, Phone", "Theme, Light", "Theme, Dark") +
            listOf("Binding, Woven", "Binding, Ruled", "Palette, Heather", "Palette, Oxblood")
        assertEquals(all, seen.distinct())
        assertTrue(seen.count { it == "Done" } > 1)
        while (compose.onAllNodes(hasText("Done") and focused).fetchSemanticsNodes().isEmpty()) {
            compose.onRoot().performKeyInput { pressKey(Key.Tab) }
            settle()
        }
        compose.onRoot().performKeyInput { withKeyDown(Key.ShiftLeft) { pressKey(Key.Tab) } }
        settle()
        control("Palette, Oxblood").assertIsFocused()
        back()

        control("Settings").assertIsFocused()
    }

    @Test
    fun `the settings are still open after a rotation`() {
        show()
        press(control("Settings"))

        restoration.emulateSavedInstanceStateRestore()
        settle()

        compose.onNode(hasText("Done")).assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side the settings stand beside the page`() {
        show()
        press(control("Settings"))

        val panel = compose.onNode(hasText("Settings")).getUnclippedBoundsInRoot()
        assertTrue(panel.left.value >= 480)
        assertTrue(sentence(0).getUnclippedBoundsInRoot().right.value <= 481)
        press(control("Larger text"))
        assertEquals(20, settings.current.textSize)
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side there is room for the notice with the largest letters`() {
        RuntimeEnvironment.setFontScale(2f)
        sleep.set(SleepUntil.EndOfChapter, SentencePlace("awen:a/0", 3))
        sleep.end()
        player.position = 40_000
        show()

        val play = control("Play").getUnclippedBoundsInRoot()
        assertTrue("$play", (play.bottom - play.top).value >= 63 && play.bottom.value <= 360)
        val told = compose.onNode(hasText("The timer ended")).getUnclippedBoundsInRoot()
        val back = compose.onNode(hasText("Back to where you set it")).getUnclippedBoundsInRoot()
        val speed = control("Speed: 1x").getUnclippedBoundsInRoot()
        assertTrue("$told $back $speed", told.top.value >= 0 && told.bottom <= back.top && back.bottom <= speed.top)
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side too the page follows the voice beside the settings`() {
        player.position = 20_000
        show()
        press(control("Settings"))
        player.change { playing = true }
        settle()

        for (next in 11..24) {
            player.position = next * 2_000L
            settle()
            assertTrue("$next", top(next) >= 0 && sentence(next).getUnclippedBoundsInRoot().bottom.value <= 360)
        }
    }

    private fun choicesTop() = compose.onNode(hasText("Stops the voice by itself")).getUnclippedBoundsInRoot().top.value

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side the choices do not cover what is spoken`() {
        player.position = 20_000
        player.playing = true
        show()
        drag(-90)
        drag(-60)
        assertTrue("${top(10)}", top(10) > 200)

        press(control("Sleep: Off"))
        for (next in 10..14) {
            player.position = next * 2_000L
            settle()
            val bottom = sentence(next).getUnclippedBoundsInRoot().bottom.value
            assertTrue("$next ${top(next)} $bottom ${choicesTop()}", top(next) >= 0 && bottom <= choicesTop())
        }
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side the page stays when there is no room over the choices`() {
        RuntimeEnvironment.setFontScale(2f)
        settings.change { withTextSize(36) }
        player.position = 20_000
        show()
        val before = top(10)

        press(control("Sleep: Off"))

        assertEquals(before, top(10), 1f)
    }

    private fun statusBarShown() = compose.runOnIdle { compose.activity.window.decorView.rootWindowInsets.isVisible(WindowInsets.Type.statusBars()) }

    @Test
    fun `the status bar is there while the voice is paused`() {
        show()

        assertTrue(statusBarShown())
    }

    /** It would be over the page and over the dock at once, and no color of its icons can be seen on both. */
    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side there is no status bar`() {
        show()

        assertFalse(statusBarShown())
    }
}
