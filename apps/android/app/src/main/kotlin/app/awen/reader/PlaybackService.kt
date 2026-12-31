package app.awen.reader

import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.core.net.toUri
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
import app.awen.core.Library
import app.awen.core.PlaybackMemory
import app.awen.core.ResumePoint
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.File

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
    private lateinit var library: Library
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaLibrarySession

    /** Whether the item in the player was played or skipped through. */
    private var listened = false

    override fun onCreate() {
        super.onCreate()
        memory = PlaybackMemory(PreferencesPlaybackStorage(this))
        library = (application as AwenApp).library
        // Without constant bitrate seeking, a plain AAC or MP3 file could not skip or resume.
        val extractors = DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)
        player = ExoPlayer.Builder(this, DefaultMediaSourceFactory(this, extractors))
            .setAudioAttributes(SPEECH, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .setSeekBackIncrementMs(SKIP_MS)
            .setSeekForwardIncrementMs(SKIP_MS)
            .build()
        memory.resumePoint?.let { player.setMediaItem(it.toMediaItem(), it.startMs()) }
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
        (application as AwenApp).importer.listeners += reloadReplaced
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    override fun onDestroy() {
        (application as AwenApp).importer.listeners -= reloadReplaced
        handler.removeCallbacksAndMessages(null)
        savePosition()
        session.release()
        player.release()
        super.onDestroy()
    }

    private fun savePosition() {
        val item = player.currentMediaItem ?: return
        val ended = player.playbackState == Player.STATE_ENDED
        if (ended) {
            memory.finish(item.mediaId)
        } else {
            memory.reach(item.mediaId, player.currentPosition)
        }
        // A chapter that was only looked at does not move the reading position of its Book.
        val file = item.localConfiguration?.uri?.path
        if (listened && file != null) library.reach(item.mediaId, File(file), player.currentPosition, ended)
    }

    /** An import can replace the audio of the chapter in the player, whose old file is then gone. */
    private val reloadReplaced: () -> Unit = reload@{
        val item = player.currentMediaItem ?: return@reload
        val audio = library.find(item.mediaId)?.second?.audio ?: return@reload
        if (item.localConfiguration?.uri == audio.toUri()) return@reload
        val point = memory.resumePoint?.takeIf { it.audio == item.mediaId } ?: return@reload
        player.setMediaItem(point.toMediaItem(), library.resumeAt(point.audio) ?: 0)
        player.prepare()
    }

    /** The reading position when the Book is in this chapter, which outlives a new narration. */
    private fun ResumePoint.startMs(): Long = library.resumeAt(audio) ?: positionMs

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

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            listened = false
        }

        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK) listened = true
        }

        override fun onEvents(player: Player, events: Player.Events) {
            // Set here, after a new item has cleared it.
            if (player.isPlaying) listened = true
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
            if (startPositionMs != C.TIME_UNSET) memory.reach(chosen.mediaId, startPositionMs)
            val point = memory.resumePoint!!
            return Futures.immediateFuture(MediaItemsWithStartPosition(listOf(point.toMediaItem()), 0, point.positionMs))
        }

        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            isForPlayback: Boolean,
        ): ListenableFuture<MediaItemsWithStartPosition> {
            val point = memory.resumePoint
                ?: return Futures.immediateFailedFuture(IllegalStateException("No audio chosen yet"))
            return Futures.immediateFuture(
                MediaItemsWithStartPosition(listOf(point.toMediaItem()), 0, point.startMs()),
            )
        }
    }

    /** A chapter of the Library is saved by its id, and its file is looked up each time. */
    private fun ResumePoint.toMediaItem(): MediaItem {
        val found = library.find(audio)
        return MediaItem.Builder()
            .setMediaId(audio)
            .setUri(found?.second?.audio?.toUri() ?: audio.toUri())
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setArtist(found?.first?.title)
                    .setIsPlayable(true)
                    .setIsBrowsable(false)
                    .build(),
            )
            .build()
    }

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
