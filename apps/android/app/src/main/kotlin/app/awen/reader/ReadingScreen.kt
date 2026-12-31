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
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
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
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.core.view.WindowCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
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
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.coroutines.coroutineContext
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

private fun Player?.listening() = Listening(
    this?.currentMediaItem?.mediaId,
    this?.currentPosition ?: 0,
    this != null && !Util.shouldShowPlayButton(this),
    this?.playbackState == Player.STATE_ENDED,
    this?.playerError != null,
    this?.playbackParameters?.speed ?: 1f,
)

private sealed interface Row {
    val key: String

    data class Title(val reading: Reading) : Row {
        override val key get() = "${reading.id}/title"
    }

    /** [index] counts the sentences of every chapter on the page. */
    data class Line(
        val reading: Reading,
        val sentence: Sentence,
        val index: Int,
        val opensParagraph: Boolean,
        val closesParagraph: Boolean,
        val first: Boolean,
    ) : Row {
        override val key get() = "${reading.id}/${sentence.at}"
    }

    data class End(val reading: Reading) : Row {
        override val key get() = "${reading.id}/end"
    }
}

/** The chapters on the page, one after the other, as rows of a list. */
private class Page(val chapters: List<Reading>) {
    val rows = mutableListOf<Row>()

    /** The row of each sentence. */
    val lines = mutableListOf<Int>()

    /** The index of the first sentence of each chapter, by its id. */
    val starts = mutableMapOf<String, Int>()

    private val sentences = chapters.associate { reading -> reading.id to reading.paragraphs.flatten() }

    init {
        for (reading in chapters) {
            rows += Row.Title(reading)
            starts[reading.id] = lines.size
            reading.paragraphs.forEachIndexed { p, paragraph ->
                paragraph.forEachIndexed { i, sentence ->
                    lines += rows.size
                    rows += Row.Line(
                        reading,
                        sentence,
                        lines.size - 1,
                        opensParagraph = i == 0 && p > 0,
                        closesParagraph = i == paragraph.lastIndex && p < reading.paragraphs.lastIndex,
                        first = p == 0 && i == 0,
                    )
                }
            }
        }
        chapters.lastOrNull()?.let { rows += Row.End(it) }
    }

    fun line(index: Int): Row.Line = rows[lines[index]] as Row.Line

    fun sentencesOf(id: String): List<Sentence> = sentences[id].orEmpty()
}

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
    var listening by remember(player) { mutableStateOf(player.listening()) }
    LaunchedEffect(player) {
        while (true) {
            listening = player.listening()
            delay(if (listening.playing) PLAYING_POLL_MS else PAUSED_POLL_MS)
        }
    }
    val id by remember(player) { derivedStateOf { listening.id } }
    var chapters by remember { mutableStateOf(emptyList<Reading>()) }
    val currentLoad by rememberUpdatedState(load)
    LaunchedEffect(id, version) {
        val reading = id?.let { currentLoad(it) } ?: return@LaunchedEffect
        val at = chapters.indexOfFirst { it.id == reading.id }
        chapters = when {
            // The next one is added below, so that the page glides into it.
            at < 0 && (chapters.lastOrNull()?.after as? After.Here)?.chapter?.id == reading.id -> chapters + reading
            // One that an import replaced starts the page over.
            at < 0 || chapters[at].paragraphs != reading.paragraphs -> listOf(reading)
            else -> chapters.toMutableList().also { it[at] = reading }
        }
    }
    val page = remember(chapters) { Page(chapters) }
    val reader = Reader(
        rememberSaveable { mutableStateOf(true) },
        rememberSaveable(stateSaver = WayBackSaver) { mutableStateOf(null) },
        rememberLazyListState(),
    )
    val binding = chapters.lastOrNull()?.binding
    val palette = paletteFor(binding)
    CompositionLocalProvider(LocalPalette provides palette) {
        Box(Modifier.fillMaxSize().background(palette.ground)) {
            if (player != null && page.lines.isNotEmpty()) {
                Following(player, page, reader, binding == "woven", { listening }, { listening = player.listening() }, onLibrary, onBook)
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

private val WayBackSaver = listSaver<Offer?, Any>(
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
    val scope = rememberCoroutineScope()
    val currentPage by rememberUpdatedState(page)

    /** The sentence at [ahead] of the voice, or -1 while the chapter in the player is not on the page. */
    fun spokenIn(ahead: Long): Int {
        val now = listening()
        val start = currentPage.starts[now.id] ?: return -1
        val sentences = currentPage.sentencesOf(now.id!!)
        if (now.ended) return start + sentences.lastIndex
        return start + sentences.spokenAt(now.positionMs + (ahead * now.speed).toLong())
    }
    val spoken by remember { derivedStateOf { spokenIn(0) } }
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
            val metadata = MediaMetadata.Builder().setTitle(line.reading.title).setArtist(line.reading.bookTitle).build()
            val item = MediaItem.Builder().setMediaId(line.reading.id).setMediaMetadata(metadata).build()
            player.setMediaItem(item, line.sentence.startMs)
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
        val layouts = remember(page) { HashMap<Int, TextLayoutResult>() }
        val height = constraints.maxHeight.toFloat()
        val pageHeight = maxHeight
        var dockHeight by remember { mutableIntStateOf(0) }
        var barHeight by remember { mutableIntStateOf(0) }
        val top = WindowInsets.statusBarsIgnoringVisibility.union(WindowInsets.displayCutout).asPaddingValues().calculateTopPadding()
        val size = with(density) { min(18.sp.toDp(), 48.dp) }
        val large = size >= 26.dp
        val gutter = if (large) 16.dp else 48.dp
        val textTop = with(density) { 12.dp.roundToPx() }

        // What has to stay in sight is comfortable between these two.
        fun floor() = if (sideways) height else height - dockHeight
        val overBar = with(density) { 24.dp.toPx() }
        fun ceiling() = maxOf(height * 0.12f, barHeight + overBar)
        // The page is at most 480dp wide, and its margins reach the edges of the screen.
        val side = if (sideways) 0.dp else ((maxWidth - 480.dp) / 2).coerceAtLeast(0.dp)
        val geometry = Geometry(list, page, layouts, textTop, with(density) { 12.dp.toPx() }, with(density) { 72.dp.toPx() })
        val currentGeometry by rememberUpdatedState(geometry)

        /** The part of the page the voice is at: a sentence, or in one that does not fit, its line. */
        fun spot(index: Int): Spot? {
            val now = listening()
            val room = floor() - height * 0.1f - ceiling()
            val character = if (index == spoken && index >= 0) {
                page.line(index).sentence.characterAt(now.positionMs)
            } else {
                0
            }
            return currentGeometry.of(index, character, room)
        }
        fun comfortable(spot: Spot) = spot.top >= ceiling() - 1 && spot.bottom <= floor() - height * 0.1f + 1
        fun rowOf(index: Int) = if (index < page.lines.size) page.lines[index] else page.rows.lastIndex

        val jumpFade = remember { Animatable(1f) }
        val view = LocalView.current
        var placed by remember { mutableStateOf(false) }

        // What the page follows: the sentence to be in view, the end of the voice, and the word in a long one.
        val target by remember(page) {
            derivedStateOf {
                val now = listening()
                val index = if (now.ended) page.lines.size else spokenIn(LEAD_MS)
                val word = if (index == spoken && index >= 0 && !now.ended) page.line(index).sentence.characterAt(now.positionMs) else 0
                index to word
            }
        }
        LaunchedEffect(page, reader.follow, sideways, height, size) {
            if (!reader.follow) return@LaunchedEffect
            val still = coroutineContext[MotionDurationScale]?.scaleFactor == 0f
            snapshotFlow { target.takeIf { dockHeight > 0 } }.filterNotNull().collect { (index, _) ->
                if (index < 0) return@collect
                val end = index == page.lines.size
                // The page rests while what is spoken sits comfortably, and glides only when it does not.
                val spot = if (end) currentGeometry.end(page.rows.lastIndex) else spot(index)
                val rest = maxOf(ceiling(), height * 0.24f)
                if (spot == null) {
                    // Too far to glide: it comes in with a fade.
                    list.scrollToItem(rowOf(index), -rest.roundToInt() + list.layoutInfo.beforeContentPadding)
                    if (placed) fade(jumpFade)
                    placed = true
                    return@collect
                }
                placed = true
                if (comfortable(spot)) return@collect
                val room = floor() - height * 0.1f - ceiling()
                val to = if (spot.tall || spot.bottom - spot.top > room * 0.6f) ceiling() else rest
                val distance = spot.top - to
                // In a scope of its own, so that a finger on the page stops the glide and nothing else.
                coroutineScope {
                    launch {
                        if (still) {
                            if (list.scrollBy(distance) != 0f) fade(jumpFade)
                        } else {
                            list.animateScrollBy(distance, tween(FOLLOW_MS, easing = EaseInOutSine))
                        }
                    }
                }
            }
        }

        // Scrolling by hand is respected until following would not move the page. Kept out of the
        // effect, since the dock changes its height as the notice comes.
        var byHand by remember { mutableStateOf(false) }
        val currentSpot by rememberUpdatedState(::spot)
        val currentComfortable by rememberUpdatedState(::comfortable)
        LaunchedEffect(list) {
            launch {
                list.interactionSource.interactions.collect {
                    if (it is DragInteraction.Start) {
                        byHand = true
                        reader.follow = false
                    }
                }
            }
            snapshotFlow { list.isScrollInProgress }.collect { moving ->
                if (!moving && byHand) {
                    byHand = false
                    reader.follow = currentSpot(spoken)?.let { currentComfortable(it) } == true
                }
            }
        }
        LaunchedEffect(page) {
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
            failed -> Notice(null, stringResource(R.string.cannot_play)) {}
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
                    Modifier.fillMaxSize().windowInsetsPadding(sides.only(WindowInsetsSides.Left)),
                    state = list,
                    horizontalAlignment = Alignment.CenterHorizontally,
                    contentPadding = PaddingValues(
                        top = top,
                        bottom = pageHeight * 0.38f + if (sideways) 0.dp else with(density) { dockHeight.toDp() },
                    ),
                ) {
                    items(page.rows.size, key = { page.rows[it].key }, contentType = { page.rows[it]::class }) { position ->
                        when (val row = page.rows[position]) {
                            is Row.Title -> Title(row.reading, gutter + side, follows = position > 0, pageWidth)
                            is Row.End -> End(row.reading, gutter + side, pageWidth) { onBook(row.reading.bookFingerprint) }
                            is Row.Line -> {
                                val index = row.index
                                val now by remember(index) { derivedStateOf { spoken == index } }
                                val covered = when (index) {
                                    turned -> Cover.ARRIVING
                                    leaving -> Cover.LEAVING
                                    else -> Cover.NONE
                                }
                                SentenceRow(
                                    row,
                                    SentenceLook(gutter, side, large, size, edges, covered, playing && index == turned, leading),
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
                    TopBar(page, { listening() }, onLibrary, Modifier.onSizeChanged { barHeight = it.height })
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
                if (notice != null) NoticeRow(notice, if (sideways) Modifier.width(168.dp) else Modifier.fillMaxWidth())
                Column(Modifier.windowInsetsPadding(dockInsets).then(width).padding(bottom = below)) {
                    ChapterLine(page, { listening() }, edges, sideways)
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
                                ended && spoken >= 0 -> lead(spoken)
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
    private val titleTop: Float,
) {
    private fun row(position: Int) = list.layoutInfo.visibleItemsInfo.find { it.index == position }

    private val origin get() = list.layoutInfo.viewportStartOffset

    /** Null when the sentence is not laid out. */
    fun of(index: Int, character: Int, room: Float): Spot? {
        if (index !in page.lines.indices) return null
        val line = page.line(index)
        val item = row(page.lines[index]) ?: return null
        val above = if (line.opensParagraph) gap else 0f
        val top = item.offset - origin + above
        val bottom = item.offset - origin + item.size - if (line.closesParagraph) gap else 0f
        if (bottom - top > room) {
            val layout = layouts[index] ?: return Spot(top, bottom)
            val text = line.sentence.text
            val offset = text.offsetByCodePoints(0, character.coerceAtMost(text.codePointCount(0, text.length)))
            val at = layout.getLineForOffset(offset)
            val from = top + textTop + layout.getLineTop(at)
            val high = layout.getLineBottom(at) - layout.getLineTop(at)
            return Spot(from, from + high * 2.5f, tall = true)
        }
        // A new chapter comes in with its title.
        if (line.first && index > 0) {
            val title = row(page.lines[index] - 1)
            if (title != null) {
                val from = title.offset - origin + titleTop
                if (bottom - from <= room) return Spot(from, bottom)
            }
        }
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
    val side: Dp,
    val large: Boolean,
    val size: Dp,
    val edges: Edges?,
    val cover: Cover,
    val repeats: Boolean,
    val leading: Boolean,
)

@Composable
private fun SentenceRow(
    row: Row.Line,
    look: SentenceLook,
    spoken: Boolean,
    turn: () -> Float,
    others: () -> Float,
    onLayout: (TextLayoutResult) -> Unit,
    onPlay: () -> Unit,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val density = LocalDensity.current
    val sentence = row.sentence
    val style = readingStyle(look.size, look.large, row.reading.language).copy(color = palette.ink)
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()

    val above = if (row.opensParagraph) 12.dp else 0.dp
    val below = if (row.closesParagraph) 12.dp else 0.dp
    val start = look.side + look.gutter + if (look.large) 10.dp else 14.dp
    val end = look.side + look.gutter + if (look.large) 8.dp else 12.dp
    val controls = if (look.large) 48.dp else 0.dp
    val playFrom = stringResource(R.string.play_from_here)
    val beingSpoken = stringResource(R.string.being_spoken)

    val drawing = Modifier.drawWithContent {
        val top = above.toPx()
        val bottom = size.height - below.toPx()
        val edge = look.side.toPx()
        val gutter = edge + look.gutter.toPx()
        val line = 1.dp.toPx()
        drawRect(palette.rule, Offset(gutter - line, top), Size(line, bottom - top))
        drawRect(palette.rule, Offset(size.width - gutter, top), Size(line, bottom - top))
        drawContent()

        val side = 18.dp.toPx()
        val firstLine = style.lineHeight.toPx()
        val y = if (look.large) bottom - 33.dp.toPx() else top + 12.dp.toPx() + (firstLine - side) / 2
        val left = if (look.large) gutter + 15.dp.toPx() else edge + (gutter - edge - side) / 2
        val right = size.width - left - side
        // Read while drawing, so that neither the turn nor the fade composes the page again.
        val shown = if (spoken || pressed || !look.leading && others() == 1f) 1f else others()
        if (shown > 0f) {
            val color = palette.quiet.copy(alpha = shown)
            icon(Icon.PLAY, color, Offset(left, y), side)
            if (sentence.translation != null) icon(Icon.TRANSLATE, color, Offset(right, y), side)
        }
        if (look.cover == Cover.NONE) return@drawWithContent
        val share = turn()
        val swept = edge + share * (size.width - 2 * edge)
        val from = if (look.cover == Cover.ARRIVING) edge else swept
        val to = if (look.cover == Cover.ARRIVING) swept else size.width - edge
        clipRect(from, -12.dp.toPx(), to, size.height + 12.dp.toPx()) {
            val ruled = look.edges == null
            val inset = if (ruled) gutter - line else edge
            voiceBlock(palette, look.edges, inset, size.width - inset, top, bottom)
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
    }

    Box(
        modifier
            .then(drawing)
            // One element for TalkBack, so that a long chapter does not have a thousand stops.
            .clearAndSetSemantics {
                text = AnnotatedString(sentence.text)
                if (spoken) stateDescription = beingSpoken
                customActions = listOf(CustomAccessibilityAction(playFrom) { onPlay(); true })
            },
    ) {
        BasicText(
            sentence.text,
            Modifier.fillMaxWidth().padding(start = start, end = end, top = above + 12.dp, bottom = below + 12.dp + controls),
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
                Box(Modifier.width(look.side + look.gutter).fillMaxHeight().heightIn(min = 48.dp).then(margin))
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

@Composable
private fun Title(reading: Reading, gutter: Dp, follows: Boolean, modifier: Modifier) {
    val palette = LocalPalette.current
    Column(modifier.padding(start = gutter, end = gutter, top = if (follows) 48.dp else 72.dp, bottom = 36.dp)) {
        Text(
            reading.title,
            Modifier.fillMaxWidth().semantics { heading() },
            color = palette.ink,
            style = words(30f, 34f, 600, reading.language).copy(letterSpacing = (-0.015).em),
        )
        Text(reading.bookTitle, Modifier.padding(top = 14.dp), color = palette.ink, style = words(14f, 20f))
    }
}

/** Where the voice stops: nothing to say after the last chapter of a Book. */
@Composable
private fun End(reading: Reading, gutter: Dp, modifier: Modifier, onBook: () -> Unit) {
    val palette = LocalPalette.current
    val missing = (reading.after as? After.Missing)?.chapter
    if (missing == null) {
        Spacer(modifier.height(1.dp))
        return
    }
    Column(modifier.padding(start = gutter, end = gutter, top = 36.dp, bottom = 24.dp)) {
        Text(stringResource(R.string.voice_stops), color = palette.ink, style = words(18f, 24f, 600))
        Text(stringResource(R.string.chapter_missing, missing.title), Modifier.padding(top = 4.dp), color = palette.ink, style = words(15f, 23f))
        Box(
            Modifier.padding(top = 4.dp).heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onBook),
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
private fun TopBar(page: Page, listening: () -> Listening, onLibrary: () -> Unit, modifier: Modifier) {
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
    Column(modifier.fillMaxWidth().background(palette.ground).windowInsetsPadding(insets)) {
        Row(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth().heightIn(min = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(48.dp, 56.dp).clickable(role = Role.Button, onClick = onLibrary)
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
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.rule))
    }
}

private class Notice(val icon: Icon?, val text: String, val action: () -> Unit)

/** One at a time, on top of the dock. */
@Composable
private fun NoticeRow(notice: Notice, modifier: Modifier) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    Column(modifier.graphicsLayer { alpha = appear.value }.background(palette.voice)) {
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClick = notice.action)
                .semantics { liveRegion = LiveRegionMode.Polite }
                .padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            notice.icon?.let { icon ->
                Box(Modifier.size(20.dp).drawBehind { icon(icon, palette.voiceInk, Offset.Zero, size.width) })
            }
            Text(notice.text, color = palette.voiceInk, style = chrome(15f, 18f, 600))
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
            modifier.clickable(role = Role.Button, onClick = onRepeat),
        )
    }
    val toggle: @Composable (Modifier) -> Unit = { modifier ->
        Control(
            if (playing) Icon.PAUSE else Icon.PLAY,
            stringResource(if (playing) R.string.pause else R.string.play),
            28.dp,
            palette.pressInk,
            modifier.clip(RoundedCornerShape(4.dp)).background(palette.press).clickable(role = Role.Button, onClick = onToggle),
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
private fun Control(icon: Icon, label: String, side: Dp, color: androidx.compose.ui.graphics.Color, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(side).drawBehind { icon(icon, color, Offset.Zero, size.width) })
        Text(label, Modifier.padding(top = 2.dp), color = color, style = chrome(13f, 16f), maxLines = 1)
    }
}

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
