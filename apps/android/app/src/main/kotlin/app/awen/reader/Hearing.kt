package app.awen.reader

import android.content.Context
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import app.awen.core.Times
import java.io.File

/**
 * Says a word again as the Narrator said it. It has a player of its own: moving the one of the chapter would move the
 * reading position, and show on the lock screen.
 */
internal class Hearing(private val newPlayer: () -> Player) {
    private var player: Player? = null

    /** Whether the word is sounding. */
    var sounding by mutableStateOf(false)
        private set

    /** [speed] is that of the voice: who slows it down wants the word slow too. */
    fun hear(audio: File, times: Times, speed: Float) {
        val player = player ?: newPlayer().also {
            it.addListener(Listener())
            player = it
        }
        val piece = MediaItem.ClippingConfiguration.Builder()
            .setStartPositionMs(times.startMs)
            .setEndPositionMs(times.endMs)
            .build()
        player.setMediaItem(MediaItem.Builder().setUri(audio.toUri()).setClippingConfiguration(piece).build())
        player.setPlaybackSpeed(speed)
        player.prepare()
        player.play()
    }

    fun stop() {
        player?.stop()
    }

    fun release() {
        player?.release()
        player = null
        sounding = false
    }

    private inner class Listener : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            sounding = isPlaying
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            // So that it does not keep the sound from other apps.
            if (playbackState == Player.STATE_ENDED) stop()
        }
    }
}

@OptIn(UnstableApi::class)
internal fun wordPlayer(context: Context): Player = ExoPlayer.Builder(context)
    .setAudioAttributes(SPEECH, /* handleAudioFocus = */ true)
    .setHandleAudioBecomingNoisy(true)
    .build()
