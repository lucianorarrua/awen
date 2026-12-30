package app.awen.reader

import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSession.MediaItemsWithStartPosition
import app.awen.core.PlaybackMemory
import app.awen.core.ResumePoint
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * Owns the player, so that audio does not depend on any screen being open.
 *
 * Android can stop this service at any time while the audio is paused. The place reached is
 * therefore saved as it changes, and restored when the service is created again. It is a library
 * service only because Android asks for the last audio through that interface after a restart.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaLibraryService() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var memory: PlaybackMemory
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaLibrarySession

    override fun onCreate() {
        super.onCreate()
        memory = PlaybackMemory(PreferencesPlaybackStorage(this))
        // Without constant bitrate seeking, a plain AAC or MP3 file could not skip or resume.
        val extractors = DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)
        player = ExoPlayer.Builder(this, DefaultMediaSourceFactory(this, extractors))
            .setAudioAttributes(SPEECH, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .setSeekBackIncrementMs(SKIP_MS)
            .setSeekForwardIncrementMs(SKIP_MS)
            .build()
        memory.resumePoint?.let { player.setMediaItem(it.toMediaItem(), it.positionMs) }
        player.addListener(PositionSaver())
        session = MediaLibrarySession.Builder(this, SkippingPlayer(player), SessionCallback())
            .setSessionActivity(openApp())
            .setMediaButtonPreferences(
                listOf(
                    skipButton(CommandButton.ICON_SKIP_BACK_10, R.string.skip_back, Player.COMMAND_SEEK_BACK, CommandButton.SLOT_BACK),
                    skipButton(CommandButton.ICON_SKIP_FORWARD_10, R.string.skip_forward, Player.COMMAND_SEEK_FORWARD, CommandButton.SLOT_FORWARD),
                ),
            )
            .build()
        // When Android restarts a killed service, Media3 does not register the session itself, and
        // audio would play with no notification: https://github.com/androidx/media/issues/3490
        addSession(session)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        savePosition()
        session.release()
        player.release()
        super.onDestroy()
    }

    private fun savePosition() {
        val audio = player.currentMediaItem?.mediaId ?: return
        if (player.playbackState == Player.STATE_ENDED) {
            memory.finish(audio)
        } else {
            memory.reach(audio, player.currentPosition)
        }
    }

    private fun openApp(): PendingIntent = PendingIntent.getActivity(
        this,
        0,
        Intent(this, MainActivity::class.java),
        PendingIntent.FLAG_IMMUTABLE,
    )

    private fun skipButton(icon: Int, label: Int, command: Int, slot: Int): CommandButton =
        CommandButton.Builder(icon)
            .setDisplayName(getString(label))
            .setPlayerCommand(command)
            .setSlots(slot)
            .build()

    /**
     * Skips back when a headset or a car asks for the previous track. With one audio there is no
     * previous track, and Media3 would jump to the beginning and lose the listener's place. A file
     * that does not allow jumping would also restart, so there the button does nothing.
     */
    private class SkippingPlayer(player: Player) : ForwardingPlayer(player) {
        override fun seekToPrevious() {
            if (isCommandAvailable(Player.COMMAND_SEEK_BACK)) seekBack()
        }
    }

    /** Saves at every pause and jump, and regularly in between in case the process is killed. */
    private inner class PositionSaver : Player.Listener {
        private val saveRegularly = object : Runnable {
            override fun run() {
                savePosition()
                handler.postDelayed(this, SAVE_INTERVAL_MS)
            }
        }

        override fun onEvents(player: Player, events: Player.Events) {
            if (
                events.containsAny(
                    Player.EVENT_IS_PLAYING_CHANGED,
                    Player.EVENT_POSITION_DISCONTINUITY,
                    Player.EVENT_PLAYBACK_STATE_CHANGED,
                )
            ) {
                savePosition()
            }
            if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
                handler.removeCallbacks(saveRegularly)
                if (player.isPlaying) handler.postDelayed(saveRegularly, SAVE_INTERVAL_MS)
            }
        }
    }

    private inner class SessionCallback : MediaLibrarySession.Callback {
        /** The app sends only an id and a title: the audio's location does not cross processes. */
        override fun onSetMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: List<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): ListenableFuture<MediaItemsWithStartPosition> {
            val chosen = mediaItems.singleOrNull()
            if (chosen == null || controller.packageName != packageName) {
                return Futures.immediateFailedFuture(UnsupportedOperationException())
            }
            memory.choose(chosen.mediaId, chosen.mediaMetadata.title.toString())
            return resume()
        }

        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            isForPlayback: Boolean,
        ): ListenableFuture<MediaItemsWithStartPosition> = resume()

        private fun resume(): ListenableFuture<MediaItemsWithStartPosition> {
            val point = memory.resumePoint
                ?: return Futures.immediateFailedFuture(IllegalStateException("No audio chosen yet"))
            return Futures.immediateFuture(
                MediaItemsWithStartPosition(listOf(point.toMediaItem()), 0, point.positionMs),
            )
        }
    }

    private fun ResumePoint.toMediaItem(): MediaItem = MediaItem.Builder()
        .setMediaId(audio)
        .setUri(audio)
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(title)
                .setIsPlayable(true)
                .setIsBrowsable(false)
                .build(),
        )
        .build()

    private companion object {
        const val SKIP_MS = 10_000L
        const val SAVE_INTERVAL_MS = 5_000L

        /** Speech pauses for a short interruption, such as a spoken direction, instead of playing under it. */
        val SPEECH: AudioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
            .build()
    }
}
