package app.awen.reader

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.awen.core.Settings
import app.awen.core.TextStorage

/** What the reader chose. It is saved as it changes, and the screens that read it follow. For the main thread. */
class SettingsStore(private val storage: TextStorage) {
    var current by mutableStateOf(Settings.read(storage.read()))
        private set

    fun change(how: Settings.() -> Settings) {
        val next = current.how()
        if (next == current) return
        current = next
        storage.write(next.write())
    }
}
