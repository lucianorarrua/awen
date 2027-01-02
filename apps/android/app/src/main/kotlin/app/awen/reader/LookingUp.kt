package app.awen.reader

import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import app.awen.core.SentencePlace
import app.awen.core.Span
import kotlin.math.abs

/** A word or an expression that was looked up, by where each of its words is in the text of its sentence. */
internal data class LookedUp(val place: SentencePlace, val words: List<Span>)

/** An image of a chapter: its [block], and the [number] among those of that block. */
internal data class ImagePlace(val chapter: String, val block: Int, val number: Int = 0)

/** What is open on top of the dock: one thing at a time, and one closes another. */
internal sealed interface OnDock {
    /** The card of a word. [touched] is the word of the expression that was asked for. */
    data class Card(val word: LookedUp, val touched: Span) : OnDock

    /** What one of the controls of the dock offers. The voice goes on meanwhile. */
    enum class Choices : OnDock { SPEED, SLEEP }

    /** The settings, which cover the dock. */
    data object Settings : OnDock
}

/**
 * What the reader is looking up: a word, a sentence or both, or an image. The voice stops for the first that opens,
 * and goes on when the last one closes, if it was speaking.
 */
internal class LookingUp(
    onDock: MutableState<OnDock?>,
    translation: MutableState<SentencePlace?>,
    resume: MutableState<Boolean>,
    heldAt: MutableState<Long>,
    cardTakesFocus: MutableState<Boolean>,
    enlarged: MutableState<ImagePlace?>,
    imageTakesFocus: MutableState<Boolean>,
) {
    var onDock by onDock

    /** Whether the card was opened without a touch. Then the focus goes to it, and back to its sentence when it closes. */
    var cardTakesFocus by cardTakesFocus

    /** The sentence whose translation is open. */
    var translation by translation

    /** The image that is shown whole, over all the rest. */
    var enlarged by enlarged

    /** Whether the image was opened without a touch. Then the focus goes back to what it came from. */
    var imageTakesFocus by imageTakesFocus

    private var resume by resume

    /** Where the voice was as the first one opened. */
    private var heldAt by heldAt

    val card get() = onDock as? OnDock.Card
    val choices get() = onDock as? OnDock.Choices
    val tuning get() = onDock == OnDock.Settings

    /** Whether the voice stops for what is open. */
    val open get() = card != null || translation != null || enlarged != null

    /** Whether the voice only waits for this to be closed. */
    val interrupts get() = open && resume

    /** To call before opening something, with whether the voice is [speaking] and where. */
    fun begin(speaking: Boolean, positionMs: Long) {
        if (open) return
        resume = speaking
        heldAt = positionMs
    }

    /** Whether the voice was used since, as on the lock screen while nobody looked at this one. */
    fun leftBehind(positionMs: Long) = open && abs(positionMs - heldAt) > SETTLE_MS

    /** To call after closing something. Whether the voice has to go on. */
    fun end(): Boolean = (resume && !open).also { if (it) resume = false }

    /** Closes all that was looked up and leaves the voice as it is. */
    fun forget() {
        if (card != null) onDock = null
        translation = null
        enlarged = null
        resume = false
        cardTakesFocus = false
    }
}

/** It stays while the screen is made again, as after a rotation. */
@Composable
internal fun rememberLookingUp() = LookingUp(
    rememberSaveable(stateSaver = OnDockSaver) { mutableStateOf(null) },
    rememberSaveable(stateSaver = PlaceSaver) { mutableStateOf(null) },
    rememberSaveable { mutableStateOf(false) },
    rememberSaveable { mutableLongStateOf(0) },
    rememberSaveable { mutableStateOf(false) },
    rememberSaveable(stateSaver = ImageSaver) { mutableStateOf(null) },
    rememberSaveable { mutableStateOf(false) },
)

/** A voice that is paused can still move a little. */
private const val SETTLE_MS = 1_000

private val PlaceSaver = listSaver<SentencePlace?, Any>(
    save = { place -> place?.let { listOf(it.chapter, it.at) }.orEmpty() },
    restore = { SentencePlace(it[0] as String, it[1] as Int) },
)

private val ImageSaver = listSaver<ImagePlace?, Any>(
    save = { place -> place?.let { listOf(it.chapter, it.block, it.number) }.orEmpty() },
    restore = { ImagePlace(it[0] as String, it[1] as Int, it[2] as Int) },
)

// What is open, before what else has to be saved of it. A card has the chapter of its word there.
private const val SETTINGS = "SETTINGS"
private const val CHOICES = "CHOICES"

private val OnDockSaver = listSaver<OnDock?, Any>(
    save = { open ->
        when (open) {
            is OnDock.Card -> listOf(open.word.place.chapter, open.word.place.at) +
                (listOf(open.touched) + open.word.words).flatMap { listOf(it.from, it.to) }
            is OnDock.Choices -> listOf(CHOICES, open.name)
            OnDock.Settings -> listOf(SETTINGS)
            null -> emptyList()
        }
    },
    restore = restore@{ saved ->
        if (saved.firstOrNull() == SETTINGS) return@restore OnDock.Settings
        if (saved.firstOrNull() == CHOICES) return@restore OnDock.Choices.valueOf(saved[1] as String)
        val spans = saved.drop(2).chunked(2) { Span(it[0] as Int, it[1] as Int) }
        OnDock.Card(LookedUp(SentencePlace(saved[0] as String, saved[1] as Int), spans.drop(1)), spans.first())
    },
)
