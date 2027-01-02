package app.awen.reader

import android.content.Context
import androidx.core.content.edit
import app.awen.core.TextStorage

/** Keeps one piece of text under [key], in a preferences [file] that holds nothing else. */
class PreferencesStorage(context: Context, file: String, private val key: String) : TextStorage {
    private val preferences = context.getSharedPreferences(file, Context.MODE_PRIVATE)

    override fun read(): String? = preferences.getString(key, null)

    override fun write(value: String) = preferences.edit { putString(key, value) }
}

fun playbackStorage(context: Context) = PreferencesStorage(context, "playback", "resume-point")
