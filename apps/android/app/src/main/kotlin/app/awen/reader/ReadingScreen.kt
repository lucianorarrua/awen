package app.awen.reader

import android.content.Context
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.EaseInOutSine
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsIgnoringVisibility
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListItemInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import app.awen.core.After
import app.awen.core.Binding
import app.awen.core.Block
import app.awen.core.EndedTimer
import app.awen.core.Grid
import app.awen.core.Image
import app.awen.core.Look
import app.awen.core.LookedUpWord
import app.awen.core.Lookups
import app.awen.core.Repeated
import app.awen.core.Saying
import app.awen.core.Sentence
import app.awen.core.SentencePlace
import app.awen.core.Settings
import app.awen.core.Shown
import app.awen.core.SleepUntil
import app.awen.core.Span
import app.awen.core.WayBack
import app.awen.core.characterAt
import app.awen.core.realMs
import app.awen.core.sayingAt
import app.awen.core.spokenAt
import app.awen.core.wholeMinutes
import java.util.IdentityHashMap
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What the player is doing, read many times a second while it speaks. */
private data class Listening(
    val id: String?,
    val positionMs: Long,
    val playing: Boolean,
    val ended: Boolean,
    val failed: Boolean,
    val speed: Float,
)

@androidx.annotation.OptIn(UnstableApi::class)
private fun Player?.listening() = Listening(
    this?.currentMediaItem?.mediaId,
    this?.currentPosition ?: 0,
    // Held for a moment by another app is still playing. A screen reader takes the sound to say the name of the
    // button, so a name that changed with it would be said again, without end.
    this != null && !Util.shouldShowPlayButton(this, false),
    this?.playbackState == Player.STATE_ENDED,
    this?.playerError != null,
    this?.playbackParameters?.speed ?: 1f,
)

internal sealed interface PageRow {
    val key: String

    data class Title(val reading: Reading) : PageRow {
        override val key get() = "${reading.id}/title"
    }

    /** [index] counts the sentences of every chapter on the page, and [number] those of its own. */
    data class Line(
        val reading: Reading,
        val sentence: Sentence,
        val index: Int,
        val number: Int,
        val opensParagraph: Boolean,
        val closesParagraph: Boolean,
        val first: Boolean,
        /** The one it is in, among those of its chapter, and how many images that has before it. */
        val block: Int,
        val imagesBefore: Int,
    ) : PageRow {
        override val key get() = "${reading.id}/$number"

        /** As it is laid out. Like what follows, worked out when it is first needed, and kept as long as the page. */
        val shown by lazy(LazyThreadSafetyMode.NONE) { Shown(sentence) }

        val lookups by lazy(LazyThreadSafetyMode.NONE) { Lookups(sentence) }

        fun imagePlace(index: Int) = ImagePlace(reading.id, block, imagesBefore + index)
    }

    /** Something that is shown between the sentences. It [opens] with room over it, and [closes] with room under it. */
    sealed interface Illustration : PageRow {
        val reading: Reading
        val opens: Boolean
        val closes: Boolean
    }

    data class Picture(
        override val reading: Reading,
        val block: Block.Picture,
        val place: ImagePlace,
        override val opens: Boolean,
        override val closes: Boolean,
    ) : Illustration {
        override val key get() = "${reading.id}/image/${place.block}"
    }

    data class Formula(
        override val reading: Reading,
        val block: Block.Formula,
        val number: Int,
        override val opens: Boolean,
        override val closes: Boolean,
    ) : Illustration {
        override val key get() = "${reading.id}/formula/$number"
    }

    /** One of the [Grid.bands] of a table, so that a long one is not laid out whole. */
    data class TableRows(
        override val reading: Reading,
        val block: Block.Table,
        val number: Int,
        val band: Int,
        override val opens: Boolean,
        override val closes: Boolean,
    ) : Illustration {
        override val key get() = "${reading.id}/table/$number/$band"
    }

    data class TableEnd(
        override val reading: Reading,
        val block: Block.Table,
        val number: Int,
        override val opens: Boolean,
        override val closes: Boolean,
    ) : Illustration {
        override val key get() = "${reading.id}/table/$number/end"
    }

    data class End(val reading: Reading) : PageRow {
        override val key get() = "${reading.id}/end"
    }
}

/** The chapters on the page, one after the other, as rows of a list. */
internal class Page(val chapters: List<Reading>) {
    val rows = mutableListOf<PageRow>()

    /** The row of each sentence. */
    val lines = mutableListOf<Int>()

    /** The index of the first sentence of each chapter, by its id. */
    val starts = mutableMapOf<String, Int>()

    private val sentences = chapters.associate { reading -> reading.id to reading.paragraphs.flatten() }

    /** The row of the title of each chapter, by its id. */
    val titles = mutableMapOf<String, Int>()

    init {
        for (reading in chapters) {
            titles[reading.id] = rows.size
            rows += PageRow.Title(reading)
            starts[reading.id] = lines.size
            reading.blocks.forEachIndexed { b, block ->
                val opens = b > 0
                val closes = b < reading.blocks.lastIndex
                when (block) {
                    is Block.Text -> addText(reading, block, b, opens, closes)
                    is Block.Picture -> rows += PageRow.Picture(reading, block, ImagePlace(reading.id, b), opens, closes)
                    is Block.Formula -> rows += PageRow.Formula(reading, block, b, opens, closes)
                    is Block.Table -> {
                        block.grid.bands.indices.mapTo(rows) { PageRow.TableRows(reading, block, b, it, opens, closes) }
                        rows += PageRow.TableEnd(reading, block, b, opens, closes)
                    }
                    Block.Unknown -> {}
                }
            }
        }
        chapters.lastOrNull()?.let { rows += PageRow.End(it) }
    }

    private fun addText(reading: Reading, block: Block.Text, number: Int, opens: Boolean, closes: Boolean) {
        var images = 0
        block.sentences.forEachIndexed { i, sentence ->
            lines += rows.size
            val its = lines.size - 1 - starts.getValue(reading.id)
            rows += PageRow.Line(
                reading,
                sentence,
                lines.size - 1,
                its,
                opensParagraph = i == 0 && opens,
                closesParagraph = i == block.sentences.lastIndex && closes,
                first = its == 0,
                block = number,
                imagesBefore = images,
            )
            images += sentence.images.size
        }
    }

    private fun blockOf(place: ImagePlace) = chapters.find { it.id == place.chapter }?.blocks?.getOrNull(place.block)

    fun image(place: ImagePlace): Image? = when (val block = blockOf(place)) {
        is Block.Picture -> block
        is Block.Text -> block.sentences.flatMap { it.images }.getOrNull(place.number)
        else -> null
    }

    /** The index of the sentence that has this image inside it. */
    fun sentenceOf(place: ImagePlace): Int? {
        val block = blockOf(place) as? Block.Text ?: return null
        var before = 0
        val sentence = block.sentences.find {
            before += it.images.size
            place.number < before
        }
        return sentence?.let { indexOf(SentencePlace(place.chapter, it.at)) }
    }

    /** The same while chapters are only added to the page. */
    val opening get() = chapters.first().blocks

    /** The index of the first sentence of the chapter after this one, when it is on the page. */
    fun next(id: String): Int? = chapters.getOrNull(chapters.indexOfFirst { it.id == id } + 1)?.let { starts[it.id] }

    fun line(index: Int): PageRow.Line = rows[lines[index]] as PageRow.Line

    fun place(index: Int): SentencePlace = line(index).let { SentencePlace(it.reading.id, it.sentence.at) }

    /**
     * The rows of the formulas that are read [saying] before or after the words of a sentence, figures and tables apart:
     * those up to the next sentence, or up to the first one of the chapter.
     */
    fun formulas(index: Int, saying: Saying): List<Int> {
        val line = lines[index]
        val near = when (saying) {
            Saying.WORDS -> return emptyList()
            Saying.AFTER -> line + 1..rows.lastIndex
            Saying.BEFORE -> if (line(index).first) titles.getValue(line(index).reading.id) + 1 until line else return emptyList()
        }
        return near.takeWhile { rows[it] is PageRow.Illustration }
            .filter { at -> rows[at].let { it is PageRow.Formula || (it is PageRow.Picture && it.block.formula) } }
    }

    /** The index of a sentence, when it is on the page. */
    fun indexOf(place: SentencePlace): Int? {
        val number = sentencesOf(place.chapter).binarySearchBy(place.at) { it.at }
        return if (number < 0) null else starts.getValue(place.chapter) + number
    }

    fun sentencesOf(id: String): List<Sentence> = sentences[id].orEmpty()
}

/** The page once [reading], the chapter in the player, is loaded. */
private fun List<Reading>.showing(reading: Reading): List<Reading> {
    val at = indexOfFirst { it.id == reading.id }
    return when {
        // Its text was not there ahead of the voice.
        at < 0 && (lastOrNull()?.after as? After.Here)?.chapter?.id == reading.id -> this + reading
        // One that an import replaced starts the page over.
        at < 0 || this[at].blocks != reading.blocks -> listOf(reading)
        else -> updating(at, reading)
    }
}

/** The page with [next] after the chapter with this [id], or with nothing after it. */
private fun List<Reading>.followedBy(next: Reading?, id: String): List<Reading> {
    val at = indexOfFirst { it.id == id } + 1
    val known = getOrNull(at)
    val same = next != null && known?.id == next.id && known.blocks == next.blocks
    return if (same) updating(at, next) else take(at) + listOfNotNull(next)
}

/** Keeps what it had on the page, which is the same, so that comparing it costs nothing. Its files can be new ones. */
private fun List<Reading>.updating(at: Int, reading: Reading) =
    toMutableList().also { it[at] = reading.copy(blocks = this[at].blocks) }

/** Whether what this chapter has on the page is still the one it was in [before]. */
private fun List<Reading>.keeps(id: String, before: List<Reading>) =
    find { it.id == id }?.blocks === before.find { it.id == id }?.blocks

/**
 * One chapter being read and heard, and those that follow it. What it does is in
 * docs/spec/playback.md, and how it looks in DESIGN.md.
 *
 * [load] gives the chapter with an id, and [version] changes when the Library may have. [newWordPlayer] makes the player
 * that says a single word again.
 */
@Composable
fun ReadingScreen(
    player: Player?,
    load: suspend (String) -> Reading?,
    version: Any?,
    onLibrary: () -> Unit,
    onBook: (String) -> Unit,
    saving: Saving,
    settings: SettingsStore,
    sleep: Sleep,
    newWordPlayer: (Context) -> Player = ::wordPlayer,
) {
    // One place for the whole life of the screen, so that what reads it goes on after the player is replaced.
    val latest by rememberUpdatedState(remember(player) { mutableStateOf(player.listening()) })
    val listening = remember { { latest.value } }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(player, lifecycle) {
        // Nobody looks at a stopped screen. Coming back asks the player at once.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                latest.value = player.listening()
                delay(if (latest.value.playing) PLAYING_POLL_MS else PAUSED_POLL_MS)
            }
        }
    }
    val id by remember { derivedStateOf { listening().id } }
    var chapters by remember { mutableStateOf(emptyList<Reading>()) }
    val looking = rememberLookingUp()
    val currentLoad by rememberUpdatedState(load)
    // The version of the Library that the files of every chapter on the page are of.
    var filesOf by remember { mutableStateOf(version) }
    val list = rememberLazyListState()
    LaunchedEffect(id, version) {
        val reading = id?.let { currentLoad(it) }
        if (reading == null) {
            // With its chapter gone from the phone there is no image any more, while the words are still here.
            if (id != null && looking.enlarged != null) looking.forget()
            return@LaunchedEffect
        }
        fun show(now: List<Reading>) {
            // What is open belongs to the words that were there. The first time, they are those from before a rotation.
            val open = listOfNotNull(looking.card?.word?.place?.chapter, looking.translation?.chapter, looking.enlarged?.chapter)
            if (chapters.isNotEmpty() && open.any { !now.keeps(it, chapters) }) looking.forget()
            chapters = now
        }
        // After a rotation the page starts over, and what is open can be in the chapter before or in the next one.
        val open = listOfNotNull(looking.card?.word?.place?.chapter, looking.translation?.chapter, looking.enlarged?.chapter) - reading.id
        if (chapters.isEmpty() && open.isNotEmpty()) {
            chapters = listOfNotNull(currentLoad(open.first())).filter { (it.after as? After.Here)?.chapter?.id == reading.id }
        }
        val now = chapters.showing(reading)
        val waitsForNext = open.any { id -> now.none { it.id == id } }
        if (!waitsForNext) show(now)
        // The next one is there ahead of the voice, so that the page glides into it in time.
        val next = (reading.after as? After.Here)?.let { currentLoad(it.chapter.id) }
        show(now.followedBy(next, reading.id))
        // An import moves the files of the chapters that were read before these too. The page cannot show one that it
        // changed, whose files are gone, and starts after it.
        if (version != filesOf) {
            val before = chapters.takeWhile { it.id != reading.id }
            val theirs = before.map { currentLoad(it.id) }
            val gone = before.indices.lastOrNull { theirs[it]?.blocks != before[it].blocks }?.plus(1) ?: 0
            val kept = (gone until before.size).fold(chapters.drop(gone)) { now, at -> now.updating(at - gone, theirs[at]!!) }
            if (gone > 0) list.hold(Page(kept))
            show(kept)
        }
        filesOf = version
    }
    val page = remember(chapters) { Page(chapters) }
    val reader = Reader(
        rememberSaveable { mutableStateOf(true) },
        rememberSaveable(stateSaver = OfferSaver) { mutableStateOf(null) },
        list,
        looking,
    )
    val context = LocalContext.current.applicationContext
    val hearing = remember { Hearing { newWordPlayer(context) } }
    DisposableEffect(hearing) { onDispose { hearing.release() } }
    val look = chapters.lastOrNull()?.let { settings.current.look(it.bookFingerprint, it.binding) } ?: Look.suggested(null)
    val palette = paletteOf(look.palette, isDark(settings.current.theme))
    val images = remember { Images() }
    CompositionLocalProvider(LocalPalette provides palette, LocalImages provides images) {
        Box(Modifier.fillMaxSize().background(palette.ground)) {
            if (player != null && page.lines.isNotEmpty()) {
                Following(
                    player, page, reader, hearing, look.binding == Binding.WOVEN, listening, saving, settings, sleep,
                    { currentLoad(it) }, { latest.value = player.listening() }, onLibrary, onBook,
                )
            }
        }
    }
}

/**
 * To call before the page becomes [next], with other rows before those in sight, which stay where they are. By the last
 * of them, since the title of a chapter has more room over it once it is the first.
 */
private fun LazyListState.hold(next: Page) {
    val rows = next.rows.withIndex().associate { (at, row) -> row.key to at }
    val row = layoutInfo.visibleItemsInfo.lastOrNull { it.key in rows }
    requestScrollToItem(row?.let { rows[it.key] } ?: 0, row?.let { -it.offset } ?: 0)
}

/** What the reader did, which stays while the screen is off. */
private class Reader(follow: MutableState<Boolean>, offer: MutableState<Offer?>, val list: LazyListState, val looking: LookingUp) {
    var follow by follow
    var offer by offer
}

/** The sentence where the timer that ended was set. */
private class SetAt(val reading: Reading, val sentence: Sentence)

/** The way back, to a sentence of the page that starts with the chapter [from]. */
private data class Offer(val back: WayBack, val from: String)

private val OfferSaver = listSaver<Offer?, Any>(
    save = { offer -> offer?.let { listOfNotNull(it.from, it.back.to, it.back.until, it.back.coveredAt) }.orEmpty() },
    restore = { Offer(WayBack(it[1] as Int, it[2] as Long, it.getOrNull(3) as Long?), it[0] as String) },
)

@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
private fun Following(
    player: Player,
    page: Page,
    reader: Reader,
    hearing: Hearing,
    woven: Boolean,
    listening: () -> Listening,
    saving: Saving,
    settings: SettingsStore,
    sleep: Sleep,
    load: suspend (String) -> Reading?,
    refresh: () -> Unit,
    onLibrary: () -> Unit,
    onBook: (String) -> Unit,
) {
    val palette = LocalPalette.current
    val density = LocalDensity.current
    // Zero when the phone has animations removed.
    val motion = rememberCoroutineScope().coroutineContext[MotionDurationScale]
    val currentPage by rememberUpdatedState(page)

    /** The sentence at [ahead] of the voice, or -1 while the chapter in the player is not on the page. */
    fun spokenIn(ahead: Long = 0): Int {
        val now = listening()
        val start = currentPage.starts[now.id] ?: return -1
        val sentences = currentPage.sentencesOf(now.id!!)
        if (now.ended) return start + sentences.lastIndex
        return start + sentences.spokenAt(now.positionMs + ahead)
    }

    /** What the voice says of a sentence, or will say first when it gets there. Only words when no formula is beside them. */
    fun sayingOf(index: Int): Saying {
        val now = listening()
        if (index !in currentPage.lines.indices || (index == spokenIn() && now.ended)) return Saying.WORDS
        val sentence = currentPage.line(index).sentence
        val saying = sentence.sayingAt(if (index == spokenIn()) now.positionMs else sentence.startMs)
        return if (currentPage.formulas(index, saying).isEmpty()) Saying.WORDS else saying
    }

    /**
     * The sentence to have in view, or past the last one for the end of the voice. It comes a little before the voice
     * gets there, even into the next chapter, unless the page is to jump instead of glide, or a formula is still being read.
     */
    fun coming(): Int {
        val now = listening()
        val chapter = currentPage.chapters.find { it.id == now.id } ?: return -1
        val next = currentPage.next(chapter.id)
        if (now.ended) return next ?: currentPage.lines.size
        val early = now.playing && motion?.scaleFactor != 0f && sayingOf(spokenIn()) != Saying.AFTER
        val ahead = if (early) (LEAD_MS * now.speed).toLong() else 0
        if (ahead > 0 && next != null && now.positionMs + ahead >= chapter.durationMs) return next
        return spokenIn(ahead)
    }
    val spoken by remember { derivedStateOf { spokenIn() } }
    val playing by remember { derivedStateOf { listening().playing } }
    val ended by remember { derivedStateOf { listening().ended } }
    // One made on another page counts for nothing.
    val offer = reader.offer?.takeIf { it.from == page.chapters.first().id }?.back
    // It counts the sentences of the page, which are others once it starts with another chapter.
    var repeated by remember(page.chapters.first().id) { mutableStateOf<Repeated?>(null) }
    offer?.let {
        LaunchedEffect(it) {
            if (it.coveredAt != null) return@LaunchedEffect
            delay(it.until - SystemClock.uptimeMillis())
            reader.offer = null
        }
    }
    repeated?.let { LaunchedEffect(it) { delay(it.until - SystemClock.uptimeMillis()); repeated = null } }

    val looking = reader.looking
    val scope = rememberCoroutineScope()
    val currentPlayer by rememberUpdatedState(player)
    val controls = remember(page.opening) {
        val voice = ChapterPlayback(
            speaks = { listening().playing },
            positionMs = { listening().positionMs },
            pause = {
                currentPlayer.pause()
                refresh()
            },
            goOn = {
                sleep.carryOn()
                currentPlayer.prepare()
                currentPlayer.play()
                refresh()
            },
        )
        LookupControls(looking, { currentPage }, voice, hearing, reader.list, CoroutineScope(scope.coroutineContext + Job(scope.coroutineContext[Job])))
    }
    val currentControls by rememberUpdatedState(controls)
    DisposableEffect(controls) { onDispose(controls::end) }
    val card = remember(page, looking.card) { controls.found() }
    val word = remember(card) {
        card?.let { page.line(it.index).run { LookedUpWord(reading.bookFingerprint, reading.id, sentence, it.lookup) } }
    }
    DisposableEffect(word?.id) {
        val open = looking.card
        // It is still open after a rotation, or while the app is out of sight.
        onDispose { if (word != null && looking.card != open) saving.forgetFailure(word.id) }
    }
    val opened = remember(page, looking.translation) { controls.opened() }
    LaunchedEffect(page) { controls.check() }
    LaunchedEffect(controls, controls.focusTo) {
        if (controls.focusTo == null) return@LaunchedEffect
        // Time for the sentence to take it. One that is not on the screen does not take it later, by surprise.
        repeat(2) { withFrameNanos { } }
        controls.focusTo = null
    }
    LaunchedEffect(controls, controls.focusToPicture) {
        if (controls.focusToPicture == null) return@LaunchedEffect
        repeat(2) { withFrameNanos { } }
        controls.focusToPicture = null
    }

    /** Every order from the reader brings the page back to the voice. */
    fun lead(reading: Reading, sentence: Sentence) {
        controls.closeAll(still = currentPage.indexOf(SentencePlace(reading.id, sentence.at)))
        controls.closeChoices()
        sleep.forget()
        reader.follow = true
        if (player.currentMediaItem?.mediaId == reading.id) {
            player.seekTo(sentence.startMs)
        } else {
            player.setMediaItem(chapterItem(reading.id, reading.title, reading.bookTitle), sentence.startMs)
        }
        player.prepare()
        player.play()
        refresh()
    }

    fun lead(index: Int) = currentPage.line(index.coerceIn(0, currentPage.lines.lastIndex)).let { lead(it.reading, it.sentence) }

    fun jump(index: Int) {
        val back = WayBack.after(offer, spoken.coerceAtLeast(0), index, SystemClock.uptimeMillis())
        reader.offer = back?.let { Offer(it, currentPage.chapters.first().id) }
        lead(index)
    }

    // The voice can also start from outside, as on the lock screen, and then there is nothing to wait for. It may have
    // stopped again before anyone looked at this screen.
    LaunchedEffect(controls) {
        snapshotFlow { looking.open && (playing || looking.leftBehind(listening().positionMs)) }.filter { it }.collect { controls.closeAll() }
    }
    // What opens on the dock covers the way back.
    val covered = looking.onDock != null || looking.enlarged != null
    LaunchedEffect(covered) {
        val now = SystemClock.uptimeMillis()
        reader.offer = reader.offer?.let { it.copy(back = if (covered) it.back.covered(now) else it.back.uncovered(now)) }
    }
    BackHandler(looking.open, controls::back)

    // Where the voice was when the timer that ended was set, which can be in a chapter that is not on the page any more.
    val setAt by produceState<SetAt?>(null, sleep.ended, page) {
        value = sleep.ended?.place?.let { place ->
            load(place.chapter)?.let { reading -> reading.paragraphs.flatten().find { it.at == place.at }?.let { SetAt(reading, it) } }
        }
    }
    val toggleFocus = remember { FocusRequester() }
    val settingsFocus = remember { FocusRequester() }
    val choiceFocus = remember { OnDock.Choices.entries.associateWith { FocusRequester() } }

    /** Closes the choices from themselves, which gives the focus back to their control. */
    fun chosen(choices: OnDock.Choices) {
        controls.closeChoices()
        choiceFocus.getValue(choices).requestFocus()
    }
    BackHandler(looking.choices != null) { looking.choices?.let(::chosen) }
    fun leave(to: () -> Unit) {
        controls.leave()
        to()
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val sideways = maxWidth > maxHeight && maxHeight <= 520.dp
        val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
        val list = reader.list
        val layouts = remember(page.opening) { HashMap<Int, TextLayoutResult>() }
        val height = constraints.maxHeight.toFloat()
        val pageHeight = maxHeight
        val pageWide = maxWidth
        var dockHeight by remember { mutableIntStateOf(0) }
        var cardHeight by remember { mutableIntStateOf(0) }
        // Whether the height of the dock counts something open on it, which is there for a moment after it closes.
        var cardInDock by remember { mutableStateOf(false) }
        val tuning = looking.tuning
        // What opens on the dock itself. The settings go over all of it.
        val onDock = looking.onDock.takeUnless { tuning }
        var panelHeight by remember { mutableIntStateOf(0) }
        val top = WindowInsets.statusBarsIgnoringVisibility.union(WindowInsets.displayCutout).asPaddingValues().calculateTopPadding()
        // Known before the top bar shows, so that it never comes over the sentence it was waiting for.
        val barHeight by rememberUpdatedState(with(density) { (top + BAR_HEIGHT + BAR_LINE).toPx() })
        val chosenSize = settings.current.textSize
        val size = with(density) { min(chosenSize.sp.toDp(), LARGEST) }
        val large = size >= 26.dp
        val gutter = if (large) 16.dp else 48.dp
        val textTop = with(density) { 12.dp.roundToPx() }

        // The page is at most 480dp wide, and its margins reach the edges of the screen.
        val side = if (sideways) 0.dp else ((maxWidth - 480.dp) / 2).coerceAtLeast(0.dp)
        // The words keep clear of the camera, and the margin beside them does not: it reaches the edge of the screen.
        val left = side + with(density) { sides.getLeft(this, LayoutDirection.Ltr).toDp() }
        val edge = if (side > 0.dp) left else 0.dp
        // Pictures take more of the page than the words: they have no controls beside them.
        val pictures = with(density) {
            val start = left + 16.dp
            val end = side + 16.dp
            val page = pageWide - if (!sideways) 0.dp else (if (tuning) PANEL_WIDTH else DOCK_WIDTH) + sides.getRight(this, LayoutDirection.Ltr).toDp()
            IllustrationLook(start, end, (page - start - end).coerceAtLeast(1.dp), pageHeight / 2, size, large)
        }
        val tables = remember(page.opening) { IdentityHashMap<Block.Table, ShownTable>() }
        fun tableOf(block: Block.Table) = tables.getOrPut(block) { ShownTable(block) }
        val geometry = Geometry(list, page, layouts, { with(density) { pictures.sizeOf(it).height.toPx() } }, textTop, with(density) { 12.dp.toPx() }, with(density) { titleTop(follows = true).toPx() }, with(density) { size.toPx() * 1.5556f }, height)
        val currentGeometry by rememberUpdatedState(geometry)

        // What has to stay in sight is comfortable between highest() and lowest(). The settings leave little of the page and
        // take the top bar away, so there it is nearly all of it.
        val statusBar by rememberUpdatedState(with(density) { top.toPx() })
        // The top bar and the card leave this much of the page in sight.
        val leading = reader.follow && (playing || looking.interrupts)
        val upper by rememberUpdatedState(if (leading) with(density) { top.toPx() } else barHeight)
        val overBar = with(density) { 24.dp.toPx() }
        val besidePanel = with(density) { 16.dp.toPx() }

        /**
         * The part of the page the voice is at: a sentence, or in one that does not fit in the [room], its line. While it
         * reads the formulas beside the words, those, as many as fit. [whole] counts what goes with it when all of it fits.
         */
        fun spotIn(room: Float, index: Int, whole: Boolean = false): Spot? {
            val saying = sayingOf(index)
            if (saying != Saying.WORDS) return currentGeometry.formulas(index, saying, room, whole)
            val character = if (index == spoken && index >= 0) currentPage.line(index).sentence.characterAt(listening().positionMs) else 0
            return currentGeometry.of(index, character, room, formulas = whole)
        }

        /** On its side the choices lie over the page, and what is spoken goes over them when there is room for both. */
        fun overChoices(): Boolean {
            val index = coming()
            if (!sideways || looking.choices == null || index !in currentPage.lines.indices) return false
            val room = height - cardHeight - upper - 2 * besidePanel
            val spot = spotIn(room, index) ?: return false
            return spot.bottom - spot.top <= room
        }
        fun floor() = when {
            !sideways -> height - if (looking.tuning) panelHeight else dockHeight
            overChoices() -> height - cardHeight
            else -> height
        }
        fun highest() = when {
            looking.tuning -> statusBar + besidePanel
            overChoices() -> upper + besidePanel
            else -> maxOf(height * 0.12f, barHeight + overBar)
        }
        fun lowest() = floor() - if (looking.tuning || overChoices()) besidePanel else height * 0.1f
        fun room() = lowest() - highest()
        val (overWord, underWord, underTranslation) = with(density) { Triple(16.dp.toPx(), 32.dp.toPx(), 24.dp.toPx()) }

        fun spotAlone(index: Int) = spotIn(room(), index)

        /** The same, with the formulas that come right after that sentence. They have to be in sight with it. */
        fun spot(index: Int) = spotIn(room(), index, whole = true)
        fun comfortable(spot: Spot) = spot.top >= highest() - 1 && spot.bottom <= lowest() + 1

        /** Whether what is being said is whole on the page, or its line in a sentence that is too long. */
        fun inSight(): Boolean {
            val spot = if (coming() == currentPage.lines.size) currentGeometry.end(currentPage.rows.lastIndex) else spotAlone(spoken)
            return spot != null && spot.top >= (if (looking.tuning) statusBar else barHeight) - 1 && spot.bottom <= floor() + 1
        }
        fun rowOf(index: Int) = when {
            index >= currentPage.lines.size -> currentPage.rows.lastIndex
            else -> currentPage.formulas(index, sayingOf(index)).firstOrNull() ?: currentPage.lines[index]
        }

        val jumpFade = remember { Animatable(1f) }
        val view = LocalView.current
        var placed by remember { mutableStateOf(false) }
        // The reader asked for the voice, which the page goes to also with a translation open.
        var toVoice by remember { mutableStateOf(false) }

        // What the page follows: the sentence to be in view, the end of the voice, the word in a long one, and whether the
        // voice reads the formulas beside it.
        val target by remember {
            derivedStateOf {
                val index = coming()
                val now = listening()
                val word = if (index == spoken && index >= 0 && !now.ended) currentPage.line(index).sentence.characterAt(now.positionMs) else 0
                Triple(index, word, sayingOf(index))
            }
        }
        // How many of the scrolls in progress are for the voice. Any other is the reader's, by whatever means.
        var gliding by remember { mutableIntStateOf(0) }
        suspend fun forTheVoice(scroll: suspend () -> Unit) {
            gliding++
            try {
                scroll()
            } finally {
                gliding--
            }
        }

        /** Moves the page by [distance], and jumps when the phone has animations removed. */
        suspend fun glide(distance: Float) {
            if (motion?.scaleFactor == 0f) {
                var moved = 0f
                forTheVoice { moved = list.scrollBy(distance) }
                if (moved != 0f) fade(jumpFade)
            } else {
                forTheVoice { list.animateScrollBy(distance, tween(FOLLOW_MS, easing = EaseInOutSine)) }
            }
        }
        // A scroll by hand with the settings open left the voice in sight, and there the page stays until it moves on.
        var letRest by remember { mutableStateOf(false) }

        /**
         * To call before a change that lays the page out again. One sentence stays where it is: the one being spoken if any
         * of it can be seen, or else the first in sight.
         */
        fun holdPage() {
            val info = list.layoutInfo
            fun seen(row: LazyListItemInfo) = row.offset + row.size > info.viewportStartOffset && row.offset - info.viewportStartOffset < floor()
            val its = if (spoken < 0) null else info.visibleItemsInfo.find { it.index == currentPage.lines[spoken] }?.takeIf(::seen)
            val row = its ?: info.visibleItemsInfo.find(::seen) ?: return
            // It stops a glide on its way, which is not a scroll by hand.
            scope.launch(start = CoroutineStart.UNDISPATCHED) { forTheVoice { repeat(2) { withFrameNanos { } } } }
            list.requestScrollToItem(row.index, -row.offset)
        }
        LaunchedEffect(page.opening, reader.follow, sideways, height, size, tuning) {
            if (!reader.follow) return@LaunchedEffect
            // What changed has to be laid out first.
            if (placed) repeat(2) { withFrameNanos { } }
            fun settled() = dockHeight > 0 && (!cardInDock || (looking.onDock != null && !looking.tuning)) && (!looking.tuning || sideways || panelHeight > 0)
            snapshotFlow { Triple(target, controls.settles, if (looking.tuning) panelHeight else 0).takeIf { settled() } }.filterNotNull().collect { (target, _) ->
                val index = target.first
                // While something is looked up the page is there for that, and while a translation folds, for nothing else.
                // The settings are over both.
                if (index < 0 || controls.folds.moving || (placed && looking.open && !toVoice && !looking.tuning)) return@collect
                toVoice = false
                if (letRest) {
                    letRest = false
                    return@collect
                }
                val end = index == currentPage.lines.size
                // The page rests while what is spoken sits comfortably, and glides only when it does not.
                val spot = if (end) currentGeometry.end(currentPage.rows.lastIndex) else spot(index)
                val rest = maxOf(highest(), height * 0.24f)
                if (spot == null) {
                    // Too far to glide: it comes in with a fade.
                    forTheVoice {
                        list.scrollToItem(rowOf(index), -rest.roundToInt() + list.layoutInfo.beforeContentPadding)
                        // The formulas after the first one may not fit under it there.
                        val its = if (target.third == Saying.WORDS) null else spot(index)?.takeUnless(::comfortable)
                        if (its != null) list.scrollBy(its.top - highest())
                    }
                    if (placed) fade(jumpFade)
                    placed = true
                    return@collect
                }
                placed = true
                if (comfortable(spot)) return@collect
                val high = spot.bottom - spot.top
                val to = if (looking.tuning || spot.tall || high > room() * 0.6f) highest() else minOf(rest, lowest() - high)
                val distance = spot.top - to
                // In a scope of its own, so that a finger on the page stops the glide and nothing else.
                coroutineScope {
                    launch { glide(distance) }
                }
            }
        }

        // The settings take it away, to leave more of the page in sight.
        val barShown = !leading && !tuning
        fun cardTop() = height - if (sideways) cardHeight else dockHeight

        /** When not all of an expression fits, the word that was touched does. */
        fun spotOf(found: Found): Spot? {
            return currentGeometry.lines(found.index, found.lookup.parts.first(), found.lookup.parts.last())
                ?.takeIf { it.bottom - it.top <= cardTop() - upper }
                ?: currentGeometry.lines(found.index, found.card.touched, found.card.touched)
        }
        // Not when chapters before it leave the page, which stays where the reader took it.
        LaunchedEffect(card?.card, sideways, height, size) {
            if (card == null) return@LaunchedEffect
            // Once the card is laid out, and the page is in its place.
            withFrameNanos { }
            snapshotFlow { placed || !reader.follow }.first { it }
            val its = currentControls.found() ?: return@LaunchedEffect
            if (currentGeometry.lines(its.index, its.card.touched, its.card.touched) == null) {
                forTheVoice { list.scrollToItem(currentPage.lines[its.index], -highest().roundToInt() + list.layoutInfo.beforeContentPadding) }
                withFrameNanos { }
            }
            val room = cardTop() - upper
            val spot = currentControls.found()?.let(::spotOf) ?: return@LaunchedEffect
            val spare = ((room - (spot.bottom - spot.top)) / 2).coerceAtLeast(0f)
            val over = spot.bottom + minOf(underWord, spare) - cardTop()
            val under = spot.top - minOf(overWord, spare) - upper
            if (over > 0) glide(over) else if (under < 0) glide(under)
        }
        LaunchedEffect(word?.id) {
            val id = word?.id ?: return@LaunchedEffect
            // The line that tells of a failure makes the card taller after it opened.
            snapshotFlow { saving.failureOf(id) }.drop(1).filterNotNull().collect {
                repeat(2) { withFrameNanos { } }
                val spot = controls.found()?.let(::spotOf) ?: return@collect
                // One that the reader scrolled away stays there.
                if (spot.top >= cardTop()) return@collect
                val over = minOf(spot.bottom - cardTop(), spot.top - upper)
                coroutineScope { if (over > 0) launch { glide(over) } }
            }
        }
        LaunchedEffect(controls, controls.unseen) {
            val index = controls.unseen ?: return@LaunchedEffect
            val spot = currentGeometry.translation(index, controls.folds.height(index), if (large) with(density) { CONTROLS_UNDER.toPx() } else 0f)
            val over = if (spot == null) 0f else spot.bottom + underTranslation - floor()
            // In a scope of its own, so that after a finger stops the glide it can still be asked for again.
            coroutineScope {
                // It comes into view, but never past its own first line.
                if (spot != null && over > 0) launch { glide(minOf(over, (spot.top - barHeight - overWord).coerceAtLeast(0f))) }
            }
            controls.unseen = null
        }

        // Scrolling by hand is respected until following would not move the page. Kept out of the
        // effect, since the dock changes its height as the notice comes.
        val currentSpot by rememberUpdatedState(::spot)
        val currentComfortable by rememberUpdatedState(::comfortable)
        val currentInSight by rememberUpdatedState(::inSight)
        LaunchedEffect(list) {
            snapshotFlow { list.isScrollInProgress && gliding == 0 }.drop(1).collect { byHand ->
                // What the reader asked for while the page was still moving wins over where it stops.
                if (!byHand && reader.follow) return@collect
                if (byHand) currentControls.closeChoices()
                val comfortable = !byHand && currentSpot(spoken)?.let { currentComfortable(it) } == true
                val inSight = !byHand && looking.tuning && currentInSight()
                letRest = inSight && !comfortable
                reader.follow = comfortable || inSight
            }
        }
        LaunchedEffect(page.opening) {
            snapshotFlow { spoken }.drop(1).collect {
                if (!reader.follow && currentSpot(it)?.let { spot -> currentComfortable(spot) } == true) reader.follow = true
            }
        }

        // The choices cover some of the page. Once they are laid out, what is spoken has to be over them.
        LaunchedEffect(looking.choices) {
            if (looking.choices == null) return@LaunchedEffect
            repeat(2) { withFrameNanos { } }
            if (reader.follow && !currentInSight()) controls.settle()
        }

        // The top bar comes back over the page, which goes down clear of it once.
        var clears by remember { mutableIntStateOf(0) }
        LaunchedEffect(clears) {
            if (clears == 0) return@LaunchedEffect
            repeat(2) { withFrameNanos { } }
            currentSpot(spoken)?.takeUnless { currentComfortable(it) }?.let { glide(it.top - highest()) }
        }

        fun openSettings() {
            val sighted = inSight()
            holdPage()
            controls.openSettings()
            reader.follow = sighted
        }

        // Counts the times they were closed, since what takes the focus then has to be on the screen first.
        var tuned by remember { mutableIntStateOf(0) }
        fun closeSettings() {
            val sighted = inSight() || gliding > 0
            holdPage()
            controls.closeSettings()
            // With a translation open the page does not go to the voice by itself. One that waits for it had been scrolled
            // away from, or the bar with the control would not have been there.
            if (looking.open && sighted) clears++
            if (looking.interrupts) reader.follow = false
            tuned++
        }
        // The image goes over the settings, and closes first.
        BackHandler(tuning && looking.enlarged == null) { closeSettings() }
        val currentBarShown by rememberUpdatedState(barShown)
        LaunchedEffect(tuned) {
            if (tuned == 0) return@LaunchedEffect
            delay(TOLD_MS)
            (if (currentBarShown) settingsFocus else toggleFocus).requestFocus()
        }

        DisposableEffect(playing) {
            view.keepScreenOn = playing
            onDispose { view.keepScreenOn = false }
        }
        // It goes while the voice leads, so that no clock sits over the moving text.
        StatusBar(barShown && !sideways)

        // The voice turns the page over: the new block comes in as the previous one leaves.
        val turn = remember { Animatable(1f) }
        var turned by remember(page.chapters.first().id) { mutableIntStateOf(-1) }
        var leaving by remember { mutableIntStateOf(-1) }
        LaunchedEffect(page.chapters.first().id) {
            snapshotFlow { spoken }.collectLatest {
                // A chapter whose text is still loading takes the block from the last sentence, which waits for it.
                if (it < 0) delay(TURN_MS.toLong())
                if (it == turned) return@collectLatest
                leaving = turned
                turned = it
                if (leaving >= 0) {
                    turn.snapTo(0f)
                    turn.animateTo(1f, tween(TURN_MS, easing = TURN_EASING))
                } else {
                    turn.snapTo(1f)
                }
                leaving = -1
            }
        }
        // The other sentences keep their controls out of sight while the voice leads.
        val others = remember { Animatable(1f) }
        LaunchedEffect(leading) { others.animateTo(if (leading) 0f else 1f, tween(FADE_MS)) }

        // Said when the voice gets to the end of the page, and not when the page opens there.
        var stopped by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) {
            snapshotFlow { ended && coming() == currentPage.lines.size }.drop(1).collect { stopped = it }
        }

        val edges = if (woven) remember(density) { Edges(density, 1.5.dp) } else null
        val pageWidth = Modifier.fillMaxWidth()
        val dockInsets = WindowInsets.safeDrawing.only(
            if (sideways) WindowInsetsSides.Right + WindowInsetsSides.Vertical else WindowInsetsSides.Horizontal,
        )
        val below = if (sideways) 8.dp else maxOf(12.dp, WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())

        val away by remember(page, sideways) {
            derivedStateOf {
                // Read so that it is asked again when the page moves.
                list.layoutInfo
                if (spoken < 0) return@derivedStateOf 0
                val spot = spotAlone(spoken)
                when {
                    spot == null -> if (rowOf(spoken) < list.firstVisibleItemIndex) -1 else 1
                    spot.top < barHeight -> -1
                    spot.bottom > floor() -> 1
                    else -> 0
                }
            }
        }
        val failed by remember { derivedStateOf { listening().failed } }
        val backToVoice = if (!reader.follow && away != 0) {
            Notice(icon = if (away < 0) Icon.UP else Icon.DOWN, offers = stringResource(R.string.back_to_voice)) {
                toVoice = true
                reader.follow = true
            }
        } else {
            null
        }
        // What was told of a timer that ended, which another notice can take the place of, is not said again.
        var told by remember { mutableStateOf<EndedTimer?>(null) }
        val telling = sleep.ended.takeIf { looking.onDock == null && !failed && !(playing && backToVoice != null) }
        DisposableEffect(telling) { onDispose { told = telling ?: told } }
        val notice: Notice? = when {
            looking.onDock != null -> null
            failed -> Notice(says = stringResource(R.string.cannot_play))
            telling != null -> {
                // No way back while the voice is still at that sentence.
                val back = setAt?.takeUnless { spoken >= 0 && page.place(spoken) == SentencePlace(it.reading.id, it.sentence.at) }
                Notice(
                    says = stringResource(R.string.timer_ended),
                    offers = back?.let { stringResource(R.string.back_to_set) },
                    said = told === telling,
                ) { back?.let { lead(it.reading, it.sentence) } }
            }
            else -> offer?.let { way ->
                val above = page.lines[way.to.coerceIn(0, page.lines.lastIndex)] <= list.firstVisibleItemIndex
                Notice(icon = if (above) Icon.UP else Icon.DOWN, offers = stringResource(R.string.back_to_place)) {
                    reader.offer = null
                    lead(way.to)
                }
            } ?: backToVoice
        }

        // With a card open, a margin whose icon is out of sight only closes it.
        fun outOfSight(index: Int) = looking.card != null && leading && index != spoken && index != opened

        // On its side the card is over the page, whose end has to come out from under it.
        val underCard = if (sideways && onDock != null) with(density) { cardHeight.toDp() } else 0.dp
        val hidden by rememberUpdatedState(if (sideways && onDock != null) cardHeight else 0)
        // And what takes the focus has to be over it.
        val overCard = remember {
            object : BringIntoViewSpec {
                override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) =
                    super.calculateScrollDistance(offset, size, containerSize - hidden)
            }
        }

        // A keyboard or a screen reader says which picture, and a touch can be one to close what is open.
        val meant = givesFocus()
        val currentClose by rememberUpdatedState(::closeSettings)
        val text: @Composable (Modifier) -> Unit = { modifier ->
            // A touch on the page closes the settings and does nothing else. A scroll does not.
            val touched = if (tuning) Modifier.pointerInput(Unit) { onTouchAnywhere { currentClose() } } else Modifier
            Box(modifier.graphicsLayer { alpha = jumpFade.value }.then(touched).then(if (looking.enlarged != null) Modifier.clearAndSetSemantics {} else Modifier)) {
                LazyColumn(
                    // It ends where the dock starts, so that what has the focus is never behind it.
                    Modifier.fillMaxSize().padding(bottom = if (sideways) 0.dp else with(density) { dockHeight.toDp() })
                        // What nothing on the page answers to closes the card.
                        .pointerInput(Unit) { detectTapGestures { currentControls.closeCard() } },
                    state = list,
                    horizontalAlignment = Alignment.CenterHorizontally,
                    contentPadding = PaddingValues(top = top, bottom = if (tuning) pageHeight else pageHeight * 0.38f + underCard),
                ) {
                    items(page.rows.size, key = { page.rows[it].key }, contentType = { page.rows[it]::class }) { position ->
                        when (val row = page.rows[position]) {
                            is PageRow.Title -> Title(row.reading, left + gutter, side + gutter, follows = position > 0, pageWidth)
                            is PageRow.End -> End(row.reading, left + gutter, side + gutter, stopped, pageWidth) {
                                leave { onBook(row.reading.bookFingerprint) }
                            }
                            is PageRow.Picture -> PictureRow(
                                row,
                                pictures,
                                takesFocus = controls.focusToPicture == row.place,
                                PictureActions(
                                    touch = { glided ->
                                        // The touch that stopped the page is not one to scroll it away.
                                        if (glided) reader.follow = true
                                        controls.enlarge(row.place, meant = meant())
                                    },
                                    gliding = { gliding > 0 && reader.follow && !looking.tuning },
                                ),
                                pageWidth,
                            )
                            is PageRow.Formula -> FormulaRow(row, pictures, pageWidth)
                            is PageRow.TableRows -> TableRow(row, tableOf(row.block), pictures, pageWidth)
                            is PageRow.TableEnd -> TableEnd(row, tableOf(row.block), pictures, pageWidth)
                            is PageRow.Line -> {
                                val index = row.index
                                val now by remember(index) { derivedStateOf { spoken == index } }
                                val covered = when (index) {
                                    turned -> Cover.ARRIVING
                                    leaving -> Cover.LEAVING
                                    else -> Cover.NONE
                                }
                                SentenceRow(
                                    row,
                                    SentenceLook(gutter, left, side, edge, large, size, edges, covered, playing && index == turned),
                                    SentenceLookups(
                                        card?.lookup?.takeIf { card.index == index },
                                        opened == index,
                                        controls.folds.share(index),
                                        { controls.folds.height(index, it) },
                                        controls.focusTo == index,
                                    ),
                                    spoken = now,
                                    turn = { turn.value },
                                    others = { others.value },
                                    onLayout = { layouts[index] = it },
                                    actions = SentenceActions(
                                        play = { jump(index) },
                                        translate = { controls.translate(index) },
                                        margin = { glided, action ->
                                            if (glided) reader.follow = true
                                            if (outOfSight(index)) controls.closeCard() else action()
                                        },
                                        touch = { at, glided ->
                                            val near = if (looking.card != null) 0f else with(density) { NEAR.toPx() }
                                            val word = layouts[index]?.wordAt(at, near, row.sentence, row.shown)
                                            val image = layouts[index]?.imageAt(at, near, row.shown)
                                            // The touch that stopped the page is not one to scroll it away.
                                            if (glided) reader.follow = true
                                            // The nearest of both. An image can be in the middle of a word.
                                            if (image != null && (word == null || image.second <= word.second)) {
                                                controls.enlarge(row.imagePlace(image.first), meant = false)
                                            } else {
                                                controls.touch(index, word?.first)
                                            }
                                        },
                                        lookUp = { controls.lookUpFirst(index) },
                                        enlarge = { controls.enlarge(row.imagePlace(it), meant = true) },
                                        gliding = { gliding > 0 && reader.follow && !looking.tuning },
                                    ),
                                    modifier = pageWidth.zIndex(if (index == turned) 2f else if (index == leaving) 1f else 0f),
                                )
                            }
                        }
                    }
                }
                AnimatedVisibility(barShown, enter = fadeIn(tween(BAR_MS)), exit = fadeOut(tween(BAR_MS))) {
                    TopBar(page, listening, sideways, settingsFocus, onSettings = ::openSettings) { leave(onLibrary) }
                }
            }
        }
        val wordCard: @Composable (Modifier, WindowInsets) -> Unit = { modifier, insets ->
            card?.let { found ->
                val reading = page.line(found.index).reading
                WordCard(
                    found.lookup,
                    reading.language,
                    reading.translationLanguage,
                    CardLook(size, large, edges, pageHeight * 0.34f, insets),
                    hearing.sounding,
                    controls.cardFocus,
                    CardActions(
                        hear = found.lookup.hear?.let { times -> { hearing.hear(reading.audio, times, listening().speed) } },
                        save = word?.takeIf { it.canBeSaved }?.let {
                            SaveAction(saving.isSaved(it.id), saving.failureOf(it.id)) { saving.toggle(it) }
                        },
                        sentence = { controls.translateFrom(found) }.takeIf { found.lookup.sentence },
                        step = { way -> controls.step(found, way) },
                        close = controls::closeCard,
                    ),
                    modifier,
                )
            }
        }
        val speed by remember { derivedStateOf { listening().speed } }
        val sleepMinutes by remember(page) {
            derivedStateOf {
                sleep.timer?.let { timer ->
                    val now = listening()
                    val reading = page.chapters.find { it.id == now.id }
                    wholeMinutes(timer.leftMs(reading?.leftMs(now) ?: 0)).coerceAtLeast(1)
                }
            }
        }
        // The timer itself changes each time it is counted.
        val sleepUntil by remember { derivedStateOf { sleep.timer?.until } }
        val choices: @Composable (Modifier, WindowInsets) -> Unit = { modifier, insets ->
            when (val open = looking.choices) {
                OnDock.Choices.SPEED -> DockChoices(
                    stringResource(R.string.speed),
                    about = null,
                    Settings.SPEEDS.map { offered ->
                        Option(stringResource(R.string.speed_value, speedName(offered)), offered == speed) {
                            player.setPlaybackSpeed(offered)
                            refresh()
                            chosen(open)
                        }
                    },
                    columns = 5,
                    edges,
                    insets,
                    modifier,
                )
                OnDock.Choices.SLEEP -> {
                    fun option(label: String, until: SleepUntil?, span: Int = 1) = Option(label, sleepUntil == until, span = span) {
                        sleep.set(until, if (spoken < 0) null else currentPage.place(spoken))
                        chosen(open)
                    }
                    DockChoices(
                        stringResource(R.string.sleep),
                        stringResource(R.string.sleep_about),
                        SleepUntil.OFFERED.map { option(stringResource(R.string.minutes, it.minutes), it) } +
                            option(stringResource(R.string.off), null) +
                            option(stringResource(R.string.end_of_chapter), SleepUntil.EndOfChapter, span = 3),
                        columns = 4,
                        edges,
                        insets,
                        modifier,
                    )
                }
                null -> {}
            }
        }
        val dock: @Composable (Modifier) -> Unit = { modifier ->
            Column(
                modifier.background(palette.dock).onSizeChanged {
                    dockHeight = it.height
                    cardInDock = !sideways && onDock != null
                }.then(if (tuning || looking.enlarged != null) Modifier.clearAndSetSemantics {} else Modifier)
                    .windowInsetsPadding(dockInsets.only(WindowInsetsSides.Top)),
                verticalArrangement = Arrangement.Bottom,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val width = if (sideways) Modifier.width(DOCK_WIDTH) else Modifier.widthIn(max = 480.dp).fillMaxWidth()
                if (!sideways) {
                    wordCard(Modifier.fillMaxWidth(), dockInsets.only(WindowInsetsSides.Horizontal))
                    choices(Modifier.fillMaxWidth(), dockInsets.only(WindowInsetsSides.Horizontal))
                }
                if (notice != null) {
                    // It fills the dock, and its words are centered on the controls.
                    val beside = with(density) { sides.getRight(this, LayoutDirection.Ltr).toDp() }
                    NoticeRow(
                        notice,
                        sideways,
                        dockInsets.only(WindowInsetsSides.Horizontal),
                        if (sideways) Modifier.width(DOCK_WIDTH + beside) else Modifier.fillMaxWidth(),
                    )
                }
                Column(Modifier.windowInsetsPadding(dockInsets).then(width).padding(bottom = below)) {
                    // With large letters, a notice of two parts leaves little room on its side: play stays as tall as it was.
                    val crowded = sideways && notice?.says != null && notice.offers != null
                    if (!crowded || pageHeight >= 400.dp) ChapterLine(page, listening, edges, sideways)
                    Controls(
                        ValueControl(
                            stringResource(R.string.speed_value, speedName(speed)),
                            active = speed != 1f,
                            open = looking.choices == OnDock.Choices.SPEED,
                            choiceFocus.getValue(OnDock.Choices.SPEED),
                        ) { controls.toggle(OnDock.Choices.SPEED) },
                        ValueControl(
                            sleepMinutes?.let { stringResource(R.string.minutes, it) } ?: stringResource(R.string.off),
                            active = sleepMinutes != null,
                            open = looking.choices == OnDock.Choices.SLEEP,
                            choiceFocus.getValue(OnDock.Choices.SLEEP),
                        ) { controls.toggle(OnDock.Choices.SLEEP) },
                        playing,
                        previous = repeated != null,
                        sideways,
                        crowded,
                        DockActions(
                            repeat = onRepeat@{
                                // The next chapter's text is still loading.
                                if (spoken < 0) return@onRepeat
                                val tap = Repeated.tap(repeated, spoken, SystemClock.uptimeMillis())
                                repeated = tap
                                lead(tap.to.coerceAtMost(page.lines.lastIndex))
                            },
                            toggle = {
                                when {
                                    playing -> player.pause()
                                    // On to the next chapter if it was imported since, and to the last sentence if it is missing.
                                    ended && spoken >= 0 -> lead(coming())
                                    else -> {
                                        controls.closeAll()
                                        reader.follow = true
                                        player.prepare()
                                        player.play()
                                    }
                                }
                                refresh()
                            },
                            toggleFocus,
                        ),
                    )
                }
            }
        }
        if (sideways) {
            Row(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    CompositionLocalProvider(LocalBringIntoViewSpec provides overCard) { text(Modifier.fillMaxSize()) }
                    val beside = Modifier.align(Alignment.BottomEnd).width(min(360.dp, pageWide - DOCK_WIDTH)).onSizeChanged { cardHeight = it.height }
                    wordCard(beside, WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
                    choices(beside, WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
                }
                // The settings are wider than the dock they cover, and the page takes the width that is left.
                if (tuning) Spacer(Modifier.width(PANEL_WIDTH - DOCK_WIDTH))
                dock(Modifier.fillMaxHeight())
            }
        } else {
            text(Modifier.fillMaxSize())
            dock(Modifier.align(Alignment.BottomCenter).fillMaxWidth())
        }
        if (tuning) {
            val reading = page.chapters.last()
            val beside = with(density) { sides.getRight(this, LayoutDirection.Ltr).toDp() }
            SettingsPanel(
                settings.current,
                DressedBook(reading.bookFingerprint, reading.bookTitle, reading.binding),
                capped = with(density) { chosenSize.sp.toDp() } >= LARGEST,
                edges,
                sideways,
                change = { how ->
                    if (settings.current.how().textSize != chosenSize) holdPage()
                    settings.change(how)
                },
                onDone = ::closeSettings,
                if (sideways) {
                    Modifier.align(Alignment.CenterEnd).width(PANEL_WIDTH + beside).fillMaxHeight()
                } else {
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max = pageHeight * 0.62f)
                        .onSizeChanged { panelHeight = it.height }
                },
            )
            DisposableEffect(Unit) { onDispose { panelHeight = 0 } }
        }
        looking.enlarged?.let { place ->
            val image = page.image(place) ?: return@let
            val reading = page.chapters.first { it.id == place.chapter }
            EnlargedImage(image, reading, pictures, sideways, below, controls::closeImage)
        }
    }
}

/** Where something is on the screen. [tall] is a line of a sentence that does not fit. */
private data class Spot(val top: Float, val bottom: Float, val tall: Boolean = false)

private class Geometry(
    private val list: LazyListState,
    private val page: Page,
    private val layouts: Map<Int, TextLayoutResult>,
    /** How tall a picture is, also before it is laid out. */
    private val heightOf: (Image) -> Float,
    private val textTop: Int,
    private val gap: Float,
    private val roomAboveTitle: Float,
    /** How tall a line of the words is. */
    private val lineHeight: Float,
    private val screenHeight: Float,
) {
    private fun row(position: Int) = list.layoutInfo.visibleItemsInfo.find { it.index == position }

    private val origin get() = list.layoutInfo.viewportStartOffset

    /** Null when the sentence is not laid out. With [formulas] those that follow it count too, if all fit in the [room]. */
    fun of(index: Int, character: Int, room: Float, formulas: Boolean): Spot? {
        val spot = of(index, character, room) ?: return null
        if (!formulas || spot.tall) return spot
        val left = room - (spot.bottom - spot.top)
        val under = after(index, left)
        return if (under > 0 && under <= left) spot.copy(bottom = spot.bottom + under) else spot
    }

    /** What is between the title of a chapter and the second line of its first sentence. Without end when that is not known. */
    private fun opening(first: PageRow.Line): Float {
        val between = page.titles.getValue(first.reading.id) + 1 until page.lines[first.index]
        val illustrations = between.sumOf { position ->
            val row = page.rows[position]
            val its = row(position)?.size?.toFloat()
                ?: (row as? PageRow.Picture)?.block?.takeIf { it.caption == null }?.let { heightOf(it) + 2 * gap }
            (its ?: Float.POSITIVE_INFINITY).toDouble()
        }
        return illustrations.toFloat() + textTop + 2 * lineHeight
    }

    /** How tall a picture or a formula is with the room around it, its caption aside. Null for the rest. */
    private fun tallness(position: Int): Float? = when (val row = page.rows[position]) {
        is PageRow.Picture -> heightOf(row.block) + 2 * gap
        // One of text is laid out as the words are, and most are one line.
        is PageRow.Formula -> row(position)?.size?.toFloat() ?: (lineHeight + 2 * gap)
        else -> null
    }

    /** How far down the formulas reach that come right after a sentence, or anything over [most]. */
    private fun after(index: Int, most: Float): Float {
        var reach = 0f
        var height = 0f
        for (position in page.lines[index] + 1..page.rows.lastIndex) {
            val row = page.rows[position]
            if (row !is PageRow.Formula && (row as? PageRow.Picture)?.block?.formula != true) break
            val its = tallness(position)!!
            reach = height + its
            if (reach > most) break
            height += row(position)?.size?.toFloat() ?: its
        }
        return reach
    }

    /**
     * The formulas that are read [saying] before or after the words: as many as fit in the [room] from the first on, with
     * what is between them. When all of it fits with the sentence too, [whole] counts it. Null when they are not laid out.
     */
    fun formulas(index: Int, saying: Saying, room: Float, whole: Boolean): Spot? {
        val rows = page.formulas(index, saying)
        val words = if (whole) of(index, 0, room)?.takeUnless { it.tall } else null
        val item = row(rows.first())
        // The title that the chapter comes in with is over them.
        val titled = if (item == null) row(page.lines[index]) == null else words != null && words.top <= item.offset - origin
        if (saying == Saying.BEFORE && titled) return words
        if (item == null) return null
        val top = (item.offset - origin).toFloat()
        var reach = 0f
        var height = 0f
        var all = true
        for (position in rows.first()..rows.last()) {
            val its = tallness(position)
            if (position in rows) {
                all = reach == 0f || height + its!! <= room
                if (!all) break
                reach = height + its!!
            }
            val size = row(position)?.size?.toFloat() ?: its
            if (size == null) {
                all = false
                break
            }
            height += size
        }
        val its = Spot(top, top + minOf(reach, room))
        if (words == null || !all) return its
        return Spot(minOf(words.top, top), maxOf(words.bottom, its.bottom)).takeIf { it.bottom - it.top <= room } ?: its
    }

    fun of(index: Int, character: Int, room: Float): Spot? {
        if (index !in page.lines.indices) return null
        val line = page.line(index)
        // A new chapter comes in with its title.
        val title = if (line.first && index > 0) row(page.titles.getValue(line.reading.id)) else null
        val from = title?.let { it.offset - origin + roomAboveTitle }
        val item = row(page.lines[index])
            // Its title is in sight and it is not, so it ends at the end of the screen or further. With so much between
            // them that it would stay there when the title is where it goes, only its own row brings it in.
            ?: return title?.takeIf { it.size - roomAboveTitle + opening(line) <= room }?.let { Spot(from!!, maxOf(from, screenHeight)) }
        val above = if (line.opensParagraph) gap else 0f
        val top = item.offset - origin + above
        val bottom = item.offset - origin + item.size - if (line.closesParagraph) gap else 0f
        if (bottom - top > room) {
            val layout = layouts[index] ?: return Spot(top, bottom)
            val at = layout.getLineForOffset(line.shown.start(character))
            val lineTop = top + textTop + layout.getLineTop(at)
            val high = layout.getLineBottom(at) - layout.getLineTop(at)
            return Spot(lineTop, lineTop + high * 2.5f, tall = true)
        }
        if (from != null && bottom - from <= room) return Spot(from, bottom)
        return Spot(top, bottom)
    }

    /** The lines of the words from [first] to [last]. Null when the sentence is not laid out. */
    fun lines(index: Int, first: Span, last: Span): Spot? {
        val line = page.line(index)
        val item = row(page.lines[index]) ?: return null
        val layout = layouts[index] ?: return null
        val top = item.offset - origin + textTop + if (line.opensParagraph) gap else 0f
        val from = layout.getLineForOffset(line.shown.start(first.from))
        val to = layout.getLineForOffset((line.shown.end(last.to) - 1).coerceAtLeast(0))
        return Spot(top + layout.getLineTop(from), top + layout.getLineBottom(to))
    }

    /** The translation of a sentence, [height] tall and over the [controls] that are under the words. */
    fun translation(index: Int, height: Int, controls: Float): Spot? {
        val item = row(page.lines[index]) ?: return null
        val bottom = item.offset - origin + item.size - if (page.line(index).closesParagraph) gap else 0f
        return Spot(bottom - controls - height, bottom)
    }

    fun end(position: Int): Spot? = row(position)?.let { Spot((it.offset - origin).toFloat(), (it.offset - origin + it.size).toFloat()) }
}

/** A short fade of what jumped, which stays when the phone has animations removed. */
private suspend fun fade(alpha: Animatable<Float, *>) = withContext(
    object : MotionDurationScale {
        override val scaleFactor = 1f
    },
) {
    alpha.snapTo(0f)
    alpha.animateTo(1f, tween(BAR_MS))
}

/** The room above the title of a chapter: less when it [follows] another. */
private fun titleTop(follows: Boolean) = if (follows) 48.dp else 72.dp

@Composable
private fun Title(reading: Reading, start: Dp, end: Dp, follows: Boolean, modifier: Modifier) {
    val palette = LocalPalette.current
    Column(modifier.padding(start = start, end = end, top = titleTop(follows), bottom = 36.dp)) {
        Text(
            reading.title,
            Modifier.fillMaxWidth().semantics { heading() },
            color = palette.ink,
            style = words(30f, 34f, 600, reading.language).copy(letterSpacing = (-0.015).em),
        )
        Text(reading.bookTitle, Modifier.padding(top = 14.dp), color = palette.ink, style = words(14f, 20f))
    }
}

/** Where the voice stops: nothing to say after the last chapter of a Book. [stopped] once it did, on this page. */
@Composable
private fun End(reading: Reading, start: Dp, end: Dp, stopped: Boolean, modifier: Modifier, onBook: () -> Unit) {
    val palette = LocalPalette.current
    val missing = (reading.after as? After.Missing)?.chapter
    if (missing == null) {
        Spacer(modifier.height(1.dp))
        return
    }
    Column(modifier.padding(start = start, end = end, top = 36.dp, bottom = 24.dp)) {
        // A screen reader says a live region when it appears, so these are made again as the voice stops.
        key(stopped) {
            val said = if (stopped) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier
            Text(stringResource(R.string.voice_stops), said, color = palette.ink, style = words(18f, 28f, 600))
            Text(stringResource(R.string.chapter_missing, missing.title), said.padding(top = 4.dp), color = palette.ink, style = words(15f, 23f))
        }
        Box(
            Modifier.padding(top = 4.dp).heightIn(min = 48.dp).press(palette.ink, onClick = onBook),
            contentAlignment = Alignment.CenterStart,
        ) {
            Text(
                stringResource(R.string.go_to_library),
                color = palette.ink,
                style = words(15f, 23f, 600).copy(textDecoration = TextDecoration.Underline),
            )
        }
    }
}

/** Only there while the voice is not leading. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TopBar(
    page: Page,
    listening: () -> Listening,
    sideways: Boolean,
    settingsFocus: FocusRequester,
    onSettings: () -> Unit,
    onLibrary: () -> Unit,
) {
    val palette = LocalPalette.current
    val library = stringResource(R.string.library)
    val reading by remember(page) { derivedStateOf { page.chapters.find { it.id == listening().id } ?: page.chapters.last() } }
    val percent by remember(page) { derivedStateOf { (listening().positionMs * 100 / reading.durationMs).toInt().coerceIn(0, 100) } }
    val minutes by remember(page) {
        derivedStateOf {
            wholeMinutes(reading.leftMs(listening()))
        }
    }
    val ended by remember(page) { derivedStateOf { listening().ended } }
    val insets = WindowInsets.statusBarsIgnoringVisibility.union(WindowInsets.displayCutout).only(WindowInsetsSides.Top)
    // What is touched on it does not go through to the page.
    Column(Modifier.fillMaxWidth().background(palette.ground).pointerInput(Unit) {}.windowInsetsPadding(insets)) {
        Row(
            Modifier.align(Alignment.CenterHorizontally)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Left))
                .widthIn(max = if (sideways) Dp.Unspecified else 480.dp).fillMaxWidth().height(BAR_HEIGHT),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BarControl(Icon.BACK, library, Modifier, onLibrary)
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                val style = chrome(13f, 16f)
                Text(reading.title, color = palette.ink, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    if (ended) stringResource(R.string.heard_to_end) else stringResource(R.string.heard_and_left, percent, minutes),
                    color = palette.ink,
                    style = style,
                    textAlign = TextAlign.Center,
                )
            }
            BarControl(Icon.SETTINGS, stringResource(R.string.settings), Modifier.takesFocus(settingsFocus), onSettings)
        }
        Spacer(Modifier.fillMaxWidth().height(BAR_LINE).background(palette.rule))
    }
}

@Composable
private fun BarControl(icon: Icon, name: String, modifier: Modifier, onClick: () -> Unit) {
    val ink = LocalPalette.current.ink
    Box(
        modifier.size(48.dp, BAR_HEIGHT).press(ink, onClick = onClick)
            .semantics { contentDescription = name }
            .drawBehind {
                val side = 24.dp.toPx()
                icon(icon, ink, Offset((size.width - side) / 2, (size.height - side) / 2), side)
            },
    )
}

/** In real time, at the speed of the voice. */
private fun Reading.leftMs(now: Listening): Long = realMs(durationMs - now.positionMs, now.speed).coerceAtLeast(0)

/** What happened, which the notice [says], and what can be done, which it [offers]: one of them or both. */
private class Notice(
    val says: String? = null,
    val icon: Icon? = null,
    val offers: String? = null,
    /** A screen reader said it before. */
    val said: Boolean = false,
    val action: () -> Unit = {},
)

/** One at a time, on top of the dock. On its side there is no room for its two parts beside each other. */
@Composable
private fun NoticeRow(notice: Notice, sideways: Boolean, insets: WindowInsets, modifier: Modifier) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    Column(modifier.graphicsLayer { alpha = appear.value }.background(palette.voice)) {
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet))
        val both = notice.says != null && notice.offers != null
        val says: @Composable (Modifier) -> Unit = { place ->
            notice.says?.let {
                Text(
                    it,
                    place.semantics { if (!notice.said) liveRegion = LiveRegionMode.Polite }.padding(horizontal = 16.dp, vertical = 6.dp),
                    color = palette.voiceInk,
                    style = chrome(15f, 18f),
                )
            }
        }
        val offers: @Composable (Modifier) -> Unit = { place ->
            notice.offers?.let {
                Row(
                    place.heightIn(min = 48.dp).press(palette.voiceInk, onClick = notice.action)
                        .semantics(mergeDescendants = true) { if (!both) liveRegion = LiveRegionMode.Polite }
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, if (both) Alignment.Start else Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    notice.icon?.let { icon ->
                        Box(Modifier.size(20.dp).drawBehind { icon(icon, palette.voiceInk, Offset.Zero, size.width) })
                    }
                    Text(it, color = palette.voiceInk, style = chrome(15f, 18f, 600))
                }
            }
        }
        if (both && sideways) {
            Column(Modifier.windowInsetsPadding(insets)) {
                says(Modifier.padding(top = 4.dp))
                offers(Modifier.fillMaxWidth())
            }
        } else {
            Row(Modifier.fillMaxWidth().windowInsetsPadding(insets).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                // What can be done takes the room it needs, and what happened the rest.
                says(Modifier.weight(1f))
                offers(if (both) Modifier else Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ChapterLine(page: Page, listening: () -> Listening, edges: Edges?, sideways: Boolean) {
    val palette = LocalPalette.current
    val density = LocalDensity.current
    val threads = if (edges != null) remember(density) { Edges(density, 2.dp) } else null
    // In thousandths, so that the screen is not drawn again at every poll of the player.
    val heard by remember(page) {
        derivedStateOf {
            val now = listening()
            val reading = page.chapters.find { it.id == now.id }
            when {
                reading == null -> 0
                now.ended -> 1000
                else -> (now.positionMs * 1000 / reading.durationMs).toInt().coerceIn(0, 1000)
            }
        }
    }
    val percent by remember(page) { derivedStateOf { heard / 10 } }
    val says = stringResource(R.string.chapter_heard, percent)
    val shape = if (edges != null) {
        Modifier.padding(bottom = 10.dp).fillMaxWidth().height(24.dp)
    } else {
        Modifier.padding(start = 18.dp, end = 18.dp, top = 14.dp, bottom = 10.dp).fillMaxWidth().height(20.dp)
    }
    Box(
        shape.semantics { contentDescription = says }
            .drawBehind { chapterLine(palette, threads, if (sideways) 16 else 32, heard / 1000f) },
    )
}

/** Gives each touch on any part of this element, and nothing under it. What moves the page is still for the page. */
private suspend fun PointerInputScope.onTouchAnywhere(onTouch: () -> Unit) = awaitEachGesture {
    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
    while (true) {
        val change = awaitPointerEvent(PointerEventPass.Initial).changes.find { it.id == down.id } ?: return@awaitEachGesture
        if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) return@awaitEachGesture
        if (!change.pressed) {
            change.consume()
            return@awaitEachGesture onTouch()
        }
    }
}

private val BAR_HEIGHT = 56.dp
private val BAR_LINE = 1.dp

/** The reading text grows up to here, with the size that was chosen and the font scale of the phone. */
private val LARGEST = 48.dp

/** How wide the dock is on its side, and the settings over it. */
internal val DOCK_WIDTH = 168.dp
private val PANEL_WIDTH = 320.dp

/** A touch this far from a word still counts for it. */
private val NEAR = 20.dp

private const val PLAYING_POLL_MS = 50L
private const val PAUSED_POLL_MS = 200L

/** The page starts to move this long before the next sentence, so that it is still when the block turns. */
private const val LEAD_MS = 750L
private const val FOLLOW_MS = 700
private const val TURN_MS = 600
internal const val FADE_MS = 300
private const val BAR_MS = 200
internal const val APPEAR_MS = 150
internal val TURN_EASING = CubicBezierEasing(0.65f, 0f, 0.35f, 1f)
