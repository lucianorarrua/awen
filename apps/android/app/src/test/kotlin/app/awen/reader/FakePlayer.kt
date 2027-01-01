package app.awen.reader

import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/** A player that only remembers what it was asked. */
internal class FakePlayer : SimpleBasePlayer(Looper.getMainLooper()) {
    var id = "awen:a/0"
    var position = 0L
    var playing = false
    var ended = false
    var failed = false
    var speed = 1f

    /** What it was given last. */
    var item: MediaItem? = null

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
        .setPlaybackParameters(PlaybackParameters(speed))
        .setContentPositionMs { position.also { asked++ } }
        .build()

    override fun handleStop(): ListenableFuture<*> {
        playing = false
        return Futures.immediateVoidFuture()
    }

    override fun handleRelease(): ListenableFuture<*> = handleStop()

    override fun handlePrepare(): ListenableFuture<*> = Futures.immediateVoidFuture()

    override fun handleSetMediaItems(mediaItems: List<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<*> {
        item = mediaItems.single()
        id = mediaItems.single().mediaId
        position = startPositionMs
        ended = false
        return Futures.immediateVoidFuture()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        position = positionMs
        return Futures.immediateVoidFuture()
    }

    override fun handleSetPlaybackParameters(playbackParameters: PlaybackParameters): ListenableFuture<*> {
        speed = playbackParameters.speed
        return Futures.immediateVoidFuture()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        playing = playWhenReady
        return Futures.immediateVoidFuture()
    }
}
