package app.awen.reader

import android.app.Application
import app.awen.core.Library
import app.awen.core.SavedWords
import java.io.File

class AwenApp : Application() {
    lateinit var library: Library
        private set
    lateinit var importer: Importer
        private set
    lateinit var saving: Saving
        private set

    lateinit var settings: SettingsStore
        private set
    lateinit var sleep: Sleep
        private set
    lateinit var deleter: Deleter
        private set

    override fun onCreate() {
        super.onCreate()
        library = Library(File(filesDir, "library"), dimOf = ::coverDim)
        // Before any import can start, what a previous one left halfway is removed.
        library.cleanUp()
        importer = Importer(this, library)
        // Beside the Library and not in it, since they outlive their Books.
        val words = SavedWords(File(filesDir, "saved-words"), library)
        words.cleanUp()
        saving = Saving(words.all.map { it.id }.toSet(), words::toggle)
        settings = SettingsStore(PreferencesStorage(this, "settings", "settings"))
        sleep = Sleep(PreferencesStorage(this, "sleep", "ended"))
        deleter = Deleter(playbackStorage(this), library, sleep)
        deleter.forgetLost()
    }
}
