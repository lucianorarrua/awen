package app.awen.reader

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Looper
import android.provider.OpenableColumns
import app.awen.core.ImportResult
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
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
        val deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos()
        while (importer.state !is ImportState.Finished) {
            check(System.nanoTime() < deadline) { "Still importing after 10 seconds" }
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }

        assertEquals(ImportState.Finished(file, "a.awen", ImportResult.Damaged), importer.state)
        assertNotEquals(null, provider.asked)
        assertNotEquals(Looper.getMainLooper().thread, provider.asked)
    }
}
