package app.awen.reader

import android.app.Activity
import android.os.SystemClock
import android.view.WindowInsets as ViewInsets
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.EaseInOutSine
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.areStatusBarsVisible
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
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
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
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import app.awen.core.After
import app.awen.core.Repeated
import app.awen.core.Sentence
import app.awen.core.WayBack
import app.awen.core.characterAt
import app.awen.core.spokenAt
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterIsInstance
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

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

private sealed interface PageRow {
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
    ) : PageRow {
        override val key get() = "${reading.id}/$number"
    }

    data class End(val reading: Reading) : PageRow {
        override val key get() = "${reading.id}/end"
    }
}

/** The chapters on the page, one after the other, as rows of a list. */
private class Page(val chapters: List<Reading>) {
    val rows = mutableListOf<PageRow>()

    /** The row of each sentence. */
    val lines = mutableListOf<Int>()

    /** The index of the first sentence of each chapter, by its id. */
    val starts = mutableMapOf<String, Int>()

    private val sentences = chapters.associate { reading -> reading.id to reading.paragraphs.flatten() }

    init {
        for (reading in chapters) {
            rows += PageRow.Title(reading)
            starts[reading.id] = lines.size
            reading.paragraphs.forEachIndexed { p, paragraph ->
                paragraph.forEachIndexed { i, sentence ->
                    lines += rows.size
                    rows += PageRow.Line(
                        reading,
                        sentence,
                        lines.size - 1,
                        lines.size - 1 - starts.getValue(reading.id),
                        opensParagraph = i == 0 && p > 0,
                        closesParagraph = i == paragraph.lastIndex && p < reading.paragraphs.lastIndex,
                        first = p == 0 && i == 0,
                    )
                }
            }
        }
        chapters.lastOrNull()?.let { rows += PageRow.End(it) }
    }

    /** The same while chapters are only added to the page. */
    val opening get() = chapters.first().paragraphs

    /** The index of the first sentence of the chapter after this one, when it is on the page. */
    fun next(id: String): Int? = chapters.getOrNull(chapters.indexOfFirst { it.id == id } + 1)?.let { starts[it.id] }

    fun line(index: Int): PageRow.Line = rows[lines[index]] as PageRow.Line

    fun sentencesOf(id: String): List<Sentence> = sentences[id].orEmpty()
}

/** The page once [reading], the chapter in the player, is loaded. */
private fun List<Reading>.showing(reading: Reading): List<Reading> {
    val at = indexOfFirst { it.id == reading.id }
    return when {
        // Its text was not there ahead of the voice.
        at < 0 && (lastOrNull()?.after as? After.Here)?.chapter?.id == reading.id -> this + reading
        // One that an import replaced starts the page over.
        at < 0 || this[at].paragraphs != reading.paragraphs -> listOf(reading)
        else -> updating(at, reading)
    }
}

/** The page with [next] after the chapter with this [id], or with nothing after it. */
private fun List<Reading>.followedBy(next: Reading?, id: String): List<Reading> {
    val at = indexOfFirst { it.id == id } + 1
    val known = getOrNull(at)
    val same = next != null && known?.id == next.id && known.paragraphs == next.paragraphs
    return if (same) updating(at, next) else take(at) + listOfNotNull(next)
}

/** Keeps the text it had, which is the same, so that comparing it costs nothing. */
private fun List<Reading>.updating(at: Int, reading: Reading) =
    toMutableList().also { it[at] = reading.copy(paragraphs = this[at].paragraphs) }

/**
 * One chapter being read and heard, and those that follow it. What it does is in
 * docs/spec/playback.md, and how it looks in DESIGN.md.
 *
 * [load] gives the chapter with an id, and [version] changes when the Library may have.
 */
@Composable
fun ReadingScreen(
    player: Player?,
    load: suspend (String) -> Reading?,
    version: Any?,
    onLibrary: () -> Unit,
    onBook: (String) -> Unit,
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
    val currentLoad by rememberUpdatedState(load)
    LaunchedEffect(id, version) {
        val reading = id?.let { currentLoad(it) } ?: return@LaunchedEffect
        chapters = chapters.showing(reading)
        // The next one is there ahead of the voice, so that the page glides into it in time.
        val next = (reading.after as? After.Here)?.let { currentLoad(it.chapter.id) }
        chapters = chapters.followedBy(next, reading.id)
    }
    val page = remember(chapters) { Page(chapters) }
    val reader = Reader(
        rememberSaveable { mutableStateOf(true) },
        rememberSaveable(stateSaver = OfferSaver) { mutableStateOf(null) },
        rememberLazyListState(),
    )
    val binding = chapters.lastOrNull()?.binding
    val palette = paletteFor(binding)
    CompositionLocalProvider(LocalPalette provides palette) {
        Box(Modifier.fillMaxSize().background(palette.ground)) {
            if (player != null && page.lines.isNotEmpty()) {
                Following(player, page, reader, isWoven(binding), listening, { latest.value = player.listening() }, onLibrary, onBook)
            }
        }
    }
}

/** What the reader did, which stays while the screen is off. */
private class Reader(follow: MutableState<Boolean>, offer: MutableState<Offer?>, val list: LazyListState) {
    var follow by follow
    var offer by offer
}

/** The way back, to a sentence of the page that starts with the chapter [from]. */
private data class Offer(val back: WayBack, val from: String)

private val OfferSaver = listSaver<Offer?, Any>(
    save = { offer -> offer?.let { listOf(it.back.to, it.back.until, it.from) }.orEmpty() },
    restore = { Offer(WayBack(it[0] as Int, it[1] as Long), it[2] as String) },
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Following(
    player: Player,
    page: Page,
    reader: Reader,
    woven: Boolean,
    listening: () -> Listening,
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

    /**
     * The sentence to have in view, or past the last one for the end of the voice. It comes a little before the voice
     * gets there, even into the next chapter, unless the page is to jump instead of glide.
     */
    fun coming(): Int {
        val now = listening()
        val chapter = currentPage.chapters.find { it.id == now.id } ?: return -1
        val next = currentPage.next(chapter.id)
        if (now.ended) return next ?: currentPage.lines.size
        val ahead = if (now.playing && motion?.scaleFactor != 0f) (LEAD_MS * now.speed).toLong() else 0
        if (ahead > 0 && next != null && now.positionMs + ahead >= chapter.durationMs) return next
        return spokenIn(ahead)
    }
    val spoken by remember { derivedStateOf { spokenIn() } }
    val playing by remember { derivedStateOf { listening().playing } }
    val ended by remember { derivedStateOf { listening().ended } }
    // One made on another page counts for nothing.
    val offer = reader.offer?.takeIf { it.from == page.chapters.first().id }?.back
    var repeated by remember { mutableStateOf<Repeated?>(null) }
    offer?.let { LaunchedEffect(it) { delay(it.until - SystemClock.uptimeMillis()); reader.offer = null } }
    repeated?.let { LaunchedEffect(it) { delay(it.until - SystemClock.uptimeMillis()); repeated = null } }

    /** Every order from the reader brings the page back to the voice. */
    fun lead(index: Int) {
        val line = currentPage.line(index.coerceIn(0, currentPage.lines.lastIndex))
        reader.follow = true
        if (player.currentMediaItem?.mediaId == line.reading.id) {
            player.seekTo(line.sentence.startMs)
        } else {
            player.setMediaItem(chapterItem(line.reading.id, line.reading.title, line.reading.bookTitle), line.sentence.startMs)
        }
        player.prepare()
        player.play()
        refresh()
    }

    fun jump(index: Int) {
        val back = WayBack.after(offer, spoken.coerceAtLeast(0), index, SystemClock.uptimeMillis())
        reader.offer = back?.let { Offer(it, currentPage.chapters.first().id) }
        lead(index)
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val sideways = maxWidth > maxHeight && maxHeight <= 520.dp
        val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
        val list = reader.list
        val layouts = remember(page.opening) { HashMap<Int, TextLayoutResult>() }
        val height = constraints.maxHeight.toFloat()
        val pageHeight = maxHeight
        var dockHeight by remember { mutableIntStateOf(0) }
        val top = WindowInsets.statusBarsIgnoringVisibility.union(WindowInsets.displayCutout).asPaddingValues().calculateTopPadding()
        // Known before the top bar shows, so that it never comes over the sentence it was waiting for.
        val barHeight by rememberUpdatedState(with(density) { (top + BAR_HEIGHT + BAR_LINE).toPx() })
        val size = with(density) { min(18.sp.toDp(), 48.dp) }
        val large = size >= 26.dp
        val gutter = if (large) 16.dp else 48.dp
        val textTop = with(density) { 12.dp.roundToPx() }

        // What has to stay in sight is comfortable between highest() and lowest().
        fun floor() = if (sideways) height else height - dockHeight
        val overBar = with(density) { 24.dp.toPx() }
        fun highest() = maxOf(height * 0.12f, barHeight + overBar)
        fun lowest() = floor() - height * 0.1f
        fun room() = lowest() - highest()
        // The page is at most 480dp wide, and its margins reach the edges of the screen.
        val side = if (sideways) 0.dp else ((maxWidth - 480.dp) / 2).coerceAtLeast(0.dp)
        // The words keep clear of the camera, and the margin beside them does not: it reaches the edge of the screen.
        val left = side + with(density) { sides.getLeft(this, LayoutDirection.Ltr).toDp() }
        val edge = if (side > 0.dp) left else 0.dp
        val geometry = Geometry(list, page, layouts, textTop, with(density) { 12.dp.toPx() }, with(density) { titleTop(follows = true).toPx() }, height)
        val currentGeometry by rememberUpdatedState(geometry)

        /** The part of the page the voice is at: a sentence, or in one that does not fit, its line. */
        fun spot(index: Int): Spot? {
            val now = listening()
            val character = if (index == spoken && index >= 0) {
                currentPage.line(index).sentence.characterAt(now.positionMs)
            } else {
                0
            }
            return currentGeometry.of(index, character, room())
        }
        fun comfortable(spot: Spot) = spot.top >= highest() - 1 && spot.bottom <= lowest() + 1
        fun rowOf(index: Int) = if (index < currentPage.lines.size) currentPage.lines[index] else currentPage.rows.lastIndex

        val jumpFade = remember { Animatable(1f) }
        val view = LocalView.current
        var placed by remember { mutableStateOf(false) }

        // What the page follows: the sentence to be in view, the end of the voice, and the word in a long one.
        val target by remember {
            derivedStateOf {
                val index = coming()
                val now = listening()
                val word = if (index == spoken && index >= 0 && !now.ended) currentPage.line(index).sentence.characterAt(now.positionMs) else 0
                index to word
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
        LaunchedEffect(page.opening, reader.follow, sideways, height, size) {
            if (!reader.follow) return@LaunchedEffect
            snapshotFlow { target.takeIf { dockHeight > 0 } }.filterNotNull().collect { (index, _) ->
                if (index < 0) return@collect
                val end = index == currentPage.lines.size
                // The page rests while what is spoken sits comfortably, and glides only when it does not.
                val spot = if (end) currentGeometry.end(currentPage.rows.lastIndex) else spot(index)
                val rest = maxOf(highest(), height * 0.24f)
                if (spot == null) {
                    // Too far to glide: it comes in with a fade.
                    forTheVoice { list.scrollToItem(rowOf(index), -rest.roundToInt() + list.layoutInfo.beforeContentPadding) }
                    if (placed) fade(jumpFade)
                    placed = true
                    return@collect
                }
                placed = true
                if (comfortable(spot)) return@collect
                val to = if (spot.tall || spot.bottom - spot.top > room() * 0.6f) highest() else rest
                val distance = spot.top - to
                // In a scope of its own, so that a finger on the page stops the glide and nothing else.
                coroutineScope {
                    launch {
                        if (motion?.scaleFactor == 0f) {
                            var moved = 0f
                            forTheVoice { moved = list.scrollBy(distance) }
                            if (moved != 0f) fade(jumpFade)
                        } else {
                            forTheVoice { list.animateScrollBy(distance, tween(FOLLOW_MS, easing = EaseInOutSine)) }
                        }
                    }
                }
            }
        }

        // Scrolling by hand is respected until following would not move the page. Kept out of the
        // effect, since the dock changes its height as the notice comes.
        val currentSpot by rememberUpdatedState(::spot)
        val currentComfortable by rememberUpdatedState(::comfortable)
        LaunchedEffect(list) {
            snapshotFlow { list.isScrollInProgress && gliding == 0 }.drop(1).collect { byHand ->
                // What the reader asked for while the page was still moving wins over where it stops.
                if (byHand || !reader.follow) reader.follow = !byHand && currentSpot(spoken)?.let { currentComfortable(it) } == true
            }
        }
        LaunchedEffect(page.opening) {
            snapshotFlow { spoken }.drop(1).collect {
                if (!reader.follow && currentSpot(it)?.let { spot -> currentComfortable(spot) } == true) reader.follow = true
            }
        }

        val leading = reader.follow && playing
        DisposableEffect(playing) {
            view.keepScreenOn = playing
            onDispose { view.keepScreenOn = false }
        }
        // The status bar goes while the voice leads, so that no clock sits over the moving text. Android can drop the
        // request of a window still being made, as after a rotation, so it asks again on the focus and while it shows.
        val focused = LocalWindowInfo.current.isWindowFocused
        val barShows = WindowInsets.areStatusBarsVisible
        LaunchedEffect(leading, focused, barShows) {
            val window = (view.context as? Activity)?.window ?: return@LaunchedEffect
            val bars = WindowCompat.getInsetsController(window, view)
            if (leading) bars.hide(ViewInsets.Type.statusBars()) else bars.show(ViewInsets.Type.statusBars())
        }
        DisposableEffect(Unit) {
            onDispose {
                val activity = view.context as? Activity
                // The screen that replaces this one after a rotation decides for itself.
                if (activity != null && !activity.isChangingConfigurations) {
                    WindowCompat.getInsetsController(activity.window, view).show(ViewInsets.Type.statusBars())
                }
            }
        }
        DisposableEffect(Unit) {
            // The dock is dark in both themes, so the icons of the navigation bar have to be light.
            val window = (view.context as? Activity)?.window
            val controller = window?.let { WindowCompat.getInsetsController(it, view) }
            val before = controller?.isAppearanceLightNavigationBars
            controller?.isAppearanceLightNavigationBars = false
            onDispose { before?.let { controller.isAppearanceLightNavigationBars = it } }
        }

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
                val spot = spot(spoken)
                when {
                    spot == null -> if (page.lines[spoken] < list.firstVisibleItemIndex) -1 else 1
                    spot.top < barHeight -> -1
                    spot.bottom > floor() -> 1
                    else -> 0
                }
            }
        }
        val failed by remember { derivedStateOf { listening().failed } }
        val notice: Notice? = when {
            failed -> Notice(null, stringResource(R.string.cannot_play), null)
            else -> offer?.let { way ->
                val above = page.lines[way.to.coerceIn(0, page.lines.lastIndex)] <= list.firstVisibleItemIndex
                Notice(if (above) Icon.UP else Icon.DOWN, stringResource(R.string.back_to_place)) {
                    reader.offer = null
                    lead(way.to)
                }
            } ?: if (!reader.follow && away != 0) {
                Notice(if (away < 0) Icon.UP else Icon.DOWN, stringResource(R.string.back_to_voice)) { reader.follow = true }
            } else {
                null
            }
        }

        val text: @Composable (Modifier) -> Unit = { modifier ->
            Box(modifier.graphicsLayer { alpha = jumpFade.value }) {
                LazyColumn(
                    // It ends where the dock starts, so that what has the focus is never behind it.
                    Modifier.fillMaxSize().padding(bottom = if (sideways) 0.dp else with(density) { dockHeight.toDp() }),
                    state = list,
                    horizontalAlignment = Alignment.CenterHorizontally,
                    contentPadding = PaddingValues(top = top, bottom = pageHeight * 0.38f),
                ) {
                    items(page.rows.size, key = { page.rows[it].key }, contentType = { page.rows[it]::class }) { position ->
                        when (val row = page.rows[position]) {
                            is PageRow.Title -> Title(row.reading, left + gutter, side + gutter, follows = position > 0, pageWidth)
                            is PageRow.End -> End(row.reading, left + gutter, side + gutter, stopped, pageWidth) {
                                onBook(row.reading.bookFingerprint)
                            }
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
                                    SentenceLook(gutter, left, side, edge, large, size, edges, covered, playing && index == turned, leading),
                                    spoken = now,
                                    turn = { turn.value },
                                    others = { others.value },
                                    onLayout = { layouts[index] = it },
                                    onPlay = { jump(index) },
                                    modifier = pageWidth.zIndex(if (index == turned) 2f else if (index == leaving) 1f else 0f),
                                )
                            }
                        }
                    }
                }
                AnimatedVisibility(!leading, enter = fadeIn(tween(BAR_MS)), exit = fadeOut(tween(BAR_MS))) {
                    TopBar(page, listening, sideways, onLibrary)
                }
            }
        }
        val dock: @Composable (Modifier) -> Unit = { modifier ->
            Column(
                modifier.background(palette.dock).onSizeChanged { dockHeight = it.height },
                verticalArrangement = Arrangement.Bottom,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val width = if (sideways) Modifier.width(168.dp) else Modifier.widthIn(max = 480.dp).fillMaxWidth()
                if (notice != null) {
                    // It fills the dock, and its words are centered on the controls.
                    val beside = with(density) { sides.getRight(this, LayoutDirection.Ltr).toDp() }
                    NoticeRow(
                        notice,
                        dockInsets.only(WindowInsetsSides.Horizontal),
                        if (sideways) Modifier.width(168.dp + beside) else Modifier.fillMaxWidth(),
                    )
                }
                Column(Modifier.windowInsetsPadding(dockInsets).then(width).padding(bottom = below)) {
                    ChapterLine(page, listening, edges, sideways)
                    Controls(
                        playing,
                        previous = repeated != null,
                        sideways,
                        onRepeat = onRepeat@{
                            // The next chapter's text is still loading.
                            if (spoken < 0) return@onRepeat
                            val tap = Repeated.tap(repeated, spoken, SystemClock.uptimeMillis())
                            repeated = tap
                            lead(tap.to.coerceAtMost(page.lines.lastIndex))
                        },
                        onToggle = {
                            when {
                                playing -> player.pause()
                                // On to the next chapter if it was imported since, and to the last sentence if it is missing.
                                ended && spoken >= 0 -> lead(coming())
                                else -> {
                                    reader.follow = true
                                    player.prepare()
                                    player.play()
                                }
                            }
                            refresh()
                        },
                    )
                }
            }
        }
        if (sideways) {
            Row(Modifier.fillMaxSize()) {
                text(Modifier.weight(1f).fillMaxHeight())
                dock(Modifier.fillMaxHeight())
            }
        } else {
            text(Modifier.fillMaxSize())
            dock(Modifier.align(Alignment.BottomCenter).fillMaxWidth())
        }
    }
}

/** Where something is on the screen. [tall] is a line of a sentence that does not fit. */
private data class Spot(val top: Float, val bottom: Float, val tall: Boolean = false)

private class Geometry(
    private val list: LazyListState,
    private val page: Page,
    private val layouts: Map<Int, TextLayoutResult>,
    private val textTop: Int,
    private val gap: Float,
    private val roomAboveTitle: Float,
    private val screenHeight: Float,
) {
    private fun row(position: Int) = list.layoutInfo.visibleItemsInfo.find { it.index == position }

    private val origin get() = list.layoutInfo.viewportStartOffset

    /** Null when the sentence is not laid out. */
    fun of(index: Int, character: Int, room: Float): Spot? {
        if (index !in page.lines.indices) return null
        val line = page.line(index)
        // A new chapter comes in with its title.
        val title = if (line.first && index > 0) row(page.lines[index] - 1) else null
        val from = title?.let { it.offset - origin + roomAboveTitle }
        val item = row(page.lines[index])
            // Its title is in sight and it is not, so it ends at the end of the screen or further.
            ?: return from?.let { Spot(it, maxOf(it, screenHeight)) }
        val above = if (line.opensParagraph) gap else 0f
        val top = item.offset - origin + above
        val bottom = item.offset - origin + item.size - if (line.closesParagraph) gap else 0f
        if (bottom - top > room) {
            val layout = layouts[index] ?: return Spot(top, bottom)
            val text = line.sentence.text
            val offset = text.offsetByCodePoints(0, character.coerceAtMost(text.codePointCount(0, text.length)))
            val at = layout.getLineForOffset(offset)
            val lineTop = top + textTop + layout.getLineTop(at)
            val high = layout.getLineBottom(at) - layout.getLineTop(at)
            return Spot(lineTop, lineTop + high * 2.5f, tall = true)
        }
        if (from != null && bottom - from <= room) return Spot(from, bottom)
        return Spot(top, bottom)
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

private enum class Cover { NONE, ARRIVING, LEAVING }

private data class SentenceLook(
    val gutter: Dp,
    /** What is left of the screen on each side of the page. */
    val left: Dp,
    val right: Dp,
    /** Where the block of the voice starts. */
    val edge: Dp,
    val large: Boolean,
    val size: Dp,
    val edges: Edges?,
    val cover: Cover,
    val repeats: Boolean,
    val leading: Boolean,
)

@Composable
private fun SentenceRow(
    row: PageRow.Line,
    look: SentenceLook,
    spoken: Boolean,
    turn: () -> Float,
    others: () -> Float,
    onLayout: (TextLayoutResult) -> Unit,
    onPlay: () -> Unit,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val sentence = row.sentence
    val style = readingStyle(look.size, look.large, row.reading.language).copy(color = palette.ink)
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val press = remember { MutableInteractionSource() }
    val focused by press.collectIsFocusedAsState()
    // A touch shows the icon at once, and it fades again.
    val touched = remember { Animatable(0f) }
    LaunchedEffect(press) {
        press.interactions.filterIsInstance<PressInteraction>().collectLatest {
            touched.snapTo(1f)
            if (it !is PressInteraction.Press) touched.animateTo(0f, tween(FADE_MS))
        }
    }

    val above = if (row.opensParagraph) 12.dp else 0.dp
    val below = if (row.closesParagraph) 12.dp else 0.dp
    val start = look.left + look.gutter + if (look.large) 10.dp else 14.dp
    val end = look.right + look.gutter + if (look.large) 8.dp else 12.dp
    val controls = 48.dp
    val playFrom = stringResource(R.string.play_from_here)
    val beingSpoken = stringResource(R.string.being_spoken)
    val spokenText = remember(sentence.text, row.reading.language) {
        buildAnnotatedString {
            withStyle(SpanStyle(localeList = LocaleList(row.reading.language))) { append(sentence.text) }
        }
    }

    val drawing = Modifier.drawWithContent {
        val top = above.toPx()
        val bottom = size.height - below.toPx()
        val edge = look.edge.toPx()
        val farEdge = size.width - look.right.toPx()
        val gutter = look.gutter.toPx()
        // Where the words' column starts and ends.
        val words = (look.left + look.gutter).toPx()
        val wordsEnd = farEdge - gutter
        val line = 1.dp.toPx()
        drawRect(palette.rule, Offset(words - line, top), Size(line, bottom - top))
        drawRect(palette.rule, Offset(wordsEnd, top), Size(line, bottom - top))
        drawContent()

        val side = 18.dp.toPx()
        val firstLine = style.lineHeight.toPx()
        val y = if (look.large) bottom - 33.dp.toPx() else top + 12.dp.toPx() + (firstLine - side) / 2
        val left = if (look.large) words + 15.dp.toPx() else words - (gutter + side) / 2
        val right = if (look.large) wordsEnd - 15.dp.toPx() - side else wordsEnd + (gutter - side) / 2
        // Read while drawing, so that neither the turn nor the fade composes the page again.
        val shown = if (spoken) 1f else maxOf(others(), touched.value)
        if (shown > 0f) {
            val color = palette.quiet.copy(alpha = shown)
            icon(Icon.PLAY, color, Offset(left, y), side)
            if (sentence.translation != null) icon(Icon.TRANSLATE, color, Offset(right, y), side)
        }
        // Drawn over the block, which would cover it.
        fun focus(color: Color) {
            if (!focused) return
            val high = if (look.large) (controls + below).toPx() else size.height
            val wide = if (look.large) size.width / 2 else words
            focusOutline(color, Offset(0f, size.height - high), Size(wide, high))
        }
        if (look.cover == Cover.NONE) {
            focus(palette.ink)
            return@drawWithContent
        }
        val share = turn()
        val swept = edge + share * (farEdge - edge)
        val from = if (look.cover == Cover.ARRIVING) edge else swept
        val to = if (look.cover == Cover.ARRIVING) swept else farEdge
        clipRect(from, -12.dp.toPx(), to, size.height + 12.dp.toPx()) {
            val ruled = look.edges == null
            voiceBlock(palette, look.edges, if (ruled) words - line else edge, if (ruled) wordsEnd + line else farEdge, top, bottom)
            layout?.let { drawText(it, color = palette.voiceInk, topLeft = Offset(start.toPx(), top + 12.dp.toPx())) }
            // In a bar of music the controls stay outside it, unless they are under the words.
            val sign = if (!ruled) palette.voiceQuiet else if (look.large) palette.voiceInk else palette.ink
            fun sign(icon: Icon, x: Float) {
                // No block covers the sign underneath, which would show through the new one.
                if (ruled) {
                    val around = 2.dp.toPx()
                    val under = if (look.large) palette.voice else palette.ground
                    drawRect(under, Offset(x - around, y - around), Size(side + 2 * around, side + 2 * around))
                }
                icon(icon, sign, Offset(x, y), side)
            }
            sign(if (look.repeats) Icon.REPEAT else Icon.PLAY, left)
            if (sentence.translation != null) sign(Icon.TRANSLATE, right)
        }
        // With large text the margin is on the block in both Bindings.
        focus(if (look.cover == Cover.ARRIVING && (look.edges != null || look.large)) palette.voiceInk else palette.ink)
    }

    Box(
        modifier
            .then(drawing)
            // One element for TalkBack, so that a long chapter does not have a thousand stops.
            .clearAndSetSemantics {
                text = spokenText
                if (spoken) stateDescription = beingSpoken
                customActions = listOf(CustomAccessibilityAction(playFrom) { onPlay(); true })
            },
    ) {
        BasicText(
            sentence.text,
            Modifier.fillMaxWidth().padding(start = start, end = end, top = above + 12.dp, bottom = below + if (look.large) controls else 12.dp),
            style,
            onTextLayout = {
                layout = it
                onLayout(it)
            },
        )
        // The whole margin beside a sentence answers, with its control in sight or not.
        val margin = Modifier.clickable(press, indication = null, role = Role.Button, onClickLabel = playFrom, onClick = onPlay)
        if (look.large) {
            Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(0.5f).height(controls + below).then(margin))
        } else {
            Box(Modifier.matchParentSize()) {
                Box(Modifier.width(look.left + look.gutter).fillMaxHeight().heightIn(min = 48.dp).then(margin))
            }
        }
    }
}

@Composable
private fun readingStyle(size: Dp, large: Boolean, language: String): TextStyle {
    val font = with(LocalDensity.current) { size.toSp() }
    return words(18f, 28f, language = language).copy(
        fontSize = font,
        lineHeight = font * 1.5556f,
        fontFeatureSettings = null,
        hyphens = if (large) Hyphens.Auto else Hyphens.None,
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
    )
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
private fun TopBar(page: Page, listening: () -> Listening, sideways: Boolean, onLibrary: () -> Unit) {
    val palette = LocalPalette.current
    val library = stringResource(R.string.library)
    val reading by remember(page) { derivedStateOf { page.chapters.find { it.id == listening().id } ?: page.chapters.last() } }
    val percent by remember(page) { derivedStateOf { (listening().positionMs * 100 / reading.durationMs).toInt().coerceIn(0, 100) } }
    val minutes by remember(page) {
        derivedStateOf {
            val left = ((reading.durationMs - listening().positionMs) / listening().speed).toLong().coerceAtLeast(0)
            ((left + 59_999) / 60_000).toInt()
        }
    }
    val ended by remember(page) { derivedStateOf { listening().ended } }
    val insets = WindowInsets.statusBarsIgnoringVisibility.union(WindowInsets.displayCutout).only(WindowInsetsSides.Top)
    Column(Modifier.fillMaxWidth().background(palette.ground).windowInsetsPadding(insets)) {
        Row(
            Modifier.align(Alignment.CenterHorizontally)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Left))
                .widthIn(max = if (sideways) Dp.Unspecified else 480.dp).fillMaxWidth().height(BAR_HEIGHT),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(48.dp, BAR_HEIGHT).press(palette.ink, onClick = onLibrary)
                    .semantics { contentDescription = library }
                    .drawBehind {
                        val side = 24.dp.toPx()
                        icon(Icon.BACK, palette.ink, Offset((size.width - side) / 2, (size.height - side) / 2), side)
                    },
            )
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
            Spacer(Modifier.width(48.dp))
        }
        Spacer(Modifier.fillMaxWidth().height(BAR_LINE).background(palette.rule))
    }
}

/** What can be done, or with no [action] what happened. */
private class Notice(val icon: Icon?, val text: String, val action: (() -> Unit)?)

/** One at a time, on top of the dock. */
@Composable
private fun NoticeRow(notice: Notice, insets: WindowInsets, modifier: Modifier) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    Column(modifier.graphicsLayer { alpha = appear.value }.background(palette.voice)) {
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet))
        Row(
            Modifier.fillMaxWidth().windowInsetsPadding(insets).heightIn(min = 48.dp)
                .then(notice.action?.let { Modifier.press(palette.voiceInk, onClick = it) } ?: Modifier)
                .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
                .padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, if (notice.action == null) Alignment.Start else Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            notice.icon?.let { icon ->
                Box(Modifier.size(20.dp).drawBehind { icon(icon, palette.voiceInk, Offset.Zero, size.width) })
            }
            Text(notice.text, color = palette.voiceInk, style = chrome(15f, 18f, if (notice.action == null) 400 else 600))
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

/** Repeat, and play or pause under the thumb. The places on their left are those of Speed and Sleep. */
@Composable
private fun Controls(playing: Boolean, previous: Boolean, sideways: Boolean, onRepeat: () -> Unit, onToggle: () -> Unit) {
    val palette = LocalPalette.current
    val repeat: @Composable (Modifier) -> Unit = { modifier ->
        Control(
            Icon.REPEAT,
            stringResource(if (previous) R.string.previous else R.string.repeat),
            24.dp,
            palette.dockInk,
            modifier.press(palette.dockInk, onClick = onRepeat),
        )
    }
    val says = stringResource(if (playing) R.string.pause else R.string.play)
    val toggle: @Composable (Modifier) -> Unit = { modifier ->
        Control(
            if (playing) Icon.PAUSE else Icon.PLAY,
            null,
            28.dp,
            palette.pressInk,
            modifier.clip(RoundedCornerShape(4.dp)).background(palette.press).press(palette.pressInk, onClick = onToggle)
                .semantics { contentDescription = says },
        )
    }
    if (sideways) {
        Column(Modifier.padding(horizontal = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            repeat(Modifier.fillMaxWidth().heightIn(min = 56.dp))
            toggle(Modifier.fillMaxWidth().heightIn(min = 64.dp))
        }
    } else {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End),
        ) {
            repeat(Modifier.width(76.dp).heightIn(min = 64.dp))
            toggle(Modifier.width(88.dp).heightIn(min = 64.dp))
        }
    }
}

@Composable
private fun Control(icon: Icon, label: String?, side: Dp, color: Color, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(side).drawBehind { icon(icon, color, Offset.Zero, size.width) })
        if (label != null) Text(label, Modifier.padding(top = 2.dp), color = color, style = chrome(13f, 16f), maxLines = 1)
    }
}

private val BAR_HEIGHT = 56.dp
private val BAR_LINE = 1.dp

private const val PLAYING_POLL_MS = 50L
private const val PAUSED_POLL_MS = 200L

/** The page starts to move this long before the next sentence, so that it is still when the block turns. */
private const val LEAD_MS = 750L
private const val FOLLOW_MS = 700
private const val TURN_MS = 600
private const val FADE_MS = 300
private const val BAR_MS = 200
private const val APPEAR_MS = 150
private val TURN_EASING = CubicBezierEasing(0.65f, 0f, 0.35f, 1f)
