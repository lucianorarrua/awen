package app.awen.reader

import android.content.ComponentName
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.click
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import app.awen.core.After
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.Sentence
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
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

/** What the reading screen does, with a player that only remembers what it was asked. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp-xhdpi")
class ReadingScreenTest {
    private val compose = createAndroidComposeRule<ComponentActivity>()

    private val activity = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
        }
    }

    @get:Rule
    val rules: TestRule = RuleChain.outerRule(activity).around(compose)

    private val player = FakePlayer()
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
    private var opened: String? = null

    private fun show() {
        compose.setContent { ReadingScreen(player, { reading }, null, onLibrary = {}, onBook = { opened = it }) }
        compose.waitForIdle()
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
        sentence(3).assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Being spoken"))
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

        compose.onNode(hasText("Play")).performClick()
        settle()

        compose.onNode(bar).assertDoesNotExist()
        compose.onNode(hasText("Pause")).assertIsDisplayed()
    }

    @Test
    fun `at a missing chapter it says which one, and leads to the Book`() {
        show()

        compose.onNode(hasText("The Pool of Tears is not on this phone yet", substring = true)).assertExists()
        compose.onNode(hasText("Go to the Library")).performClick()
        compose.waitForIdle()

        assertEquals("1-a", opened)
    }

    private class FakePlayer : SimpleBasePlayer(Looper.getMainLooper()) {
        var position = 0L
        var playing = false

        override fun getState(): State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(listOf(MediaItemData.Builder("chapter").setMediaItem(MediaItem.Builder().setMediaId("awen:a/0").build()).build()))
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setContentPositionMs(position)
            .build()

        override fun handlePrepare(): ListenableFuture<*> = Futures.immediateVoidFuture()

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
