package app.awen.reader

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Looper
import android.provider.OpenableColumns
import app.awen.core.ImportResult
import java.io.InputStream
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class ImporterTest {
    /** Knows the name of its file, and cannot open it. */
    class Provider : ContentProvider() {
        @Volatile
        var asked: Thread? = null

        override fun onCreate() = true

        override fun query(uri: Uri, columns: Array<String>?, where: String?, values: Array<String>?, order: String?): Cursor {
            asked = Thread.currentThread()
            return MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).apply { addRow(arrayOf<Any>("a.awen", 5L)) }
        }

        override fun getType(uri: Uri): String? = null

        override fun insert(uri: Uri, values: ContentValues?): Uri? = null

        override fun delete(uri: Uri, where: String?, values: Array<String>?) = 0

        override fun update(uri: Uri, values: ContentValues?, where: String?, more: Array<String>?) = 0
    }

    @Test
    fun `the provider of a file is not waited for on the main thread`() {
        val provider = Robolectric.buildContentProvider(Provider::class.java).create("app.awen.test").get()
        val importer = (RuntimeEnvironment.getApplication() as AwenApp).importer
        val file = Uri.parse("content://app.awen.test/1")

        importer.start(file)
        waitUntil { importer.state is ImportState.Finished }

        assertEquals(ImportState.Finished(file, "a.awen", ImportResult.Damaged), importer.state)
        assertNotEquals(null, provider.asked)
        assertNotEquals(Looper.getMainLooper().thread, provider.asked)
    }

    private fun waitUntil(condition: () -> Boolean) {
        val deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos()
        while (!condition()) {
            check(System.nanoTime() < deadline) { "Still waiting after 10 seconds" }
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
    }

    @Test
    fun `cancelling shows at once, before the import has stopped`() {
        val app = RuntimeEnvironment.getApplication() as AwenApp
        val file = Uri.parse("content://app.awen.slow/1")
        val reading = CountDownLatch(1)
        val release = CountDownLatch(1)
        // A read that lasts until the test says so.
        shadowOf(app.contentResolver).registerInputStream(file, object : InputStream() {
            override fun read(): Int {
                reading.countDown()
                release.await()
                return -1
            }
        })
        app.importer.start(file)
        assertTrue(reading.await(10, TimeUnit.SECONDS))

        app.importer.cancel()
        assertTrue((app.importer.state as ImportState.Running).cancelling)
        // The name arrives after it, and does not bring "Cancel" back.
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue((app.importer.state as ImportState.Running).cancelling)

        release.countDown()
        // It was at the end of the file, so what it tells is what happened, and not that it was cancelled.
        waitUntil { app.importer.state !is ImportState.Running }
        assertEquals(ImportResult.Damaged, (app.importer.state as ImportState.Finished).result)
        app.importer.cancel()
        assertTrue(app.importer.state is ImportState.Finished)
    }
}
