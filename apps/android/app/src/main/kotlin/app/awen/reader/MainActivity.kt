package app.awen.reader

import android.content.ComponentName
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.OpenDocument
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.awen.core.Book
import app.awen.core.Chapter
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private var connection: ListenableFuture<MediaController>? = null
    private var controller by mutableStateOf<MediaController?>(null)

    /** Counts the times the screen was shown again, when the Library may have changed. */
    private var shown by mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // The dock is dark in both themes, so the icons of the navigation bar have to be light.
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = false
        setContent { Screens() }
    }

    @Composable
    private fun Screens() {
        val app = application as AwenApp
        val importing = app.importer.state
        val dark = isDark(app.settings.current.theme)
        // Again after the system changes its own theme, which makes the screen anew.
        LaunchedEffect(dark) {
            WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !dark
        }
        var openBook by rememberSaveable { mutableStateOf<String?>(null) }
        var reading by rememberSaveable { mutableStateOf(false) }
        // Read again while on screen, since listening moves the reading position.
        var tick by remember { mutableIntStateOf(0) }
        LaunchedEffect(Unit) {
            while (true) {
                delay(REFRESH_MS)
                tick++
            }
        }
        val result = (importing as? ImportState.Finished)?.result
        val books = remember(shown, tick, result, reading, openBook) { app.library.books() }
        val book = books.find { it.fingerprint == openBook }
        val picker = rememberLauncherForActivityResult(OpenDocument()) { uri -> uri?.let(app.importer::start) }
        // A .awen file has no registered type, so every file has to be offered.
        val pick = { picker.launch(arrayOf("*/*")) }

        // What an import ended in is told until it is closed.
        val told = importing != null && importing !is ImportState.Running
        BackHandler(enabled = reading || book != null || told) {
            when {
                reading -> reading = false
                told -> app.importer.dismiss()
                else -> openBook = null
            }
        }
        if (reading) {
            ReadingScreen(
                controller,
                load = { withContext(Dispatchers.IO) { app.library.reading(it) } },
                version = result,
                saving = app.saving,
                settings = app.settings,
                sleep = app.sleep,
                onLibrary = { reading = false },
                onBook = {
                    openBook = it
                    reading = false
                },
            )
            return
        }
        LibraryScreen(
            books,
            book,
            importing,
            app.settings.current,
            LibraryActions(
                openBook = { openBook = it.fingerprint },
                openLibrary = { openBook = null },
                openChapter = { of, chapter ->
                    openChapter(of, chapter, app.library.resumeAt(chapter.id) ?: 0, play = false)
                    reading = true
                },
                carryOn = { of, next ->
                    openChapter(of, next.chapter, next.positionMs, play = true)
                    reading = true
                },
                pickPackage = { pick() },
                cancelImport = app.importer::cancel,
                closeImport = app.importer::dismiss,
                retryImport = { (importing as? ImportState.Finished)?.file?.let(app.importer::start) },
                openImported = {
                    openBook = it.fingerprint
                    app.importer.dismiss()
                },
                delete = { deletion -> app.deleter.delete(deletion).also { tick++ } },
            ),
            sounding = sounding(controller),
        )
    }

    /** The chapter in which the voice is speaking, if it is. */
    @OptIn(UnstableApi::class)
    @Composable
    private fun sounding(player: Player?): String? {
        // Held for a moment, as while a screen reader speaks, it is still sounding.
        fun now() = player?.currentMediaItem?.mediaId?.takeIf { !Util.shouldShowPlayButton(player, false) }
        var id by remember(player) { mutableStateOf(now()) }
        DisposableEffect(player) {
            val listener = object : Player.Listener {
                override fun onEvents(player: Player, events: Player.Events) {
                    id = now()
                }
            }
            player?.addListener(listener)
            id = now()
            onDispose { player?.removeListener(listener) }
        }
        return id
    }

    override fun onStart() {
        super.onStart()
        shown++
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

    /**
     * A chapter that is already in the player stays where it is, so that nothing is interrupted.
     * Going on with one that is paused is from the reading position, and not from where it was
     * skipped to since.
     */
    private fun openChapter(book: Book, chapter: Chapter, positionMs: Long, play: Boolean) = whenConnected {
        val loaded = it.currentMediaItem?.mediaId == chapter.id &&
            it.playerError == null && it.playbackState != Player.STATE_ENDED
        if (!loaded) {
            it.setMediaItem(chapterItem(chapter.id, chapter.title, book.title), positionMs)
            it.prepare()
            if (!play) it.pause()
        } else if (play && !it.playWhenReady) {
            // Asked for again, since the Library on screen can be a few seconds old.
            it.seekTo((application as AwenApp).library.resumeAt(chapter.id) ?: positionMs)
        }
        // Going on is not yet an order from the reading screen: what happened at night is still told there.
        if (play && !it.playWhenReady) (application as AwenApp).sleep.carryOn()
        if (play) it.play()
    }

    /** Does nothing if the screen is left before the connection is ready. */
    private fun whenConnected(action: (MediaController) -> Unit) {
        val future = connection ?: return
        future.addListener(
            { if (connection === future) action(future.get()) },
            ContextCompat.getMainExecutor(this),
        )
    }

    private companion object {
        const val REFRESH_MS = 2_000L
    }
}
