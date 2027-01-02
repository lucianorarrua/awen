package app.awen.reader

import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.focus.FocusRequester

/** What the focus goes back to in the Library, by name. */
internal class Controls {
    private val requesters = mutableMapOf<String, FocusRequester>()

    fun of(name: String): FocusRequester = requesters.getOrPut(name) { FocusRequester() }

    companion object {
        const val BAR = "bar"
        const val DOCK = "dock"

        /** "Delete from this phone". */
        const val DELETE = "delete"

        fun book(fingerprint: String) = "book/$fingerprint"

        fun chapter(book: String, start: Int) = "chapter/$book/$start"
    }
}

internal fun FocusRequester.focus() {
    try {
        requestFocus()
    } catch (_: IllegalStateException) {
        // It is scrolled out of the screen, or on another page.
    }
}

/** Where the focus goes as something is chosen to be deleted, kept and deleted, and what a screen reader says then. */
internal class DeleteFocus {
    /** "Keep", in the question. */
    val keep = FocusRequester()

    /** The list on the page. */
    var list: LazyListState? = null

    /** A control, and its place in the list if it is there. Each one is asked for once. */
    class Target(val control: String, val item: Int? = null, val says: String? = null)

    var target by mutableStateOf<Target?>(null)
}

/** Scrolls only as much as it takes to have the whole item in sight, or its start if it does not fit. */
internal suspend fun LazyListState.show(index: Int) {
    fun item() = layoutInfo.visibleItemsInfo.find { it.index == index }
    if (item() == null) scrollToItem(index)
    val item = item() ?: return
    val above = item.offset - layoutInfo.viewportStartOffset - layoutInfo.beforeContentPadding
    val below = item.offset + item.size - (layoutInfo.viewportEndOffset - layoutInfo.afterContentPadding)
    if (above < 0) scrollBy(above.toFloat()) else if (below > 0) scrollBy(minOf(above, below).toFloat())
}

/** Where the keyboard focus goes as an import starts, ends and is closed. */
internal class ImportFocus(private val controls: Controls) {
    /** The first action of the panel: "Cancel" while an import runs. */
    val action = FocusRequester()

    /** What the panel says. */
    val words = FocusRequester()

    private enum class Phase { CLOSED, RUNNING, TOLD }

    private var phase: Phase? = null
    private var inside = false

    /** Whether the reader has left the focus in the panel since the import started. */
    private var held = false

    /** What started the import. */
    private var source: String? = null

    fun startFrom(control: String, actions: LibraryActions) {
        source = control
        actions.pickPackage()
    }

    /** The page with what started the import is left. */
    fun leave() {
        source = null
    }

    fun panelChanged(hasFocus: Boolean) {
        if (hasFocus) held = true else if (inside) held = false
        inside = hasFocus
    }

    suspend fun follow(importing: ImportState?) {
        val before = phase
        val now = when (importing) {
            null -> Phase.CLOSED
            is ImportState.Running -> Phase.RUNNING
            else -> Phase.TOLD
        }
        phase = now
        // Nothing has changed when the Library is only shown again.
        if (before == null || before == now) return
        if (now == Phase.RUNNING) held = true
        // What is to be focused has to be on screen first.
        withFrameNanos {}
        when (now) {
            Phase.RUNNING -> action.focus()
            Phase.TOLD -> if (held) words.focus()
            Phase.CLOSED -> {
                source?.let { controls.of(it).focus() }
                source = null
            }
        }
    }
}
