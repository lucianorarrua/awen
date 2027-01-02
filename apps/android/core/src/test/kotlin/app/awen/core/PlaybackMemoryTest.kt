package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import java.io.File
import kotlin.test.assertEquals

/** Runs the cases every awen reader shares: docs/spec/cases/playback-position.json. */
class PlaybackMemoryTest {
    @Serializable
    private data class Case(val name: String, val steps: List<Step>, val resume: Resume?)

    @Serializable
    private data class Step(
        val `do`: String,
        val audio: String = "",
        val title: String = "",
        val positionMs: Long = 0,
    )

    @Serializable
    private data class Resume(val audio: String, val title: String, val positionMs: Long)

    private class FakeStorage : TextStorage {
        var saved: String? = null

        override fun read() = saved

        override fun write(value: String) {
            saved = value
        }
    }

    @TestFactory
    fun `shared cases`(): List<DynamicTest> {
        val file = File(System.getProperty("awen.spec.cases"), "playback-position.json")
        return Json.decodeFromString<List<Case>>(file.readText()).map { case ->
            DynamicTest.dynamicTest(case.name) { check(case) }
        }
    }

    private fun check(case: Case) {
        val storage = FakeStorage()
        var memory = PlaybackMemory(storage)
        for (step in case.steps) {
            when (step.`do`) {
                "choose" -> memory.choose(step.audio, step.title)
                "reach" -> memory.reach(step.audio, step.positionMs)
                "finish" -> memory.finish(step.audio)
                "forget" -> memory.forget(step.audio)
                "damage" -> storage.saved = "{ damaged"
                "restart" -> memory = PlaybackMemory(storage)
                else -> error("Unknown step: ${step.`do`}")
            }
        }
        val actual = memory.resumePoint?.let { Resume(it.audio, it.title, it.positionMs) }
        assertEquals(case.resume, actual)
    }
}
