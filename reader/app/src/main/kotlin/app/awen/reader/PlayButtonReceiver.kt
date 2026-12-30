package app.awen.reader

import android.content.Context
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver
import app.awen.core.PlaybackMemory

/**
 * Lets the lock screen and headset buttons start playback after Android stopped the service.
 *
 * Android kills an app that is started this way and then plays nothing, so the press is ignored
 * when there is no audio to continue.
 */
@OptIn(UnstableApi::class)
class PlayButtonReceiver : MediaButtonReceiver() {
    override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean =
        PlaybackMemory(PreferencesPlaybackStorage(context)).resumePoint != null
}
