package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.MutatorMutex
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.FloatState
import androidx.compose.runtime.MutableFloatState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.util.lerp
import kotlin.math.roundToInt

/** The translations on the page that are open, or on their way, by the index of their sentence. [open] starts open. */
internal class Folds(open: Int?) {
    private var shares by mutableStateOf<Map<Int, MutableFloatState>>(
        if (open == null) emptyMap() else mapOf(open to mutableFloatStateOf(1f)),
    )
    private val heights = HashMap<Int, Int>()
    private val turn = MutatorMutex()

    /** While one opens or closes, the page moves for nothing else. */
    var moving by mutableStateOf(false)
        private set

    /** How much of the height of a translation is there, or null when it is closed. */
    fun share(index: Int): FloatState? = shares[index]

    /** Takes the [whole] height of a translation, and gives what it takes now. */
    fun height(index: Int, whole: Int): Int {
        heights[index] = whole
        return height(index)
    }

    /** In pixels, whole so that what is under it is moved by exactly what it grows. */
    fun height(index: Int): Int = ((heights[index] ?: 0) * (shares[index]?.floatValue ?: 0f)).roundToInt()

    /** Leaves only this one, at once: the text of the others is no longer on the page. */
    fun keep(open: Int?) {
        shares = shares.filterKeys { it == open }
    }

    /**
     * Opens the translation of one sentence, or of none, and closes the others, while the sentence [still] stays where
     * it is on the screen. [rowOf] gives the row of a sentence in the [list].
     */
    suspend fun move(open: Int?, still: Int, list: LazyListState, rowOf: (Int) -> Int) = turn.mutate {
        // One that was on its way goes on from where it is.
        val from = shares.mapValues { it.value.floatValue }
        if (open != null && open !in shares) shares = shares + (open to mutableFloatStateOf(0f))
        moving = true
        try {
            Animatable(0f).animateTo(1f, tween(FOLD_MS, easing = TURN_EASING)) {
                var above = 0
                for ((index, share) in shares) {
                    val before = height(index)
                    share.floatValue = lerp(from[index] ?: 0f, if (index == open) 1f else 0f, value)
                    // The list keeps its first row in place, and with it all that is above.
                    if (rowOf(index) in list.firstVisibleItemIndex..<rowOf(still)) above += height(index) - before
                }
                if (above != 0) list.dispatchRawDelta(above.toFloat())
            }
            shares = shares.filterKeys { it == open }
        } finally {
            moving = false
        }
    }
}

private const val FOLD_MS = 250
