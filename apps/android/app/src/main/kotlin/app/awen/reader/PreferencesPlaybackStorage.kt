package app.awen.reader

import android.content.Context
import androidx.core.content.edit
import app.awen.core.PlaybackStorage

class PreferencesPlaybackStorage(context: Context) : PlaybackStorage {
    private val preferences = context.getSharedPreferences("playback", Context.MODE_PRIVATE)

    override fun read(): String? = preferences.getString(KEY, null)

    override fun write(value: String) = preferences.edit { putString(KEY, value) }

    private companion object {
        const val KEY = "resume-point"
    }
}
