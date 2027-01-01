package app.awen.reader

import app.awen.core.Deletion
import app.awen.core.Library
import app.awen.core.PlaybackMemory
import app.awen.core.TextStorage
import kotlin.concurrent.thread

/** Deletes from the phone, once nothing else points to what goes. For the main thread. */
class Deleter(private val playback: TextStorage, private val library: Library, private val sleep: Sleep) {
    /** Told the ids of the chapters that are about to go, so that whoever plays one lets go of it. */
    val listeners = mutableSetOf<(Set<String>) -> Unit>()

    /** Returns false when nothing could be deleted. */
    fun delete(deletion: Deletion): Boolean {
        // Before anything is deleted: the last seconds heard are saved as the chapter leaves the player, and a file that is
        // open does not free its space.
        listeners.toList().forEach { it(deletion.ids) }
        // With no service there is no player, but what it would go on with is saved.
        val memory = PlaybackMemory(playback)
        memory.resumePoint?.audio?.takeIf { it in deletion.ids }?.let {
            memory.forget(it)
            sleep.cancel()
        }
        if (sleep.ended?.place?.chapter in deletion.ids) sleep.forget()
        return library.delete(deletion.book.fingerprint, deletion.chapter?.start) { thread(name = "delete", block = it) }
    }

    /** Forgets what was playing if its chapter is gone, as when the app was closed in the middle. Before anything can play it. */
    fun forgetLost() {
        val memory = PlaybackMemory(playback)
        memory.resumePoint?.audio?.takeIf(library::lacks)?.let(memory::forget)
    }
}
