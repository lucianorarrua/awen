package app.awen.reader

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.OpenDocument
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture

class MainActivity : ComponentActivity() {
    private var connection: ListenableFuture<MediaController>? = null
    private var controller by mutableStateOf<MediaController?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val picker = rememberLauncherForActivityResult(OpenDocument()) { uri -> uri?.let(::play) }
            MaterialTheme {
                Surface {
                    PlayerScreen(controller, onChooseAudio = { picker.launch(AUDIO_TYPES) })
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        connect()
    }

    /** Android cannot stop the service while a screen is connected to it. */
    override fun onStop() {
        controller = null
        connection?.let(MediaController::releaseFuture)
        connection = null
        super.onStop()
    }

    private fun connect() {
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        connection = MediaController.Builder(this, token).buildAsync()
        whenConnected {
            // A restored audio is not open yet, and cannot be skipped until it is.
            // After an error, preparing could start the audio without anyone pressing play.
            if (it.playbackState == Player.STATE_IDLE && it.playerError == null) it.prepare()
            controller = it
        }
    }

    private fun play(audio: Uri) {
        // Without this the app could no longer open the file after a restart.
        contentResolver.takePersistableUriPermission(audio, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val item = MediaItem.Builder()
            .setMediaId(audio.toString())
            .setMediaMetadata(MediaMetadata.Builder().setTitle(titleOf(audio)).build())
            .build()
        // The file picker covers this screen, so its answer can arrive before the player is connected.
        whenConnected {
            it.setMediaItem(item)
            it.prepare()
            it.play()
        }
    }

    /** Does nothing if the screen is left before the connection is ready. */
    private fun whenConnected(action: (MediaController) -> Unit) {
        val future = connection ?: return
        future.addListener(
            { if (connection === future) action(future.get()) },
            ContextCompat.getMainExecutor(this),
        )
    }

    private fun titleOf(audio: Uri): String =
        contentResolver.query(audio, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
            ?: getString(R.string.untitled)

    private companion object {
        /** Some phones report Opus files as application/ogg. */
        val AUDIO_TYPES = arrayOf("audio/*", "application/ogg")
    }
}
