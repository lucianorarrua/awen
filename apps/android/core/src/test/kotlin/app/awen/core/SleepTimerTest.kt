package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import java.io.File
import kotlin.test.assertEquals

/** Runs the cases every awen reader shares: docs/spec/cases/sleep-timer.json. */
class SleepTimerTest {
    @Serializable
    private data class Case(
        val name: String,
        val choose: String,
        val steps: List<Step>,
        val speed: Float = 1f,
        /** What was left of the chapter when it was chosen, in its audio. */
        val chapterMs: Long,
        val expect: Expected,
    )

    @Serializable
    private data class Step(val `do`: String, val ms: Long)

    @Serializable
    private data class Expected(val minutes: Int, val volume: Float, val ended: Boolean)

    @TestFactory
    fun `shared cases`(): List<DynamicTest> {
        val file = File(System.getProperty("awen.spec.cases"), "sleep-timer.json")
        return Json.decodeFromString<List<Case>>(file.readText()).map { case ->
            DynamicTest.dynamicTest(case.name) { check(case) }
        }
    }

    private fun check(case: Case) {
        var now = 7_000L
        var chapterLeft = case.chapterMs
        val until = if (case.choose == "chapter") SleepUntil.EndOfChapter else SleepUntil.Minutes(case.choose.toInt())
        var timer = SleepTimer(until)
        for (step in case.steps) {
            timer = timer.at(now, speaking = step.`do` == "play")
            when (step.`do`) {
                "play" -> chapterLeft -= (step.ms * case.speed).toLong()
                "back" -> chapterLeft += step.ms
                "wait" -> {}
                else -> error("Unknown step: ${step.`do`}")
            }
            if (step.`do` != "back") now += step.ms
            timer = timer.at(now, speaking = false)
        }
        val left = timer.leftMs((chapterLeft / case.speed).toLong())
        assertEquals(case.expect, Expected(wholeMinutes(left), timer.volume(left), left <= 0))
    }
}
