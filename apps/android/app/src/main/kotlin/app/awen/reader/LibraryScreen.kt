package app.awen.reader

import android.text.format.Formatter
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.ImportResult
import app.awen.core.Look
import app.awen.core.Next
import app.awen.core.Settings
import app.awen.core.realMs
import app.awen.core.wholeMinutes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** What can be done from the Library. */
class LibraryActions(
    val openBook: (Book) -> Unit,
    val openLibrary: () -> Unit,
    val openChapter: (Book, Chapter) -> Unit,
    val carryOn: (Book, Next.Here) -> Unit,
    val pickPackage: () -> Unit,
    val cancelImport: () -> Unit,
    val closeImport: () -> Unit,
    val retryImport: () -> Unit,
    val openImported: (Book) -> Unit,
)

/** Where the keyboard focus goes as an import starts, ends and is closed. */
private class ImportFocus {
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
    private val controls = mutableMapOf<String, FocusRequester>()

    fun of(control: String): FocusRequester = controls.getOrPut(control) { FocusRequester() }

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
                source?.let { of(it).focus() }
                source = null
            }
        }
    }

    private fun FocusRequester.focus() {
        try {
            requestFocus()
        } catch (_: IllegalStateException) {
            // It is scrolled out of the screen, or on another page.
        }
    }
}

private val LocalDark = staticCompositionLocalOf { false }
private val LocalSpeed = staticCompositionLocalOf { 1f }

private const val FROM_BAR = "bar"
private const val FROM_DOCK = "dock"

/** The list of Books, or with [book] its chapters. */
@Composable
fun LibraryScreen(books: List<Book>, book: Book?, importing: ImportState?, settings: Settings, actions: LibraryActions) {
    // The Palette of the last Book read, so that coming back from it does not change the color.
    val look = books.firstOrNull()?.takeIf { it.read }?.let { settings.look(it.fingerprint, it.binding) } ?: Look.suggested(null)
    val dark = isDark(settings.theme)
    val palette = paletteOf(look.palette, dark)
    val focus = remember { ImportFocus() }
    LaunchedEffect(importing == null, importing is ImportState.Running) { focus.follow(importing) }
    CompositionLocalProvider(LocalPalette provides palette, LocalDark provides dark, LocalSpeed provides settings.speed) {
        BoxWithConstraints(Modifier.fillMaxSize().background(palette.ground)) {
            val sideways = maxWidth > maxHeight && maxHeight <= 520.dp
            val busy = importing is ImportState.Running
            var panelHeight by remember { mutableStateOf(0.dp) }
            // The last row can be scrolled clear of what is open. In portrait nothing is over the page.
            val covered = if (sideways) {
                val bar = WindowInsets.safeDrawing.asPaddingValues().calculateBottomPadding()
                maxOf(bar, if (importing != null) panelHeight else 0.dp)
            } else {
                0.dp
            }
            val room = covered + 16.dp
            val page: @Composable ColumnScope.() -> Unit = {
                TopBar(book, canImport = !busy && books.isNotEmpty(), focus, actions)
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                    val width = Modifier.widthIn(max = if (sideways) 576.dp else 480.dp).fillMaxSize()
                    when {
                        book != null -> Chapters(book, canImport = !busy, focus, actions, room, width)
                        books.isEmpty() -> Empty(room, width)
                        else -> Books(books, actions, room, width)
                    }
                }
            }
            val panel: @Composable (Modifier) -> Unit = { modifier ->
                if (importing != null) {
                    val density = LocalDensity.current
                    ImportPanel(
                        importing,
                        sideways,
                        // Beyond this, its words scroll.
                        maxWords = maxHeight * if (sideways) 0.6f else 0.34f,
                        focus,
                        actions,
                        leaves = { it.fingerprint != book?.fingerprint },
                        modifier.onSizeChanged { panelHeight = with(density) { it.height.toDp() } },
                    )
                }
            }
            val dock: @Composable (Modifier) -> Unit = { modifier ->
                Dock(book ?: books.firstOrNull(), onBook = book != null, sideways, canImport = !busy, focus, actions, modifier)
            }
            val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
            if (sideways) {
                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        Column(Modifier.fillMaxSize().windowInsetsPadding(sides.only(WindowInsetsSides.Left)), content = page)
                        // It opens to the left of the dock.
                        panel(Modifier.align(Alignment.BottomEnd).widthIn(max = 360.dp))
                    }
                    dock(Modifier.fillMaxHeight())
                }
            } else {
                Column(Modifier.fillMaxSize()) {
                    Column(Modifier.weight(1f).windowInsetsPadding(sides), content = page)
                    panel(Modifier.fillMaxWidth())
                    dock(Modifier.fillMaxWidth())
                }
            }
        }
    }
}

/** A press without Material's ripple: only keyboard focus draws an outline. */
@Composable
internal fun Modifier.press(color: Color, role: Role = Role.Button, onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    return clickable(source, indication = null, role = role, onClick = onClick)
        .focusOutline(color, focused)
}

private fun Modifier.focusOutline(color: Color, focused: Boolean, inside: Dp = 4.dp): Modifier = drawBehind {
    if (focused) focusOutline(color, Offset.Zero, size, inside)
}

internal fun DrawScope.focusOutline(color: Color, topLeft: Offset, size: Size, inside: Dp = 4.dp) {
    val inset = inside.toPx()
    drawRect(color, topLeft + Offset(inset, inset), Size(size.width - 2 * inset, size.height - 2 * inset), style = Stroke(2.dp.toPx()))
}

@Composable
private fun TopBar(book: Book?, canImport: Boolean, focus: ImportFocus, actions: LibraryActions) {
    val palette = LocalPalette.current
    Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))) {
        Row(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth().height(56.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            val strong = chrome(15f, 18f, 600)
            if (book == null) {
                Text(
                    stringResource(R.string.library),
                    Modifier.padding(start = 12.dp).semantics { heading() },
                    color = palette.ink,
                    style = chrome(20f, 24f, 600),
                )
            } else {
                Row(
                    Modifier.fillMaxHeight().press(palette.ink, onClick = actions.openLibrary).padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    BackArrow()
                    Text(stringResource(R.string.library), color = palette.ink, style = strong)
                }
            }
            if (canImport) {
                Box(
                    Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).focusRequester(focus.of(FROM_BAR))
                        .press(palette.ink) { focus.startFrom(FROM_BAR, actions) }.padding(horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(stringResource(R.string.import_action), color = palette.ink, style = strong)
                }
            }
        }
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.rule))
    }
}

@Composable
private fun Books(books: List<Book>, actions: LibraryActions, room: Dp, modifier: Modifier) {
    val palette = LocalPalette.current
    LazyColumn(modifier, contentPadding = PaddingValues(bottom = room)) {
        itemsIndexed(books, key = { _, it -> it.fingerprint }) { index, book ->
            Column(Modifier.press(palette.ink) { actions.openBook(book) }.padding(horizontal = 16.dp)) {
                Row(Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Cover(book, width = 64.dp)
                    About(book, whole = false, Modifier.weight(1f))
                }
                if (index < books.lastIndex) Rule()
            }
        }
    }
}

/** What a Book is and how far the reader got, beside its cover. On its own page it is [whole]. */
@Composable
private fun About(book: Book, whole: Boolean, modifier: Modifier = Modifier) {
    val note = words(14f, 20f)
    Column(modifier) {
        if (whole) {
            Ink(book.title, words(22f, 28f, 600, book.language), Modifier.semantics { heading() })
        } else {
            Ink(book.title, words(17f, 22f, 600, book.language), maxLines = 3)
        }
        if (book.authors.isNotEmpty()) {
            val authors = book.authors.joinToString()
            Ink(authors, note, Modifier.padding(top = if (whole) 6.dp else 0.dp), maxLines = if (whole) Int.MAX_VALUE else 2)
        }
        book.edition?.let { Ink(stringResource(R.string.edition, it), note) }
        Progress(book.percentHeard)
        Ink(status(book), note, Modifier.padding(top = 6.dp))
    }
}

@Composable
private fun Chapters(
    book: Book,
    canImport: Boolean,
    focus: ImportFocus,
    actions: LibraryActions,
    room: Dp,
    modifier: Modifier,
) {
    LazyColumn(modifier, contentPadding = PaddingValues(bottom = room)) {
        item {
            AboutBook(book)
            Rule()
        }
        itemsIndexed(book.chapters, key = { _, it -> it.start }) { index, chapter ->
            val current = chapter.state == ChapterState.CURRENT
            val previousIsCurrent = book.chapters.getOrNull(index - 1)?.state == ChapterState.CURRENT
            if (index > 0 && !current && !previousIsCurrent) Rule()
            ChapterRow(book, chapter, canImport, focus, actions)
        }
    }
}

@Composable
private fun AboutBook(book: Book) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 20.dp)) {
        // On a page 320sp wide or narrower the title goes under the cover. Scaled from 16sp: Android
        // barely scales a size as large as the whole page.
        val under = maxWidth + 32.dp <= with(LocalDensity.current) { 16.sp.toDp() * 20 }
        if (under) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Cover(book, width = 96.dp)
                About(book, whole = true)
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Cover(book, width = 96.dp)
                About(book, whole = true)
            }
        }
    }
}

@Composable
private fun ChapterRow(book: Book, chapter: Chapter, canImport: Boolean, focus: ImportFocus, actions: LibraryActions) {
    val palette = LocalPalette.current
    val current = chapter.state == ChapterState.CURRENT
    val missing = chapter.state == ChapterState.MISSING
    val ink = if (current) palette.voiceInk else palette.ink
    val turned = if (!current) {
        Modifier
    } else {
        // Turned over, as the spoken sentence is: a bar of music with a double barline after it.
        Modifier.padding(vertical = 10.dp).drawBehind {
            val side = 16.dp.toPx()
            drawRect(palette.voice, Offset(side, 0f), Size(size.width - 2 * side, size.height))
            drawRect(palette.voiceInk, Offset(side, 0f), Size(2.dp.toPx(), size.height))
            val right = size.width - side
            drawRect(palette.voiceInk, Offset(right - 5.dp.toPx(), 0f), Size(1.5.dp.toPx(), size.height))
            drawRect(palette.voiceInk, Offset(right - 1.5.dp.toPx(), 0f), Size(1.5.dp.toPx(), size.height))
        }
    }
    val control = "chapter/${book.fingerprint}/${chapter.start}"
    // A second import cannot start, so meanwhile the row offers nothing and does not answer.
    val pressed = if (missing && !canImport) {
        Modifier.semantics(mergeDescendants = true) {}
    } else {
        Modifier.press(ink) { if (missing) focus.startFrom(control, actions) else actions.openChapter(book, chapter) }
    }
    Column(
        turned
            .fillMaxWidth()
            .focusRequester(focus.of(control))
            .then(pressed)
            .heightIn(min = 64.dp)
            .padding(horizontal = 28.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Ink(chapter.title, words(17f, 22f, if (missing) 400 else 600, book.language), color = ink)
        val minutes = minutes(chapter.durationMs ?: 0)
        val note = when (chapter.state) {
            ChapterState.MISSING -> null
            ChapterState.UNHEARD -> stringResource(R.string.minutes, minutes)
            ChapterState.HEARD -> stringResource(R.string.heard_minutes, minutes)
            ChapterState.CURRENT -> {
                val left = minutesLeft((chapter.durationMs ?: 0) - chapter.positionMs)
                // The length of the chapter is that of its audio, and at another speed the two cannot be compared.
                if (LocalSpeed.current == 1f) stringResource(R.string.here_minutes, left, minutes) else stringResource(R.string.here_left, left)
            }
        }
        if (note != null) {
            Ink(note, words(14f, 20f), Modifier.padding(top = 2.dp), color = ink)
        } else {
            // One sentence, so that with large text "Import" moves to the next line whole.
            val absent = stringResource(R.string.not_on_phone)
            val action = stringResource(R.string.import_action)
            Text(
                buildAnnotatedString {
                    append(absent)
                    // While it cannot be used it keeps its room, so that no row moves.
                    withStyle(if (canImport) SpanStyle() else SpanStyle(color = Color.Transparent)) {
                        append(" · ")
                        withStyle(SpanStyle(fontWeight = FontWeight(600), textDecoration = TextDecoration.Underline)) { append(action) }
                    }
                },
                Modifier.padding(top = 2.dp)
                    .then(if (canImport) Modifier else Modifier.clearAndSetSemantics { text = AnnotatedString(absent) }),
                color = palette.ink,
                style = words(14f, 20f),
            )
        }
    }
}

@Composable
private fun Empty(room: Dp, modifier: Modifier) {
    Column(modifier.verticalScroll(rememberScrollState()).padding(start = 32.dp, end = 32.dp, top = 48.dp, bottom = 32.dp + room)) {
        Ink(stringResource(R.string.no_books), words(22f, 28f, 600), Modifier.semantics { heading() })
        Ink(stringResource(R.string.no_books_hint), words(16f, 24f), Modifier.padding(top = 12.dp))
    }
}

/** The dock: go on with [book], or import its next chapter, under the right thumb. With no Book, import one. */
@Composable
private fun Dock(
    book: Book?,
    onBook: Boolean,
    sideways: Boolean,
    canImport: Boolean,
    focus: ImportFocus,
    actions: LibraryActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val next = book?.next()
    val insets = WindowInsets.safeDrawing.only(
        if (sideways) WindowInsetsSides.Right + WindowInsetsSides.Vertical else WindowInsetsSides.Horizontal,
    )
    val below = if (sideways) 8.dp else maxOf(12.dp, WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())
    Box(modifier.background(palette.dock).windowInsetsPadding(insets), contentAlignment = Alignment.BottomCenter) {
        val width = if (sideways) Modifier.width(168.dp) else Modifier.widthIn(max = 480.dp).fillMaxWidth()
        if (book == null || next == null) {
            Box(width.padding(start = if (sideways) 8.dp else 12.dp, end = if (sideways) 8.dp else 12.dp, top = 12.dp, bottom = below)) {
                if (canImport) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 64.dp)
                            .background(palette.press, RoundedCornerShape(4.dp))
                            .focusRequester(focus.of(FROM_DOCK))
                            .press(palette.pressInk) { focus.startFrom(FROM_DOCK, actions) }
                            .padding(8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(stringResource(R.string.import_book), color = palette.pressInk, style = chrome(18f, 21f, 600))
                    }
                }
            }
            return@Box
        }
        val chapter = next.chapter
        val missing = next is Next.Missing
        val left = stringResource(R.string.minutes_left, minutesLeft((chapter.durationMs ?: 0) - ((next as? Next.Here)?.positionMs ?: 0)))
        // In the list the author is not in sight, so the edition goes with the title.
        val edition = book.edition?.let { " · " + stringResource(R.string.edition, it) }.orEmpty()
        val (over, main, under) = when {
            missing && onBook ->
                Triple(stringResource(R.string.next_chapter), chapter.title, stringResource(R.string.not_on_phone))
            missing -> Triple(stringResource(R.string.next_chapter_missing) + edition, book.title, chapter.title)
            book.finished && onBook -> Triple(stringResource(R.string.start_again), chapter.title, "")
            book.finished -> Triple(stringResource(R.string.finished) + edition, book.title, stringResource(R.string.start_again))
            !book.read && onBook -> Triple(stringResource(R.string.start), chapter.title, "")
            !book.read -> Triple(stringResource(R.string.start) + edition, book.title, chapter.title)
            onBook -> Triple(stringResource(R.string.carry_on), chapter.title, left)
            // The minutes go first, so that a long chapter title never cuts them off.
            else -> Triple(stringResource(R.string.carry_on) + edition, book.title, "$left · ${chapter.title}")
        }
        val label: @Composable (Modifier) -> Unit = { labelModifier ->
            val lines = if (sideways) 3 else 2
            Column(labelModifier) {
                DockText(over, chrome(13f, 16f), lines)
                DockText(main, chrome(18f, 21f, 600), lines)
                if (under.isNotEmpty()) DockText(under, chrome(13f, 16f), 2)
            }
        }
        // While another import runs its button goes, and the words stay where they are.
        val answers = !missing || canImport
        val button: @Composable (Modifier) -> Unit = { buttonModifier ->
            val shape = buttonModifier.height(64.dp)
            if (answers) {
                Box(shape.background(palette.press, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    if (missing) {
                        Text(stringResource(R.string.import_action), color = palette.pressInk, style = chrome(15f, 18f, 600))
                    } else {
                        PlayIcon()
                    }
                }
            } else {
                Spacer(shape)
            }
        }
        val pressed = if (answers) {
            Modifier.press(palette.dockInk) {
                when (next) {
                    is Next.Here -> actions.carryOn(book, next)
                    is Next.Missing -> focus.startFrom(FROM_DOCK, actions)
                }
            }
        } else {
            Modifier.semantics(mergeDescendants = true) {}
        }
        val whole = width.focusRequester(focus.of(FROM_DOCK)).then(pressed)
        if (sideways) {
            Column(whole.padding(start = 8.dp, end = 8.dp, bottom = below), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                label(Modifier)
                button(Modifier.fillMaxWidth())
            }
        } else {
            Row(
                whole.padding(start = 16.dp, end = 12.dp, top = 12.dp, bottom = below),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                label(Modifier.weight(1f))
                button(Modifier.width(88.dp))
            }
        }
    }
}

/** What an import is doing or why it did not happen, on top of the dock. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ImportPanel(
    state: ImportState,
    sideways: Boolean,
    maxWords: Dp,
    focus: ImportFocus,
    actions: LibraryActions,
    /** Whether "Open" goes to another page than this one. */
    leaves: (Book) -> Boolean,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val context = LocalContext.current
    val size = { bytes: Long -> Formatter.formatShortFileSize(context, bytes) }
    val title: String
    var text = ""
    val keys = mutableListOf<Pair<Int, () -> Unit>>()
    when (state) {
        is ImportState.Running -> {
            title = stringResource(R.string.importing, state.name).trim()
            keys += R.string.cancel to actions.cancelImport
        }
        is ImportState.Interrupted -> {
            title = stringResource(R.string.interrupted, state.name)
            text = stringResource(R.string.interrupted_why)
            keys += R.string.close to actions.closeImport
            keys += R.string.choose_again to actions.pickPackage
        }
        is ImportState.Finished -> {
            keys += R.string.close to actions.closeImport
            when (val result = state.result) {
                is ImportResult.Imported -> {
                    val book = result.book
                    title = stringResource(
                        if (result.twin) R.string.twin_added else if (result.newBook) R.string.book_added else R.string.book_updated,
                        book.title,
                    )
                    text = counts(result)
                    if (result.twin) text += " " + stringResource(R.string.twin_why)
                    if (!result.newBook && book.read) text += " " + stringResource(R.string.still_at_your_place)
                    keys += R.string.open to {
                        if (leaves(book)) focus.leave()
                        actions.openImported(book)
                    }
                }
                ImportResult.Damaged -> {
                    title = stringResource(R.string.not_imported, state.name)
                    text = stringResource(R.string.damaged)
                    keys += R.string.choose_another to actions.pickPackage
                }
                ImportResult.Newer -> {
                    title = stringResource(R.string.needs_newer, state.name)
                    text = stringResource(R.string.newer)
                }
                ImportResult.UnreadableBook -> {
                    title = stringResource(R.string.not_imported, state.name)
                    text = stringResource(R.string.unreadable_book)
                }
                is ImportResult.NoSpace -> {
                    title = stringResource(R.string.no_space)
                    val needed = result.needed
                    text = if (needed != null) {
                        stringResource(R.string.no_space_sizes, size(needed), size(result.free))
                    } else {
                        stringResource(R.string.no_space_free, size(result.free))
                    }
                    keys += R.string.try_again to actions.retryImport
                }
                // A cancelled import has nothing to tell.
                ImportResult.Cancelled -> return
            }
        }
    }
    // It appears as the notices do, unless the phone has animations removed.
    val appeared = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appeared.animateTo(1f, tween(APPEAR_MS)) }
    // A line closes it on every side it shares, since it can be of the same color as the dock.
    val line = @Composable { Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet)) }
    val shared = if (sideways) {
        Modifier.drawBehind {
            val width = 1.dp.toPx()
            drawRect(palette.voiceQuiet, Offset(this.size.width - width, 0f), Size(width, this.size.height))
        }.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
    } else {
        Modifier
    }
    Column(
        modifier.graphicsLayer { alpha = appeared.value }.background(palette.voice).then(shared)
            .onFocusChanged { focus.panelChanged(it.hasFocus) },
    ) {
        line()
        Column(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth()
                .padding(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 4.dp),
        ) {
            val body = chrome(15f, 18f)
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            // Like everything that is pressed, it takes the focus only from a keyboard.
            val keyboard = LocalInputModeManager.current.inputMode == InputMode.Keyboard
            Column(
                // The margin above and below is room for the outline, and does not count as words.
                Modifier.heightIn(max = maxWords + 8.dp)
                    .focusRequester(focus.words).focusProperties { canFocus = keyboard }.focusable(interactionSource = source)
                    .focusOutline(palette.voiceInk, focused, inside = 1.dp)
                    .padding(horizontal = 8.dp, vertical = 4.dp)
                    .verticalScroll(rememberScrollState())
                    .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            ) {
                Text(title, color = palette.voiceInk, style = chrome(15f, 18f, 700))
                if (text.isNotEmpty()) Text(text, color = palette.voiceInk, style = body)
            }
            if (state is ImportState.Running) ImportProgress(state, size)
            FlowRow(Modifier.fillMaxWidth().padding(top = if (state is ImportState.Running) 4.dp else 0.dp), horizontalArrangement = Arrangement.End) {
                // Once pressed, "Cancel" goes. Its place stays, and the focus with it, until the import ends.
                val gone = state is ImportState.Running && state.cancelling
                keys.forEachIndexed { i, (label, onClick) ->
                    Box(
                        Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp)
                            .then(if (i == 0) Modifier.focusRequester(focus.action) else Modifier)
                            .then(if (gone) Modifier.semantics { disabled() } else Modifier)
                            .press(palette.voiceInk) { if (!gone) onClick() }.padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(stringResource(label), color = if (gone) Color.Transparent else palette.voiceInk, style = chrome(15f, 18f, 600))
                    }
                }
            }
        }
        if (!sideways) line()
    }
}

/** How many chapters an import added and replaced. */
@Composable
private fun counts(result: ImportResult.Imported): String {
    val replaced = pluralStringResource(R.plurals.replaced, result.replaced, result.replaced)
    return when {
        result.replaced == 0 -> pluralStringResource(R.plurals.chapters_added, result.added, result.added)
        result.added == 0 -> "$replaced."
        else -> stringResource(R.string.both, pluralStringResource(R.plurals.added, result.added, result.added), replaced)
    }
}

@Composable
private fun ImportProgress(state: ImportState.Running, size: (Long) -> String) {
    val palette = LocalPalette.current
    val total = state.size?.takeIf { it > 0 }
    val share = total?.let { (state.read.toFloat() / it).coerceIn(0f, 1f) }
    val name = stringResource(R.string.imported_share)
    Box(
        Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp).height(6.dp)
            .semantics {
                contentDescription = name
                progressBarRangeInfo = if (share != null) ProgressBarRangeInfo(share, 0f..1f) else ProgressBarRangeInfo.Indeterminate
            }
            .border(1.dp, palette.voiceQuiet)
            .drawBehind {
                if (share != null) drawRect(palette.voiceInk, size = Size(this.size.width * share, this.size.height))
            },
    )
    val label = if (total != null) {
        stringResource(R.string.share_of, (share!! * 100).toInt(), size(total))
    } else {
        size(state.read)
    }
    Text(label, Modifier.padding(horizontal = 8.dp), color = palette.voiceInk, style = chrome(13f, 16f))
}

@Composable
private fun Ink(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = Int.MAX_VALUE,
    color: Color = LocalPalette.current.ink,
) = Text(text, modifier, color = color, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis)

@Composable
private fun DockText(text: String, style: TextStyle, maxLines: Int) =
    Text(text, color = LocalPalette.current.dockInk, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis)

@Composable
private fun Rule() = Spacer(Modifier.fillMaxWidth().height(1.dp).background(LocalPalette.current.rule))

/** How much of the Book was heard: dim, and only its last mark is bright. */
@Composable
private fun Progress(percent: Int) {
    val palette = LocalPalette.current
    Canvas(Modifier.padding(top = 10.dp).fillMaxWidth().height(4.dp)) {
        drawRect(palette.rule)
        if (percent > 0) {
            val heard = size.width * percent / 100
            val mark = minOf(3.dp.toPx(), heard)
            drawRect(palette.quiet, size = Size(heard, size.height))
            drawRect(palette.ink, Offset(heard - mark, 0f), Size(mark, size.height))
        }
    }
}

@Composable
private fun status(book: Book): String {
    val heard = when {
        book.finished -> stringResource(R.string.finished)
        book.read -> stringResource(R.string.percent_heard, book.percentHeard)
        else -> stringResource(R.string.not_started)
    }
    val total = book.chapters.size
    val here = if (book.chaptersHere == total) {
        pluralStringResource(R.plurals.all_chapters_here, total, total)
    } else {
        pluralStringResource(R.plurals.some_chapters_here, total, book.chaptersHere, total)
    }
    return "$heard · $here"
}

private fun minutes(ms: Long): Int = wholeMinutes(ms).coerceAtLeast(1)

/** How long the voice takes, at the speed it speaks. */
@Composable
private fun minutesLeft(ms: Long): Int = minutes(realMs(ms, LocalSpeed.current))

/** The image of a cover once it was looked for. It is null when there is none, or it cannot be decoded. */
private class Decoded(val image: ImageBitmap?)

@Composable
private fun Cover(book: Book, width: Dp) {
    val palette = LocalPalette.current
    val decoded by produceState(if (book.cover == null) Decoded(null) else null, book.cover) {
        value = Decoded(book.cover?.let { withContext(Dispatchers.IO) { decodeCover(it) } }?.asImageBitmap())
    }
    val shape = Modifier.size(width, width * 1.5f).clearAndSetSemantics {}
    val cover = decoded
    if (cover == null) {
        // Its room stays empty for the moment it takes, instead of showing a letter first.
        Spacer(shape)
    } else if (cover.image != null) {
        // At night it is drawn darker, so that it never glares.
        val dim = book.coverDim ?: MAX_DIM
        Image(
            cover.image,
            contentDescription = null,
            modifier = shape,
            contentScale = ContentScale.Crop,
            colorFilter = if (LocalDark.current) ColorFilter.tint(Color(dim, dim, dim), BlendMode.Modulate) else null,
        )
    } else {
        // A plain title page: a double frame and the first letter.
        Box(shape.border(1.5.dp, palette.ink).padding(2.5.dp).border(1.5.dp, palette.ink), contentAlignment = Alignment.Center) {
            Text(
                String(Character.toChars(book.title.codePointAt(0))),
                color = palette.ink,
                style = chrome(if (width > 64.dp) 40f else 28f, if (width > 64.dp) 56f else 40f, 600),
            )
        }
    }
}

@Composable
private fun PlayIcon() {
    val color = LocalPalette.current.pressInk
    Canvas(Modifier.size(28.dp)) {
        val unit = size.width / 24
        scale(unit, pivot = Offset.Zero) {
            val triangle = Path().apply {
                moveTo(7f, 4.3f)
                lineTo(19.3f, 12f)
                lineTo(7f, 19.7f)
                close()
            }
            drawPath(triangle, color)
        }
    }
}

@Composable
private fun BackArrow() {
    val color = LocalPalette.current.ink
    Canvas(Modifier.size(24.dp)) {
        val unit = size.width / 24
        scale(unit, pivot = Offset.Zero) {
            val arrow = Path().apply {
                moveTo(19f, 12f)
                lineTo(5f, 12f)
                moveTo(12f, 19f)
                lineTo(5f, 12f)
                lineTo(12f, 5f)
            }
            drawPath(arrow, color, style = Stroke(2f))
        }
    }
}
