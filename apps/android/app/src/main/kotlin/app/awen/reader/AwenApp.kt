package app.awen.reader

import android.app.Application
import app.awen.core.Library
import java.io.File

class AwenApp : Application() {
    lateinit var library: Library
        private set
    lateinit var importer: Importer
        private set

    override fun onCreate() {
        super.onCreate()
        library = Library(File(filesDir, "library"), dimOf = ::coverDim)
        // Before any import can start, what a previous one left halfway is removed.
        library.cleanUp()
        importer = Importer(this, library)
    }
}
