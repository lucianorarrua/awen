package app.awen.reader

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import androidx.media3.test.utils.robolectric.ShadowMediaCodecConfig
import app.awen.core.ChapterState
import app.awen.core.EndedTimer
import app.awen.core.PlaybackMemory
import app.awen.core.SentencePlace
import app.awen.core.SleepUntil
import app.awen.core.wholeMinutes
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.time.Duration
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ServiceController

@RunWith(RobolectricTestRunner::class)
class PlaybackServiceTest {
    @get:Rule
    val codecs: ShadowMediaCodecConfig = ShadowMediaCodecConfig.withAllDefaultSupportedCodecs()

    private val app = RuntimeEnvironment.getApplication()
    private val component = ComponentName(app, PlaybackService::class.java)
    private var service: ServiceController<PlaybackService>? = null
    private val controllers = mutableListOf<MediaController>()

    @After
    fun stopService() {
        controllers.forEach { it.release() }
        controllers.clear()
        service?.destroy()
        service = null
    }

    @Test
    fun `a previous track button on a headset goes back 10 seconds`() {
        val controller = startAndConnect()
        controller.chooseAt(30_000)

        press(KeyEvent.KEYCODE_MEDIA_PREVIOUS)

        assertEquals(20_000L, controller.positionAfterLeaving(30_000))
    }

    @Test
    fun `a previous track button in a car goes back 10 seconds`() {
        val controller = startAndConnect()
        controller.chooseAt(30_000)

        controller.seekToPrevious()
        settle()

        assertEquals(20_000L, controller.currentPosition)
    }

    @Test
    fun `a previous track button does nothing on a file that cannot jump`() {
        val controller = startAndConnect()
        controller.choose(unseekableFile(seconds = 60))
        controller.play()
        waitUntil { controller.currentPosition > 2_000 }
        controller.pause()
        settle()
        val place = controller.currentPosition

        press(KeyEvent.KEYCODE_MEDIA_PREVIOUS)
        settle()

        // The position can still settle a little after a pause, but it cannot go back.
        assertTrue("at ${controller.currentPosition}", controller.currentPosition in place..place + 1_000)
    }

    /** Android can kill the process without stopping the service first. */
    @Test
    fun `a jump is remembered at once`() {
        startAndConnect().chooseAt(30_000)

        assertEquals(30_000L, PlaybackMemory(playbackStorage(app)).resumePoint?.positionMs)
    }

    @Test
    fun `a plain AAC file can skip forward and back`() {
        val controller = startAndConnect()
        controller.chooseAt(30_000)

        controller.seekForward()
        settle()
        assertEquals(40_000L, controller.currentPosition)

        controller.seekBack()
        settle()
        assertEquals(30_000L, controller.currentPosition)
    }

    @Test
    fun `a new service continues from the saved position when play is pressed`() {
        val audio = aacFile(seconds = 45)
        startAndConnect().chooseAt(30_000, audio)
        stopService()

        val controller = startAndConnect()
        press(KeyEvent.KEYCODE_MEDIA_PLAY)
        waitUntil { controller.isPlaying }

        assertEquals(Uri.fromFile(audio).toString(), controller.currentMediaItem?.mediaId)
        // It is already playing, so it can be a little past the saved position.
        assertTrue("at ${controller.currentPosition}", controller.currentPosition in 30_000L..31_000L)
    }

    @Test
    fun `after the app opens on a new service, skipping works before play is pressed`() {
        startAndConnect().chooseAt(30_000)
        stopService()

        startService()
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        val controller = connect()
        // The screen gets the restored audio ready. Nobody has pressed play.
        waitUntil { controller.playbackState == Player.STATE_READY }

        controller.seekForward()
        settle()
        assertEquals(40_000L, controller.currentPosition)
        controller.seekBack()
        settle()
        assertEquals(30_000L, controller.currentPosition)
        assertFalse(controller.playWhenReady)

        screen.pause().stop().destroy()
    }

    @Test
    fun `opening the app after an error does not start the audio by itself`() {
        val audio = aacFile(seconds = 45)
        startAndConnect().chooseAt(30_000, audio)
        stopService()
        assertTrue(audio.delete())
        val controller = startAndConnect()
        press(KeyEvent.KEYCODE_MEDIA_PLAY)
        waitUntil { controller.playerError != null }
        aacFile(seconds = 45)
        settle()
        val session = checkNotNull(service).get().sessions.single()
        val connected = session.connectedControllers.size

        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        waitUntil { session.connectedControllers.size > connected }
        settle()

        assertNotNull(controller.playerError)
        assertFalse(controller.isPlaying)
        // The file can be played again, so only the error was holding the audio back.
        controller.prepare()
        waitUntil { controller.isPlaying }

        screen.pause().stop().destroy()
    }

    /** With no session registered, the audio would play without a notification. */
    @Test
    fun `a service that Android restarts has its session before anything connects`() {
        val restarted = createService()

        restarted.onStartCommand(null, 0, 1)

        assertEquals(1, restarted.sessions.size)
    }

    @Test
    fun `the lock screen offers back and forward, in that order`() {
        val controller = startAndConnect()

        assertEquals(
            listOf(Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD),
            controller.mediaButtonPreferences.map { it.playerCommand },
        )
    }

    @Test
    fun `a play button starts the service when there is audio to continue`() {
        startAndConnect().chooseAt(30_000)
        stopService()
        // Playing may have started the service already, which is not what this test is about.
        shadowOf(app).clearStartedServices()

        pressWithNoService(KeyEvent.KEYCODE_MEDIA_PLAY)

        assertEquals(component, shadowOf(app).nextStartedService?.component)
    }

    @Test
    fun `a play button does not start the service when nothing is saved`() {
        pressWithNoService(KeyEvent.KEYCODE_MEDIA_PLAY)

        assertNull(shadowOf(app).nextStartedService)
    }

    @Test
    fun `a play button does not start the service when the saved position is unreadable`() {
        playbackStorage(app).write("not a saved position")

        pressWithNoService(KeyEvent.KEYCODE_MEDIA_PLAY)

        assertNull(shadowOf(app).nextStartedService)
    }

    private val library get() = (app as AwenApp).library

    /** Imports a Book with chapters 10 and 20, or replaces them, and returns their ids. */
    private fun importBook(): List<String> {
        library.import(ByteArrayInputStream(bookPackage(chapters = listOf(10, 20), contents = listOf(10, 20, 30))))
        // As the importer does once a package is in.
        (app as AwenApp).importer.listeners.toList().forEach { it() }
        return library.books().single().chapters.map { it.id }
    }

    private fun MediaController.open(id: String, position: Long = 0) {
        setMediaItem(MediaItem.Builder().setMediaId(id).setMediaMetadata(MediaMetadata.Builder().setTitle(id).build()).build(), position)
        prepare()
    }

    private fun stateOf(id: String): ChapterState = library.find(id)!!.second.state

    @Test
    fun `replacing a chapter that ended does not start it, and it stays heard`() {
        // The one after it is missing, so the audio stays at its end.
        val (_, second) = importBook()
        val controller = startAndConnect()
        controller.open(second, 9_000)
        controller.play()
        waitUntil { controller.playbackState == Player.STATE_ENDED && stateOf(second) == ChapterState.HEARD }

        importBook()
        waitUntil { controller.playbackState == Player.STATE_READY }
        settle()

        assertFalse(controller.isPlaying)
        assertFalse(controller.playWhenReady)
        assertEquals(ChapterState.HEARD, stateOf(second))
    }

    @Test
    fun `replacing a chapter that could not be played does not start it`() {
        val (first) = importBook()
        val audio = library.find(first)!!.second.audio!!
        assertTrue(audio.delete())
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.playerError != null }

        importBook()
        waitUntil { controller.playbackState == Player.STATE_READY }
        settle()

        assertNull(controller.playerError)
        assertFalse(controller.playWhenReady)
    }

    @Test
    fun `replacing the chapter that is playing goes on in the new audio`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.currentPosition > 1_000 }

        importBook()
        settle()
        waitUntil { controller.isPlaying }

        assertEquals(ChapterState.CURRENT, stateOf(first))
    }

    @Test
    fun `only audio that sounds moves the reading position`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        settle()
        controller.seekTo(5_000)
        settle()
        assertNull("opened and skipped through", library.resumeAt(first))

        controller.play()
        waitUntil { controller.currentPosition > 6_000 }
        controller.pause()
        settle()
        val place = library.resumeAt(first)!!
        // The position can still settle a little after a pause.
        assertEquals("where it stopped", controller.currentPosition.toDouble(), place.toDouble(), 500.0)

        controller.seekTo(1_000)
        settle()
        assertEquals("skipped while paused", place, library.resumeAt(first))

        controller.play()
        waitUntil { controller.isPlaying }
        settle()
        assertTrue("sounding again", library.resumeAt(first)!! < 3_000)
    }

    @Test
    fun `a new service goes on from a jump in a chapter of a Book, whose reading position stays`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.isPlaying }
        controller.pause()
        settle()
        val place = library.resumeAt(first)
        controller.seekTo(8_000)
        settle()
        stopService()

        assertEquals(8_000L, startAndConnect().currentPosition)
        assertEquals(place, library.resumeAt(first))
    }

    @Test
    fun `changing chapter keeps what was heard since the last save`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.currentPosition > 3_000 }
        assertTrue("not saved yet", library.resumeAt(first)!! < 1_000)

        controller.open(second)
        controller.pause()
        settle()

        assertTrue("at ${library.resumeAt(first)}", library.resumeAt(first)!! >= 2_500)
        assertEquals("only opened", ChapterState.UNHEARD, stateOf(second))
    }

    private fun delete(start: Int?) = assertTrue((app as AwenApp).deleter.delete(library.books().single().deletion(start)!!))

    @Test
    fun `deleting the chapter that is playing stops the voice, and what was heard of it is kept`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.currentPosition > 3_000 }
        sleep.set(SleepUntil.Minutes(10), SentencePlace(first, 10))
        settle()

        delete(10)
        settle()

        assertFalse(controller.playWhenReady)
        assertNull(controller.currentMediaItem)
        assertNull(sleep.timer)
        assertNull(PlaybackMemory(playbackStorage(app)).resumePoint)
        val book = library.books().single()
        assertEquals(ChapterState.CURRENT, book.chapters.first().state)
        assertFalse(book.chapters.first().here)
        // 3 of the 10 seconds of one chapter of three.
        assertTrue("${book.percentHeard}", book.percentHeard >= 8)

        // A chapter that is opened later waits to be played.
        controller.open(book.chapters[1].id)
        waitUntil { controller.playbackState == Player.STATE_READY }
        settle()
        assertFalse(controller.isPlaying)
    }

    @Test
    fun `deleting another chapter leaves the voice and its timer alone`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first)
        controller.play()
        waitUntil { controller.isPlaying }
        sleep.set(SleepUntil.Minutes(10), SentencePlace(first, 10))

        delete(20)
        settle()

        assertTrue(controller.isPlaying)
        assertNotNull(sleep.timer)
        assertEquals(first, PlaybackMemory(playbackStorage(app)).resumePoint?.audio)
        assertTrue(library.lacks(second))
        // And there it stops, before the one that is missing now.
        waitUntil { controller.playbackState == Player.STATE_ENDED }
        assertEquals(first, controller.currentMediaItem?.mediaId)
    }

    @Test
    fun `a chapter deleted with no service is not what play goes on with`() {
        val (first) = importBook()
        startAndConnect().open(first, 5_000)
        settle()
        stopService()
        sleep.set(SleepUntil.Minutes(10), SentencePlace(first, 10))

        delete(10)

        assertNull(sleep.timer)
        shadowOf(app).clearStartedServices()
        pressWithNoService(KeyEvent.KEYCODE_MEDIA_PLAY)
        assertNull(shadowOf(app).nextStartedService)
        assertNull(startAndConnect().currentMediaItem)
    }

    @Test
    fun `a chapter that went as the app was closed is forgotten at the next start`() {
        val (first, second) = importBook()
        val memory = PlaybackMemory(playbackStorage(app))
        memory.choose(second, "Chapter 20")
        (app as AwenApp).deleter.forgetLost()
        assertEquals(second, PlaybackMemory(playbackStorage(app)).resumePoint?.audio)

        memory.choose(first, "Chapter 10")
        library.delete(library.books().single().fingerprint, 10)
        app.deleter.forgetLost()

        assertNull(PlaybackMemory(playbackStorage(app)).resumePoint)
    }

    @Test
    fun `the notice of a timer goes with the chapter where it was set, and not with another`() {
        importBook()
        PreferencesStorage(app, "sleep", "ended").write(EndedTimer(SentencePlace(library.books().single().chapters[0].id, 10)).write())
        val sleep = Sleep(PreferencesStorage(app, "sleep", "ended"))
        val deleter = Deleter(playbackStorage(app), library, sleep)

        deleter.delete(library.books().single().deletion(20)!!)
        assertNotNull(sleep.ended)
        deleter.delete(library.books().single().deletion(null)!!)
        assertNull(sleep.ended)
    }

    private val sleep get() = (app as AwenApp).sleep

    /** Time that goes by at once for the timer, on top of what the player takes. */
    private var skipped = 0L

    private fun pass(ms: Long) {
        sleep.now = { SystemClock.elapsedRealtime() + skipped }
        skipped += ms
    }

    private val place = SentencePlace("awen:a/10", 10)

    @Test
    fun `a speed is remembered, in the range that is offered and with the same pitch`() {
        val controller = startAndConnect()
        controller.choose(aacFile(seconds = 45))

        controller.playbackParameters = PlaybackParameters(3f, 2f)
        settle()
        assertEquals(PlaybackParameters(1.5f, 1f), controller.playbackParameters)
        stopService()

        assertEquals(1.5f, startAndConnect().playbackParameters.speed)
    }

    @Test
    fun `the timer fades the voice out and stops it, and the next play is whole`() {
        val controller = startAndConnect()
        controller.choose(aacFile(seconds = 45))
        controller.play()
        waitUntil { controller.isPlaying }
        sleep.set(SleepUntil.Minutes(10), place)
        settle()
        assertEquals(1f, controller.volume)

        pass(595_000)
        waitUntil { controller.volume < 0.6f }
        assertTrue(controller.isPlaying)
        pass(5_000)
        waitUntil { !controller.playWhenReady }
        settle()

        assertEquals(1f, controller.volume)
        assertNull(sleep.timer)
        assertEquals(EndedTimer(place), sleep.ended)
        controller.play()
        waitUntil { sleep.ended == null }
    }

    @Test
    fun `the timer does not count while the voice is paused`() {
        val controller = startAndConnect()
        controller.choose(aacFile(seconds = 45))
        sleep.set(SleepUntil.Minutes(10), place)
        pass(3_600_000)
        settle()

        controller.play()
        waitUntil { controller.isPlaying }
        settle()

        assertEquals(10, wholeMinutes(sleep.timer!!.leftMs(0)))
        assertEquals(1f, controller.volume)
    }

    @Test
    fun `a timer set before playing outlives the service, which Android ends when the phone is turned`() {
        startAndConnect().choose(aacFile(seconds = 45))
        sleep.set(SleepUntil.Minutes(10), place)
        settle()
        stopService()
        pass(120_000)

        val controller = startAndConnect()
        controller.choose(aacFile(seconds = 45))
        controller.play()
        waitUntil { controller.isPlaying }
        settle()
        assertEquals(10, wholeMinutes(sleep.timer!!.leftMs(0)))

        pass(600_000)
        waitUntil { !controller.playWhenReady }
    }

    @Test
    fun `at the end of the chapter the voice stops, and the next one waits at its start`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first, 5_000)
        controller.play()
        sleep.set(SleepUntil.EndOfChapter, place)
        waitUntil { controller.volume < 0.6f }
        assertEquals(first, controller.currentMediaItem?.mediaId)
        waitUntil { controller.currentMediaItem?.mediaId == second }
        settle()

        assertFalse(controller.playWhenReady)
        assertEquals(0L, controller.currentPosition)
        assertEquals(1f, controller.volume)
        assertEquals(ChapterState.HEARD, stateOf(first))
        assertEquals(EndedTimer(place), sleep.ended)
    }

    /** The last 3 seconds are of real time, which at this speed are 1.5 of the audio. */
    @Test
    fun `at half the speed the end of the chapter fades as late as at any other`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first, 5_000)
        controller.setPlaybackSpeed(0.5f)
        controller.play()
        sleep.set(SleepUntil.EndOfChapter, place)
        waitUntil { controller.volume < 1f }

        val left = controller.duration - controller.currentPosition
        assertTrue("$left", left in 1..1_600)
    }

    @Test
    fun `a timer of minutes goes on into the next chapter`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first, 8_000)
        controller.play()
        sleep.set(SleepUntil.Minutes(10), place)
        waitUntil { controller.currentMediaItem?.mediaId == second && controller.isPlaying }
        settle()

        assertEquals(SleepUntil.Minutes(10), sleep.timer?.until)
        assertNull(sleep.ended)
        assertEquals(1f, controller.volume)
    }

    @Test
    fun `a jump back from the last seconds of the chapter brings the voice back whole`() {
        val (first) = importBook()
        val controller = startAndConnect()
        controller.open(first, 6_000)
        controller.play()
        sleep.set(SleepUntil.EndOfChapter, place)
        waitUntil { controller.volume < 0.8f }

        controller.seekTo(1_000)
        waitUntil { controller.volume == 1f && controller.isPlaying }
        settle()

        assertEquals(1f, controller.volume)
    }

    @Test
    fun `that a timer ended is told after the app was closed, until something is played`() {
        val controller = startAndConnect()
        controller.choose(aacFile(seconds = 45))
        controller.play()
        sleep.set(SleepUntil.Minutes(10), place)
        settle()
        pass(600_000)
        waitUntil { sleep.ended != null }
        fun saved() = Sleep(PreferencesStorage(app, "sleep", "ended")).ended
        assertEquals(EndedTimer(place), saved())

        // Going on from the Library does not count, and a skip after it does.
        sleep.carryOn()
        controller.play()
        waitUntil { controller.isPlaying }
        assertEquals(EndedTimer(place), saved())
        controller.seekForward()
        settle()

        assertNull(saved())
    }

    private fun startAndConnect(): MediaController {
        startService()
        return connect()
    }

    private fun startService() {
        val started = createService()
        shadowOf(app).setComponentNameAndServiceForBindService(
            component,
            started.onBind(Intent(MediaSessionService.SERVICE_INTERFACE)),
        )
    }

    private fun createService(): PlaybackService =
        Robolectric.buildService(PlaybackService::class.java).create().also { service = it }.get()

    /** As the app and the system's media controls do. */
    private fun connect(): MediaController {
        val future = MediaController.Builder(app, SessionToken(app, component)).buildAsync()
        waitUntil { future.isDone }
        return future.get().also { controllers += it }
    }

    /**
     * Lets the player finish what it was asked to do. A controller shows the result of its own
     * commands before the player has them, so waiting for a value would not prove anything.
     */
    private fun settle() = repeat(20) { tick() }

    /**
     * The player works on its own thread and schedules some of that work for later, so the
     * simulated clock has to move too. Media3's `runMainLooperUntil` leaves it still, and
     * loading then stalls now and then.
     */
    private fun tick() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
        Thread.sleep(5)
    }

    private fun waitUntil(condition: () -> Boolean) {
        val deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos()
        while (!condition()) {
            check(System.nanoTime() < deadline) { "Still waiting after 10 seconds" }
            tick()
        }
    }

    private fun MediaController.positionAfterLeaving(position: Long): Long {
        waitUntil { currentPosition != position }
        return currentPosition
    }

    @Test
    fun `it goes on with the next chapter of the Book, and stops before a missing one`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first, 9_000)
        controller.play()
        waitUntil { controller.currentMediaItem?.mediaId == second && controller.isPlaying }
        assertEquals("Chapter 20", controller.mediaMetadata.title)
        assertEquals("A Book", controller.mediaMetadata.artist)
        assertTrue(controller.mediaMetadata.artworkUri.toString().endsWith("cover.png"))

        waitUntil { controller.playbackState == Player.STATE_ENDED }
        assertEquals(second, controller.currentMediaItem?.mediaId)
    }

    @Test
    fun `skipping past the end while paused waits at the start of the next chapter, and stops before a missing one`() {
        val (first, second) = importBook()
        val controller = startAndConnect()
        controller.open(first, 5_000)
        waitUntil { controller.playbackState == Player.STATE_READY }

        controller.seekForward()
        waitUntil { controller.currentMediaItem?.mediaId == second && controller.playbackState == Player.STATE_READY }
        settle()

        assertFalse(controller.playWhenReady)
        assertEquals(0L, controller.currentPosition)
        // Nothing sounded: the one skipped does not count as heard, and the reading position does not get to the next one.
        assertEquals(listOf(ChapterState.UNHEARD, ChapterState.UNHEARD), listOf(first, second).map(::stateOf))
        // What play on the lock screen goes on with once the service was stopped.
        assertEquals(second, PlaybackMemory(playbackStorage(app)).resumePoint?.audio)

        press(KeyEvent.KEYCODE_MEDIA_PLAY)
        waitUntil { controller.isPlaying && controller.currentPosition > 0 }
        assertEquals(second, controller.currentMediaItem?.mediaId)
        controller.pause()
        settle()
        assertEquals(ChapterState.CURRENT, stateOf(second))

        controller.seekForward()
        settle()
        assertEquals(second, controller.currentMediaItem?.mediaId)
        assertEquals(controller.duration, controller.currentPosition)
    }

    /** A Book Package with 10 s of audio for each of [chapters]. */
    private fun bookPackage(chapters: List<Int>, contents: List<Int>): ByteArray {
        val sections = contents.joinToString(",") { start ->
            val chapter = if (start in chapters) {
                ""","chapter":{"text":"chapters/$start.json","audio":"chapters/$start.opus","durationMs":10000}"""
            } else {
                ""
            }
            """{"title":"Chapter $start","start":$start,"end":${start + 10},"words":100,"narrated":true$chapter}"""
        }
        val index = """{"version":1,"book":{"fingerprint":"1-${"a".repeat(64)}","title":"A Book","authors":[],""" +
            """"language":"en","cover":"cover.png"},"translationLanguage":"es","contents":[$sections]}"""
        val audio = aacFile(seconds = 10).readBytes()
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes).use { zip ->
            fun add(name: String, content: ByteArray) {
                zip.putNextEntry(ZipEntry(name))
                zip.write(content)
            }
            add("awen.json", index.toByteArray())
            add("cover.png", ByteArray(1))
            for (start in chapters) {
                add("chapters/$start.json", """{"blocks":[{"type":"text","sentences":[{"at":$start,"startMs":0}]}]}""".toByteArray())
                add("chapters/$start.opus", audio)
            }
        }
        return bytes.toByteArray()
    }

    private fun MediaController.chooseAt(position: Long, audio: File = aacFile(seconds = 45)) {
        choose(audio)
        seekTo(position)
        settle()
        assertEquals(position, currentPosition)
    }

    private fun MediaController.choose(audio: File) {
        setMediaItem(
            MediaItem.Builder()
                .setMediaId(Uri.fromFile(audio).toString())
                .setMediaMetadata(MediaMetadata.Builder().setTitle(audio.name).build())
                .build(),
        )
        prepare()
        waitUntil { playbackState == Player.STATE_READY }
    }

    private fun press(key: Int) {
        checkNotNull(service).get().onStartCommand(mediaButton(key), 0, 1)
    }

    /** A button pressed after Android stopped the service reaches the app's receiver. */
    private fun pressWithNoService(key: Int) = PlayButtonReceiver().onReceive(app, mediaButton(key))

    private fun mediaButton(key: Int): Intent = Intent(Intent.ACTION_MEDIA_BUTTON)
        .setComponent(component)
        .putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(KeyEvent.ACTION_DOWN, key))

    /**
     * A plain AAC file: ADTS frames of 1024 samples at 44.1 kHz, with no index and no length.
     *
     * The fake decoder gives no sound, so the player is ready only once it has read the whole file.
     * Media3 stops loading when 50 s are buffered: a longer file may then never be ready.
     */
    private fun aacFile(seconds: Int): File {
        require(seconds < 50) { "Media3 may stop loading a file of $seconds s before its end" }
        val payload = 100
        val length = 7 + payload
        val header = byteArrayOf(
            0xFF.toByte(),
            0xF1.toByte(),
            0x50,
            (0x40 or (length shr 11)).toByte(),
            (length shr 3).toByte(),
            (((length and 7) shl 5) or 0x1F).toByte(),
            0xFC.toByte(),
        )
        val file = File(app.cacheDir, "tone.aac")
        file.outputStream().buffered().use { out ->
            repeat(seconds * 44_100 / 1024) {
                out.write(header)
                out.write(ByteArray(payload))
            }
        }
        return file
    }

    /** A Matroska file of silence with no cues, the index that jumping in it would need. */
    private fun unseekableFile(seconds: Int): File {
        fun element(id: Long, vararg content: ByteArray): ByteArray {
            val body = content.fold(ByteArray(0), ByteArray::plus)
            val name = ByteBuffer.allocate(8).putLong(id).array().dropWhile { it == 0.toByte() }
            val size = ByteBuffer.allocate(8).putLong(body.size.toLong() or (1L shl 56)).array()
            return name.toByteArray() + size + body
        }
        fun number(id: Long, value: Long) = element(id, ByteBuffer.allocate(8).putLong(value).array())
        fun text(id: Long, value: String) = element(id, value.toByteArray())

        val track = element(
            0xAE,
            number(0xD7, 1),
            number(0x73C5, 1),
            number(0x83, 2), // audio
            text(0x86, "A_PCM/INT/LIT"),
            element(
                0xE1,
                element(0xB5, ByteBuffer.allocate(8).putDouble(8_000.0).array()),
                number(0x9F, 1),
                number(0x6264, 16),
            ),
        )
        // One block of 100 ms: track 1, its time within the cluster, a key frame, the samples.
        fun block(index: Int) = element(
            0xA3,
            byteArrayOf(0x81.toByte()),
            ByteBuffer.allocate(2).putShort((index * 100).toShort()).array(),
            byteArrayOf(0x80.toByte()),
            ByteArray(1_600),
        )
        val clusters = (0 until seconds).map { second ->
            element(0x1F43B675, number(0xE7, second * 1_000L), *Array(10, ::block))
        }
        val file = File(app.cacheDir, "silence.mka")
        file.writeBytes(
            element(0x1A45DFA3, text(0x4282, "matroska")) + element(
                0x18538067,
                element(0x1549A966, number(0x2AD7B1, 1_000_000)),
                element(0x1654AE6B, track),
                *clusters.toTypedArray(),
            ),
        )
        return file
    }
}
