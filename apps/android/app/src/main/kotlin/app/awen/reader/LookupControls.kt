package app.awen.reader

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.awen.core.Lookup
import app.awen.core.Span
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The voice of the chapter, as far as looking something up goes. */
internal class Voice(val speaks: () -> Boolean, val positionMs: () -> Long, val pause: () -> Unit, val goOn: () -> Unit)

/** The word with its [card] open: the [index] of its sentence on the page, and what there is to say. */
internal data class Found(val card: OnDock.Card, val index: Int, val lookup: Lookup)

/**
 * Opens and closes what is looked up on the page. The voice stops for it, and goes on when the last thing closes if it
 * was speaking. Sentences go by their index on the page.
 */
internal class LookupControls(
    private val state: LookingUp,
    private val page: () -> Page,
    private val voice: Voice,
    private val hearing: Hearing,
    private val list: LazyListState,
    private val scope: CoroutineScope,
) {
    val folds = Folds(state.translation?.let(page()::indexOf))

    /** Whether the card was opened without a touch. Then the focus goes to it, and back to its sentence when it closes. */
    var cardTakesFocus by mutableStateOf(false)
        private set

    /** The sentence that the focus has to go back to. */
    var focusTo by mutableStateOf<Int?>(null)

    /** Goes up when the page has to go where the voice is, although the voice did not move. */
    var settles by mutableIntStateOf(0)
        private set

    /** The translation that has to be brought into view, now that it is open. */
    var unseen by mutableStateOf<Int?>(null)

    fun found(): Found? {
        val card = state.card ?: return null
        val index = page().indexOf(card.word.place) ?: return null
        return page().line(index).lookups.find(card.word.words)?.let { Found(card, index, it) }
    }

    /** The sentence with its translation open. */
    fun opened(): Int? = state.translation?.let(page()::indexOf)

    /** To call when the page changed. What is not on it any more is not open either. */
    fun check() {
        if ((state.card != null && found() == null) || (state.translation != null && opened() == null)) state.forget()
        folds.keep(opened())
    }

    /** The word at this index of its sentence was touched, or none: then, as with the one of the card, the card closes. */
    fun touch(index: Int, word: Int?) {
        val line = page().line(index)
        val lookup = word?.let(line.lookups::of)
        if (lookup == null || state.card?.word == LookedUp(page().place(index), lookup.words)) return closeCard()
        show(index, lookup, line.sentence.words[word].let { Span(it.from, it.to) })
    }

    /** Looks up the first word with something to say, for who cannot touch one. */
    fun lookUpFirst(index: Int) {
        val first = page().line(index).lookups.all.firstOrNull() ?: return
        show(index, first, first.words.first())
        cardTakesFocus = true
    }

    /** What moves the card to the next word with something to say, or with -1 to the previous one. */
    fun step(from: Found, way: Int): (() -> Unit)? {
        val all = page().line(from.index).lookups.all
        val to = all.getOrNull(all.indexOf(from.lookup) + way) ?: return null
        return {
            val focused = cardTakesFocus
            show(from.index, to, to.words.first())
            cardTakesFocus = focused
        }
    }

    private fun show(index: Int, lookup: Lookup, touched: Span) {
        hush()
        hearing.stop()
        cardTakesFocus = false
        state.onDock = OnDock.Card(LookedUp(page().place(index), lookup.words), touched)
    }

    fun closeCard() {
        if (state.card == null) return
        drop()
        goOn()
    }

    /** The control of the sentence: shows its translation, or hides it. */
    fun translate(index: Int) {
        if (opened() == index) {
            shut()
            goOn()
        } else {
            hush()
            fold(index, still = index)
            drop()
        }
    }

    /** From the card of a word to the translation of its sentence, which can be open already. */
    fun translateFrom(card: Found) {
        if (opened() != card.index) return translate(card.index)
        drop()
        unseen = card.index
    }

    /** Back: one thing at a time, and the card first. */
    fun back() {
        if (state.card != null) return closeCard()
        shut()
        goOn()
    }

    /** Closes it all, since the voice starts for another reason. The sentence [still] stays where it is. */
    fun closeAll(still: Int? = null) {
        drop()
        shut(still)
        state.forget()
    }

    private fun hush() {
        state.begin(voice.speaks(), voice.positionMs())
        if (voice.speaks()) voice.pause()
    }

    private fun goOn() {
        if (!state.end()) return
        voice.goOn()
        settles++
    }

    /** Takes the card away and nothing else. */
    private fun drop() {
        val open = state.card ?: return
        state.onDock = null
        hearing.stop()
        if (cardTakesFocus) focusTo = page().indexOf(open.word.place)
        cardTakesFocus = false
    }

    /** Closes the translation and nothing else. */
    private fun shut(still: Int? = null) {
        val open = opened() ?: return
        fold(null, still ?: open)
    }

    private fun fold(open: Int?, still: Int) {
        state.translation = open?.let(page()::place)
        unseen = null
        scope.launch {
            folds.move(open, still, list) { page().lines[it] }
            if (open != null) unseen = open else if (voice.speaks()) settles++
        }
    }
}
