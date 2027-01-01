package app.awen.reader

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.awen.core.LookedUpWord
import app.awen.core.SavedWordId
import app.awen.core.Toggled
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * Saves words and takes them back away from the main thread, one tap after another. It belongs to the app, so that it
 * goes on when the screen is left.
 */
class Saving(
    saved: Set<SavedWordId>,
    private val change: (LookedUpWord) -> Toggled,
    private val worker: Executor = Executors.newSingleThreadExecutor(),
) {
    /** Only what is on disk. */
    private var saved by mutableStateOf(saved)

    /** The last thing that could not be done, until it is seen. */
    private var failure by mutableStateOf<Pair<SavedWordId, Toggled>?>(null)

    private val main = Handler(Looper.getMainLooper())

    fun isSaved(word: SavedWordId): Boolean = word in saved

    /** What could not be done with this word, or null. */
    fun failureOf(word: SavedWordId): Toggled? = failure?.takeIf { it.first == word }?.second

    fun toggle(word: LookedUpWord) {
        failure = null
        worker.execute {
            val result = change(word)
            main.post {
                // Also after one that could not be done, when both were asked for at once.
                failure = null
                when (result) {
                    Toggled.SAVED -> saved += word.id
                    Toggled.TAKEN_BACK -> saved -= word.id
                    Toggled.NOT_SAVED, Toggled.NOT_TAKEN_BACK -> failure = word.id to result
                }
            }
        }
    }

    /** To call when the card of a word closes. What is not known yet waits for it to open again. */
    fun forgetFailure(word: SavedWordId) {
        if (failure?.first == word) failure = null
    }
}
