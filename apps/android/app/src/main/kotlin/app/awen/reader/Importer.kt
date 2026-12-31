package app.awen.reader

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.awen.core.ImportResult
import app.awen.core.Library
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

sealed interface ImportState {
    val file: Uri
    val name: String

    data class Running(override val file: Uri, override val name: String, val read: Long, val size: Long?) : ImportState

    data class Finished(override val file: Uri, override val name: String, val result: ImportResult) : ImportState
}

/** Runs one import at a time. It belongs to the app, so that it goes on when the screen is left. */
class Importer(private val context: Context, private val library: Library) {
    /** Null when there is nothing to tell. */
    var state by mutableStateOf<ImportState?>(null)
        private set

    /** Called on the main thread after an import changed the Library. */
    val listeners = mutableSetOf<() -> Unit>()

    private val main = Handler(Looper.getMainLooper())
    private var cancelled = AtomicBoolean()

    fun start(file: Uri) {
        if (state is ImportState.Running) return
        // A provider can fail here too, and the import then tells why.
        val (name, size) = runCatching { describe(file) }.getOrDefault(file.lastPathSegment.orEmpty() to null)
        val running = ImportState.Running(file, name, read = 0, size = size)
        state = running
        val cancel = AtomicBoolean()
        cancelled = cancel
        thread(name = "import") {
            var reported = 0L
            val result = try {
                (context.contentResolver.openInputStream(file) ?: throw IOException()).use { input ->
                    library.import(input, size, isCancelled = cancel::get, onProgress = { read ->
                        // Often enough for the bar to move, and no more.
                        if (read - reported >= PROGRESS_STEP) {
                            reported = read
                            main.post { if (cancelled === cancel && state is ImportState.Running) state = running.copy(read = read) }
                        }
                    })
                }
            } catch (_: IOException) {
                ImportResult.Damaged
            } catch (_: RuntimeException) {
                // Whatever another app's provider throws, such as a revoked permission.
                ImportResult.Damaged
            }
            main.post {
                state = if (result == ImportResult.Cancelled) null else ImportState.Finished(file, name, result)
                if (result is ImportResult.Imported) listeners.toList().forEach { it() }
            }
        }
    }

    fun cancel() = cancelled.set(true)

    fun dismiss() {
        if (state is ImportState.Finished) state = null
    }

    private fun describe(file: Uri): Pair<String, Long?> {
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        context.contentResolver.query(file, columns, null, null, null)?.use {
            if (it.moveToFirst()) {
                val name = it.getString(0) ?: file.lastPathSegment.orEmpty()
                return name to if (it.isNull(1)) null else it.getLong(1)
            }
        }
        return file.lastPathSegment.orEmpty() to null
    }

    private companion object {
        const val PROGRESS_STEP = 512L * 1024
    }
}
