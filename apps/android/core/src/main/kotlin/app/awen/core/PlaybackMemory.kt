package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/** Keeps one piece of text after the app closes or the phone restarts. */
interface PlaybackStorage {
    fun read(): String?

    fun write(value: String)
}

@Serializable
data class ResumePoint(val audio: String, val title: String, val positionMs: Long)

/** Remembers what was playing and where, so that playback continues from there. */
class PlaybackMemory(private val storage: PlaybackStorage) {
    var resumePoint: ResumePoint? = storage.read()?.let(::decode)
        private set

    fun choose(audio: String, title: String) = save(ResumePoint(audio, title, positionMs = 0))

    fun reach(audio: String, positionMs: Long) {
        val current = resumePoint?.takeIf { it.audio == audio } ?: return
        save(current.copy(positionMs = positionMs))
    }

    fun finish(audio: String) = reach(audio, positionMs = 0)

    private fun save(point: ResumePoint) {
        resumePoint = point
        storage.write(Json.encodeToString(point))
    }

    private fun decode(saved: String): ResumePoint? = try {
        Json.decodeFromString<ResumePoint>(saved)
    } catch (_: SerializationException) {
        null
    }
}
