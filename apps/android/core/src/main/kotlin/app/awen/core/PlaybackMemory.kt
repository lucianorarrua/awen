package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/** Keeps one piece of text after the app closes or the phone restarts. */
interface TextStorage {
    fun read(): String?

    fun write(value: String)
}

/** [file] is the one that [positionMs] was reached in, for an audio whose file can be replaced. */
@Serializable
data class ResumePoint(val audio: String, val title: String, val positionMs: Long, val file: String? = null)

/** Remembers what was playing and where, so that playback continues from there. */
class PlaybackMemory(private val storage: TextStorage) {
    var resumePoint: ResumePoint? = storage.read()?.let(::decode)
        private set

    fun choose(audio: String, title: String) = save(ResumePoint(audio, title, positionMs = 0))

    fun reach(audio: String, positionMs: Long, file: String? = null) {
        val current = resumePoint?.takeIf { it.audio == audio } ?: return
        save(current.copy(positionMs = positionMs, file = file))
    }

    fun finish(audio: String) = reach(audio, positionMs = 0)

    /** The audio is not there any more. Any other stays. */
    fun forget(audio: String) {
        if (resumePoint?.audio != audio) return
        resumePoint = null
        storage.write("")
    }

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
