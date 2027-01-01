package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory
import java.io.File
import kotlin.test.assertEquals

/** Runs the cases every awen reader shares: docs/spec/cases/settings.json. */
class SettingsTest {
    @Serializable
    private data class Case(val name: String, val suggests: String? = null, val steps: List<Step>, val expect: Expected)

    @Serializable
    private data class Step(val `do`: String, val to: String = "", val book: String = "book")

    /** [own] is whether the Book has the look it would have with nothing chosen. */
    @Serializable
    private data class Expected(
        val speed: Float,
        val textSize: Int,
        val theme: String,
        val binding: String,
        val palette: String,
        val own: Boolean,
    )

    @TestFactory
    fun `shared cases`(): List<DynamicTest> {
        val file = File(System.getProperty("awen.spec.cases"), "settings.json")
        return Json.decodeFromString<List<Case>>(file.readText()).map { case ->
            DynamicTest.dynamicTest(case.name) { check(case) }
        }
    }

    private fun check(case: Case) {
        var suggests = case.suggests
        var saved: String? = null
        var settings = Settings.read(null)
        for (step in case.steps) {
            settings = when (step.`do`) {
                "speed" -> settings.withSpeed(step.to.toFloat())
                "textSize" -> settings.withTextSize(step.to.toInt())
                "theme" -> settings.withTheme(Theme.entries.single { it.id == step.to })
                "binding" -> settings.withBinding(Binding.entries.single { it.id == step.to }, step.book, suggests)
                "palette" -> settings.withPalette(PaletteName.entries.single { it.id == step.to }, step.book, suggests)
                "own" -> settings.withOwnLook(step.book)
                "suggest" -> settings.also { suggests = step.to }
                "damage" -> settings.also { saved = "{ damaged" }
                "restart" -> Settings.read(saved ?: settings.write())
                else -> error("Unknown step: ${step.`do`}")
            }
        }
        val look = settings.look("book", suggests)
        val actual = Expected(settings.speed, settings.textSize, settings.theme.id, look.binding.id, look.palette.id, look == Look.suggested(suggests))
        assertEquals(case.expect, actual)
    }

    @Test
    fun `what a newer or an older reader saved counts as far as it is known`() {
        val saved = """{"speed":9,"textSize":21,"theme":"sepia","looks":{"book":{"binding":"velvet","palette":"heather"}},"more":1}"""

        val settings = Settings.read(saved)

        assertEquals(Settings(speed = 1.5f, textSize = 20), settings.copy(chosen = emptyMap()))
        assertEquals(Look(Binding.RULED, PaletteName.HEATHER), settings.look("book", null))
    }
}
