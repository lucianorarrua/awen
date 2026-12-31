package app.awen.reader

import android.content.ComponentName
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ComposeUiTestConfig
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.height
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import app.awen.core.After
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.Sentence
import app.awen.core.Word
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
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
import java.io.File
import kotlin.math.abs

/** What the reading screen does, with a player that only remembers what it was asked. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class ReadingScreenTest {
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
    private var current by mutableStateOf<Player?>(player)
    private val missing = Chapter("awen:a/90", 90, "The Pool of Tears", null, null, ChapterState.MISSING, 0)
    private val reading = Reading(
        "awen:a/0",
        "Down the Rabbit-Hole",
        "1-a",
        "Alice’s Adventures in Wonderland",
        "en",
        null,
        12_000,
        listOf((0..5).map { Sentence(at = it, text = "Sentence $it.", startMs = it * 2_000L, endMs = it * 2_000L + 2_000) }),
        After.Missing(missing),
    )
    private val beingSpoken = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Being spoken")
    private var library by mutableStateOf(emptyList<Reading>())
    private var opened: String? = null

    /** A chapter of sentences of 2 seconds, which does not fit on the screen. */
    private val long = reading.copy(durationMs = 80_000, paragraphs = listOf(sentences(40)))

    private fun sentences(count: Int, text: String = "Sentence") =
        (0 until count).map { Sentence(at = it, text = "$text $it.", startMs = it * 2_000L, endMs = it * 2_000L + 2_000) }

    private fun show(vararg chapters: Reading = arrayOf(reading)) {
        library = chapters.toList()
        compose.setContent {
            ReadingScreen(current, { id -> library.find { it.id == id } }, library, onLibrary = {}, onBook = { opened = it })
        }
        settle()
    }

    private fun sentence(number: Int) = compose.onNode(hasText("Sentence $number."))

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
    }

    @Test
    fun `each sentence is one element that can be played from`() {
        show()

        val action = sentence(3).fetchSemanticsNode().config[SemanticsActions.CustomActions].single()
        assertEquals("Play from here", action.label)
        compose.runOnIdle { action.action() }
        settle()

        assertEquals(6_000L, player.position)
        assertTrue(player.playing)
        sentence(3).assert(beingSpoken)
    }

    @Test
    fun `the margin beside a sentence plays it, and a jump offers the way back`() {
        show()

        sentence(4).performTouchInput { click(centerLeft.copy(x = 2f)) }
        settle()

        assertEquals(8_000L, player.position)
        compose.onNode(hasText("Back to where you were")).performClick()
        settle()
        assertEquals(0L, player.position)
    }

    @Test
    fun `a second tap on Repeat goes to the sentence before`() {
        player.position = 7_000
        show()

        compose.onNode(hasText("Repeat")).performClick()
        settle()
        assertEquals(6_000L, player.position)
        compose.onNode(hasText("Previous")).performClick()
        settle()

        assertEquals(4_000L, player.position)
    }

    @Test
    fun `the top bar is there only while the voice is not leading`() {
        show()
        val bar = hasContentDescription("Library")
        compose.onNode(bar).assertIsDisplayed()

        compose.onNode(hasContentDescription("Play")).performClick()
        settle()

        compose.onNode(bar).assertDoesNotExist()
        compose.onNode(hasContentDescription("Pause")).assertIsDisplayed()
    }

    @Test
    fun `another app that needs the sound for a moment does not turn Pause into Play`() {
        player.playing = true
        player.interrupted = true
        show()

        compose.onNode(hasContentDescription("Library")).assertDoesNotExist()
        compose.onNode(hasContentDescription("Pause")).performClick()
        settle()

        assertFalse(player.playing)
        compose.onNode(hasContentDescription("Play")).assertIsDisplayed()
    }

    @Test
    fun `the page ends where the dock starts, so that the focus never goes behind it`() {
        show(long)
        fun pageBottom() = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy)).getUnclippedBoundsInRoot().bottom
        fun top(node: SemanticsMatcher) = compose.onNode(node).getUnclippedBoundsInRoot().top

        assertTrue(pageBottom() <= top(hasContentDescription("0% of the chapter heard")))

        // The notice makes the dock taller.
        sentence(4).performTouchInput { click(centerLeft.copy(x = 2f)) }
        settle()
        assertTrue(pageBottom() <= top(hasText("Back to where you were")))
    }

    @Test
    fun `at a missing chapter it says which one, and leads to the Book`() {
        show()

        compose.onNode(hasText("The Pool of Tears is not on this phone yet", substring = true)).assertExists()
        compose.onNode(hasText("Go to the Library")).performScrollTo().performClick()
        compose.waitForIdle()

        assertEquals("1-a", opened)
    }

    /** How far the page moves as the voice gets to each of the first sentences: just before it, and then at its start. */
    private fun moves(): Pair<Float, Float> {
        var before = 0f
        var atStart = 0f
        for (next in 1..20) {
            fun top() = sentence(next - 1).getUnclippedBoundsInRoot().top.value
            player.position = (next - 1) * 2_000L
            settle()
            val still = top()
            player.position = next * 2_000L - 300
            settle()
            val moved = top()
            player.position = next * 2_000L
            settle()
            before += abs(still - moved)
            atStart += abs(moved - top())
        }
        return before to atStart
    }

    @Test
    fun `the page glides before the next sentence while the voice speaks`() {
        player.playing = true
        show(long)

        val (before, atStart) = moves()

        assertTrue("$before", before > 100f)
        assertEquals(0f, atStart, 1f)
        compose.onNode(hasText("Back to the voice")).assertDoesNotExist()
    }

    @Test
    fun `with animations removed the page jumps when the next sentence starts`() {
        motion.scaleFactor = 0f
        player.playing = true
        show(long)

        val (before, atStart) = moves()

        assertEquals(0f, before, 1f)
        assertTrue("$atStart", atStart > 100f)
    }

    @Test
    fun `while paused the page is on the sentence of the voice, not on the next one`() {
        show(long)

        val (before, atStart) = moves()

        assertEquals(0f, before, 1f)
        assertTrue("$atStart", atStart > 100f)
    }

    @Test
    fun `a scroll of the screen reader is respected as one by hand`() {
        player.playing = true
        show(long)

        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy))
            .performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 2_500f) }
        settle()
        compose.onNode(hasText("Back to the voice")).assertIsDisplayed()

        player.position = 2_000
        settle()
        sentence(1).assertDoesNotExist()
        compose.onNode(hasText("Back to the voice")).performClick()
        settle()

        sentence(1).assertIsDisplayed()
        compose.onNode(hasText("Back to the voice")).assertDoesNotExist()
    }

    @Test
    fun `a player that replaces another is the one that is read`() {
        show()

        compose.runOnIdle { current = FakePlayer().also { it.position = 8_000; it.playing = true } }
        settle()

        sentence(4).assert(beingSpoken)
        compose.onNode(hasContentDescription("Pause")).assertIsDisplayed()
    }

    @Test
    fun `a stopped screen does not ask the player, and is right as it comes back`() {
        show()
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        player.position = 6_000
        val asked = player.asked
        compose.mainClock.advanceTimeBy(2_000)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(asked, player.asked)

        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        compose.waitForIdle()

        sentence(3).assert(beingSpoken)
    }

    @Test
    fun `the next chapter is on the page before its audio starts`() {
        val next = Chapter("awen:a/90", 90, "The Pool of Tears", 20_000, File("90"), ChapterState.UNHEARD, 0)
        val first = long.copy(after = After.Here(next))
        val second = reading.copy(
            id = next.id,
            title = next.title,
            durationMs = 20_000,
            paragraphs = listOf(sentences(10, "Tear")),
            after = After.Missing(missing.copy(title = "A Caucus-Race")),
        )
        player.playing = true
        player.position = 70_000
        show(first, second)
        // The last sentence is in view without moving the page, and the next chapter does not fit under it.
        player.position = 78_000
        settle()
        val title = compose.onNode(hasText("The Pool of Tears"))
        val resting = title.getUnclippedBoundsInRoot().top

        // Within the lead of its end the page is already on its way, and the voice is still in the first one.
        player.position = 79_500
        settle()
        val top = title.getUnclippedBoundsInRoot().top
        assertTrue("$top", top < resting)
        // The title itself comes to 24% of the screen, and not the room above it.
        assertEquals(compose.onRoot().getUnclippedBoundsInRoot().height.value * 0.24f, top.value, 1f)
        sentence(39).assert(beingSpoken)

        player.change {
            id = next.id
            position = 0
        }
        settle()
        compose.onNode(hasText("Tear 0.")).assert(beingSpoken)

        player.position = 19_000
        settle()
        compose.onNode(hasText("A Caucus-Race is not on this phone yet", substring = true)).assertExists()
        compose.onNode(hasText("The Pool of Tears is not on this phone yet", substring = true)).assertDoesNotExist()
    }

    @Test
    fun `play at the end repeats the last sentence, and goes on once the next chapter was imported`() {
        player.position = 12_000
        player.ended = true
        show()
        compose.onNode(hasContentDescription("Play")).performClick()
        settle()
        assertEquals("awen:a/0" to 10_000L, player.id to player.position)

        val next = missing.copy(durationMs = 12_000, audio = File("90"), state = ChapterState.UNHEARD)
        player.change {
            position = 12_000
            playing = false
        }
        compose.runOnIdle { library = listOf(reading.copy(after = After.Here(next)), reading.copy(id = next.id, title = next.title)) }
        settle()
        compose.onNode(hasContentDescription("Play")).performClick()
        settle()

        assertEquals(next.id to 0L, player.id to player.position)
    }

    @Test
    fun `the end of the voice is said when it stops there, and not on opening`() {
        val live = SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion)
        show()
        val end = compose.onNode(hasText("The voice stops here"))
        end.assert(!live)

        player.change {
            position = 12_000
            ended = true
        }
        settle()

        end.assert(live)
    }

    @Test
    fun `an audio that cannot be played is said, with nothing to press`() {
        player.failed = true
        show()

        compose.onNode(hasText("This audio cannot be played. Import the chapter again.")).assertIsDisplayed().assertHasNoClickAction()
    }

    @Test
    fun `a damaged chapter is shown as well as it can be`() {
        val words = listOf(Word(-5, 2, 0), Word(900, 950, 1_000))
        val damaged = sentences(3).map { it.copy(at = 7, words = words, text = it.text + " and on".repeat(400)) }
        show(reading)
        for (language in listOf("", "not a language", "e")) {
            compose.runOnIdle { library = listOf(reading.copy(language = language, paragraphs = listOf(damaged))) }
            player.position = 0
            settle()
            player.position = 1_500
            settle()
            compose.onNode(hasText("Sentence 0. and on", substring = true)).assertExists()
        }
    }

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xhdpi")
    fun `on its side the margin reaches the edge of the screen beside the camera`() {
        show()
        val before = sentence(2).getUnclippedBoundsInRoot()
        compose.runOnUiThread {
            val insets = WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(80, 0, 0, 0))
                .build()
            ViewCompat.dispatchApplyWindowInsets(compose.activity.window.decorView, insets)
        }
        settle()

        assertEquals(before.left, sentence(2).getUnclippedBoundsInRoot().left)
        sentence(1).performTouchInput { click(centerLeft.copy(x = 2f)) }
        settle()
        assertEquals(2_000L, player.position)
    }

    private class FakePlayer : SimpleBasePlayer(Looper.getMainLooper()) {
        var id = "awen:a/0"
        var position = 0L
        var playing = false
        var ended = false
        var failed = false

        /** Android holds the audio while another app has the sound. */
        var interrupted = false

        /** How many times its position was read. */
        var asked = 0

        fun change(block: FakePlayer.() -> Unit) {
            block()
            invalidateState()
        }

        override fun getState(): State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(listOf(MediaItemData.Builder(id).setMediaItem(MediaItem.Builder().setMediaId(id).build()).build()))
            .setPlaybackState(if (failed) Player.STATE_IDLE else if (ended) Player.STATE_ENDED else Player.STATE_READY)
            .setPlayerError(if (failed) PlaybackException("broken", null, PlaybackException.ERROR_CODE_UNSPECIFIED) else null)
            .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setPlaybackSuppressionReason(
                if (interrupted) Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS else Player.PLAYBACK_SUPPRESSION_REASON_NONE,
            )
            .setContentPositionMs { position.also { asked++ } }
            .build()

        override fun handlePrepare(): ListenableFuture<*> = Futures.immediateVoidFuture()

        override fun handleSetMediaItems(mediaItems: List<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<*> {
            id = mediaItems.single().mediaId
            position = startPositionMs
            ended = false
            return Futures.immediateVoidFuture()
        }

        override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
            position = positionMs
            return Futures.immediateVoidFuture()
        }

        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            playing = playWhenReady
            return Futures.immediateVoidFuture()
        }
    }
}
