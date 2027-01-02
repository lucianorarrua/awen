package app.awen.reader

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.awen.core.Lookup
import app.awen.core.Span
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The voice of the chapter, as far as looking something up goes. */
internal class ChapterPlayback(val speaks: () -> Boolean, val positionMs: () -> Long, val pause: () -> Unit, val goOn: () -> Unit)

/** The word with its [card] open: the [index] of its sentence on the page, and what there is to say. */
internal data class Found(val card: OnDock.Card, val index: Int, val lookup: Lookup)

/**
 * Opens and closes what is looked up on the page. The voice stops for it, and goes on when the last thing closes if it
 * was speaking. Sentences go by their index on the page.
 */
internal class LookupControls(
    private val state: LookingUp,
    private val page: () -> Page,
    private val voice: ChapterPlayback,
    private val hearing: Hearing,
    private val list: LazyListState,
    /** Its own, which ends with it. */
    private val scope: CoroutineScope,
) {
    val folds = Folds(state.translation?.let(page()::indexOf))

    private var lookedUpFirst by mutableIntStateOf(0)

    /** Another one each time the card has to take the focus, or null when it was opened by a touch. */
    val cardFocus: Int? get() = lookedUpFirst.takeIf { state.cardTakesFocus }

    /** The sentence that the focus has to go back to. */
    var focusTo by mutableStateOf<Int?>(null)

    /** The picture that the focus has to go back to. */
    var focusToPicture by mutableStateOf<ImagePlace?>(null)

    /** The wait before that, which ends if something else opens meanwhile. */
    private var givingBack: Job? = null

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
        if (state.enlarged?.let { page().image(it) == null } == true) state.forget()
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
        state.cardTakesFocus = true
        lookedUpFirst++
    }

    /** What moves the card to the next word with something to say, or with -1 to the previous one. */
    fun step(from: Found, way: Int): (() -> Unit)? {
        val all = page().line(from.index).lookups.all
        val to = all.getOrNull(all.indexOf(from.lookup) + way) ?: return null
        return {
            val focused = state.cardTakesFocus
            show(from.index, to, to.words.first())
            state.cardTakesFocus = focused
        }
    }

    private fun show(index: Int, lookup: Lookup, touched: Span) {
        hush()
        hearing.stop()
        state.cardTakesFocus = false
        state.onDock = OnDock.Card(LookedUp(page().place(index), lookup.words), touched)
    }

    fun closeCard() {
        if (state.card == null) return
        drop(focusSentence = true)
        goOn()
    }

    /**
     * Shows an image whole. With something open on the dock a touch only closes that, unless who asked for the image
     * [meant] it, as with a screen reader.
     */
    fun enlarge(place: ImagePlace, meant: Boolean) {
        if (state.onDock != null && !meant) return if (state.card != null) closeCard() else closeChoices()
        hush()
        drop(focusSentence = false)
        closeChoices()
        state.enlarged = place
        state.imageTakesFocus = meant
    }

    /**
     * Takes it away, and gives the focus back to what it came from. Nothing else was there for a screen reader, and
     * Compose tells Android of a focus only on something it told of before.
     */
    fun closeImage() {
        val place = state.enlarged ?: return
        state.enlarged = null
        if (state.imageTakesFocus) {
            givingBack = scope.launch {
                delay(TOLD_MS)
                val sentence = page().sentenceOf(place)
                if (sentence != null) focusTo = sentence else focusToPicture = place
            }
        }
        goOn()
    }

    /** The control of the sentence: shows its translation, or hides it. */
    fun translate(index: Int) = translate(index, fromCard = false)

    private fun translate(index: Int, fromCard: Boolean) {
        if (opened() == index) {
            shut()
            goOn()
        } else {
            hush()
            fold(index, still = index)
            drop(focusSentence = fromCard)
        }
    }

    /** From the card of a word to the translation of its sentence, which can be open already. */
    fun translateFrom(card: Found) {
        if (opened() != card.index) return translate(card.index, fromCard = true)
        drop(focusSentence = true)
        unseen = card.index
    }

    /** Opens these choices, or closes them. The card goes, and with it the voice goes on. */
    fun toggle(choices: OnDock.Choices) {
        val closes = state.choices == choices
        drop(focusSentence = false)
        state.onDock = choices.takeUnless { closes }
        goOn()
    }

    fun closeChoices() {
        if (state.choices != null) state.onDock = null
    }

    /** In place of what is on the dock. An open translation stays, and the voice still waits for it. */
    fun openSettings() {
        drop(focusSentence = false)
        state.onDock = OnDock.Settings
        goOn()
    }

    fun closeSettings() {
        if (state.tuning) state.onDock = null
    }

    /** Back closes the image, then the card, and then the translation. */
    fun back() {
        if (state.enlarged != null) return closeImage()
        if (state.card != null) return closeCard()
        shut()
        goOn()
    }

    /** Brings the page to where the voice is, if it has to move for that. */
    fun settle() {
        settles++
    }

    /** The reader leaves the screen, which closes it all too. */
    fun leave() {
        drop(focusSentence = false)
        state.onDock = null
        state.enlarged = null
        shut()
        goOn()
    }

    /** Closes what is looked up, since the voice starts for another reason. The sentence [still] stays where it is. */
    fun closeAll(still: Int? = null) {
        drop(focusSentence = false)
        shut(still)
        state.forget()
    }

    /** To call once others take its place. What was folding would count the sentences of a page that is gone. */
    fun end() = scope.cancel()

    private fun hush() {
        givingBack?.cancel()
        state.begin(voice.speaks(), voice.positionMs())
        if (voice.speaks()) voice.pause()
    }

    private fun goOn() {
        if (!state.end()) return
        voice.goOn()
        settles++
    }

    /** Takes the card away and nothing else. With [focusSentence] it was closed from the card itself, which has the focus. */
    private fun drop(focusSentence: Boolean) {
        val open = state.card ?: return
        state.onDock = null
        hearing.stop()
        if (focusSentence && state.cardTakesFocus) focusTo = page().indexOf(open.word.place)
        state.cardTakesFocus = false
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
