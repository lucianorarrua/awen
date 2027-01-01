package app.awen.reader

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.C
import androidx.media3.common.Player
import app.awen.core.EndedTimer
import app.awen.core.SentencePlace
import app.awen.core.SleepTimer
import app.awen.core.SleepUntil
import app.awen.core.TextStorage
import app.awen.core.realMs

/**
 * The sleep timer, which the screen sets and [Sleeper] runs. It belongs to the app, so that it goes on with no screen.
 * That one ended is saved, since Android may close the app before the morning. For the main thread.
 */
class Sleep(private val storage: TextStorage, internal var now: () -> Long = SystemClock::elapsedRealtime) {
    var timer by mutableStateOf<SleepTimer?>(null)
        private set

    /** The last one that ended, until something is played. */
    var ended by mutableStateOf(EndedTimer.read(storage.read()))
        private set

    private var carriesOn = false

    /** Told of a timer that was set or cancelled. */
    internal var onSet: () -> Unit = {}

    /** Starts over, with [until] null for none. [place] is the sentence being spoken. */
    fun set(until: SleepUntil?, place: SentencePlace?) {
        forget()
        timer = until?.let { SleepTimer(it, place) }
        onSet()
    }

    /** Takes the timer away, as when the voice it was for is no longer there, and leaves what is told of the last one that ended. */
    fun cancel() {
        timer = null
        onSet()
    }

    /** Nothing is told any more of the one that ended. */
    fun forget() {
        carriesOn = false
        if (ended == null) return
        ended = null
        storage.write("")
    }

    /** The voice is about to go on by itself or from the Library, which does not count as playing something. */
    fun carryOn() {
        carriesOn = ended != null
    }

    internal fun started() {
        if (carriesOn) carriesOn = false else forget()
    }

    internal fun count(speaking: Boolean) {
        timer = timer?.at(now(), speaking)
    }

    internal fun end() {
        ended = EndedTimer(timer?.place).also { storage.write(it.write()) }
        timer = null
    }
}

/** Runs the timer of [sleep] on the [player] of the service, whatever is on the screen. */
internal class Sleeper(private val player: Player, private val sleep: Sleep) : Player.Listener {
    private val handler = Handler(Looper.getMainLooper())
    private val check = Runnable(::follow)

    fun start() {
        player.addListener(this)
        sleep.onSet = ::follow
    }

    /** The timer stays as it is. Android can end a service that has not played yet as soon as the phone is turned. */
    fun release() {
        player.removeListener(this)
        handler.removeCallbacks(check)
        sleep.onSet = {}
        sleep.count(speaking = false)
    }

    /** To call when the chapter was heard to its end, before the next one is loaded. */
    fun chapterEnded() {
        if (sleep.timer?.until == SleepUntil.EndOfChapter) stop()
    }

    private fun stop() {
        sleep.end()
        player.pause()
        follow()
    }

    /** Counts what was spoken since the last time, and makes the voice as loud as it has to be now. */
    private fun follow() {
        handler.removeCallbacks(check)
        val speaking = player.isPlaying
        sleep.count(speaking)
        val timer = sleep.timer
        if (timer == null) {
            player.volume = 1f
            return
        }
        val left = timer.leftMs(chapterLeftMs())
        // At the end of a chapter it waits for the player to get there, so that the chapter counts as heard.
        if (left == 0L && timer.until is SleepUntil.Minutes) return stop()
        player.volume = timer.volume(left)
        if (speaking) handler.postDelayed(check, if (left > timer.fadeMs) minOf(left - timer.fadeMs, COUNT_MS) else FADE_STEP_MS)
    }

    private fun chapterLeftMs(): Long {
        if (player.duration == C.TIME_UNSET) return Long.MAX_VALUE
        return realMs(player.duration - player.currentPosition, player.playbackParameters.speed)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (playWhenReady) sleep.started()
    }

    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
        // A skip from outside the app is playing something else too.
        if (reason == Player.DISCONTINUITY_REASON_SEEK && player.playWhenReady) sleep.forget()
    }

    override fun onEvents(player: Player, events: Player.Events) {
        // Not for a change of the volume, which is made here.
        val matters = events.containsAny(
            Player.EVENT_IS_PLAYING_CHANGED,
            Player.EVENT_POSITION_DISCONTINUITY,
            Player.EVENT_PLAYBACK_PARAMETERS_CHANGED,
            Player.EVENT_TIMELINE_CHANGED,
        )
        if (matters) follow()
    }

    private companion object {
        const val COUNT_MS = 1_000L
        const val FADE_STEP_MS = 50L
    }
}
